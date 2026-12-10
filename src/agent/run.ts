import { APICallError, streamText, type LanguageModel, type ModelMessage } from "ai";
import { openai } from "@ai-sdk/openai";
import { tools } from "./tools/index.ts";
import { executeTool } from "./executeTool.ts";
import { SYSTEM_PROMPT } from "./system/prompt.ts";
import type { AgentCallbacks, ToolCallInfo } from "../types.ts";
import {
  estimateMessagesTokens,
  getModelLimits,
  isOverThreshold,
  calculateUsagePercentage,
  compactConversation,
  DEFAULT_THRESHOLD,
} from "./context/index.ts";

const MAX_STEPS = 8;

// Manual tool-calling loop adapted from agents-v2. Keep complete assistant
// tool-call messages paired with their results across conversation turns.
export async function runAgent(
  userMessage: string,
  conversationHistory: ModelMessage[],
  callbacks: AgentCallbacks,
  model?: LanguageModel,
  signal?: AbortSignal,
): Promise<ModelMessage[]> {
  const modelName = process.env.OPENAI_MODEL?.trim() || "gpt-5-mini";
  const modelLimits = getModelLimits(modelName);
  let workingHistory: ModelMessage[] = conversationHistory.filter((message) => message.role !== "system");
  const initialTokens = estimateMessagesTokens([
    { role: "system", content: SYSTEM_PROMPT },
    ...workingHistory,
    { role: "user", content: userMessage },
  ]);
  if (isOverThreshold(initialTokens.total, modelLimits.contextWindow)) {
    workingHistory = await compactConversation(workingHistory, modelName);
  }
  const messages: ModelMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...workingHistory,
    { role: "user", content: userMessage },
  ];
  const reportTokenUsage = () => {
    const usage = estimateMessagesTokens(messages);
    callbacks.onTokenUsage?.({
      inputTokens: usage.input,
      outputTokens: usage.output,
      totalTokens: usage.total,
      contextWindow: modelLimits.contextWindow,
      threshold: DEFAULT_THRESHOLD,
      percentage: calculateUsagePercentage(usage.total, modelLimits.contextWindow),
    });
  };
  reportTokenUsage();
  let fullResponse = "";

  for (let step = 0; step < MAX_STEPS; step++) {
    signal?.throwIfAborted();
    const result = streamText({
      model: model ?? openai(modelName),
      messages,
      tools,
      abortSignal: signal,
      // Errors are handled below; avoid printing provider request details.
      onError: () => {},
    });
    const toolCalls: ToolCallInfo[] = [];
    for await (const chunk of result.fullStream) {
      if (chunk.type === "error") {
        if (APICallError.isInstance(chunk.error)) {
          if (chunk.error.statusCode === 401 || chunk.error.statusCode === 403) {
            throw new Error("OpenAI rejected the access key. Update OPENAI_API_KEY in your local .env.");
          }
          if (chunk.error.statusCode === 429) {
            throw new Error("OpenAI rate limit reached. Check your quota or try again later.");
          }
          throw new Error(`OpenAI API error (HTTP ${chunk.error.statusCode ?? "unknown"}). Please try again.`);
        }
        throw chunk.error;
      }
      if (chunk.type === "text-delta") {
        fullResponse += chunk.text;
        callbacks.onToken(chunk.text);
      }
      if (chunk.type === "tool-call") {
        toolCalls.push({
          toolCallId: chunk.toolCallId,
          toolName: chunk.toolName,
          args: chunk.input as Record<string, unknown>,
        });
        callbacks.onToolCallStart(chunk.toolName, chunk.input);
      }
    }
    const response = await result.response;
    messages.push(...response.messages);
    reportTokenUsage();
    const finishReason = await result.finishReason;
    if (finishReason !== "tool-calls" || toolCalls.length === 0) {
      if (!fullResponse) throw new Error("The model returned no response. Please try again.");
      callbacks.onComplete(fullResponse);
      return messages.filter((message) => message.role !== "system");
    }
    for (const call of toolCalls) {
      // All registered tools are read-only movie searches.
      const output = await executeTool(call.toolName, call.args);
      callbacks.onToolCallEnd(call.toolName, output);
      messages.push({
        role: "tool",
        content: [{
          type: "tool-result",
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: { type: "text", value: output },
        }],
      });
    }
    reportTokenUsage();
  }
  const notice = "Search step limit reached. Please refine the movie title or year.";
  callbacks.onToken(notice);
  fullResponse += notice;
  messages.push({ role: "assistant", content: notice });
  callbacks.onComplete(fullResponse);
  return messages.filter((message) => message.role !== "system");
}
