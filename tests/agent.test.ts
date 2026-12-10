import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { APICallError, simulateReadableStream, type LanguageModel } from "ai";
import { runAgent } from "../src/agent/run.ts";
import type { AgentCallbacks } from "../src/types.ts";

const originalKey = process.env.TMDB_API_KEY;
const originalToken = process.env.TMDB_READ_ACCESS_TOKEN;
beforeEach(() => {
  process.env.TMDB_API_KEY = "test-key";
  delete process.env.TMDB_READ_ACCESS_TOKEN;
});
afterEach(() => {
  mock.restoreAll();
  if (originalKey === undefined) delete process.env.TMDB_API_KEY;
  else process.env.TMDB_API_KEY = originalKey;
  if (originalToken === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN;
  else process.env.TMDB_READ_ACCESS_TOKEN = originalToken;
});

type TestModel = Exclude<LanguageModel, string>;
type MockStream = Awaited<ReturnType<TestModel["doStream"]>>;

// A deterministic provider exercises the real AI SDK without extra peer deps.
function testModel(streams: MockStream[] | (() => MockStream)) {
  const doStreamCalls: Parameters<TestModel["doStream"]>[0][] = [];
  return {
    specificationVersion: "v2" as const,
    provider: "test",
    modelId: "test",
    supportedUrls: {},
    doStreamCalls,
    async doStream(options: Parameters<TestModel["doStream"]>[0]) {
      doStreamCalls.push(options);
      const next = typeof streams === "function" ? streams() : streams.shift();
      if (!next) throw new Error("Unexpected model call");
      return next;
    },
    async doGenerate(): Promise<never> { throw new Error("Not used by streaming tests"); },
  } satisfies TestModel & { doStreamCalls: Parameters<TestModel["doStream"]>[0][] };
}
type StreamPart = MockStream["stream"] extends ReadableStream<infer T> ? T : never;
const stream = (chunks: StreamPart[]): MockStream => ({
  stream: simulateReadableStream({ chunks, initialDelayInMs: null, chunkDelayInMs: null }),
});
const finish = (finishReason: "tool-calls" | "stop"): StreamPart => ({
  type: "finish", finishReason, usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
});
const searchCall = (id = "call-1"): MockStream => stream([
  { type: "stream-start", warnings: [] },
  { type: "tool-call", toolCallId: id, toolName: "searchMovies", input: '{"query":"Inception"}' },
  finish("tool-calls"),
]);
const answer = (text: string): MockStream => stream([
  { type: "stream-start", warnings: [] },
  { type: "text-start", id: "text-1" },
  { type: "text-delta", id: "text-1", delta: text },
  { type: "text-end", id: "text-1" },
  finish("stop"),
]);
const callbacks = (): AgentCallbacks => ({
  onToken: () => {}, onToolCallStart: () => {}, onToolCallEnd: () => {}, onComplete: () => {},
});

test("agent executes TMDB once, feeds its result to the model and preserves tool history on the next turn", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => Response.json({
    page: 1, total_pages: 1, total_results: 1,
    results: [{ id: 27205, title: "Початок", original_title: "Inception", overview: "Опис", release_date: "2010-07-15", vote_average: 8.4, vote_count: 100 }],
  }));
  const model = testModel([searchCall(), answer("Знайдено: Початок (2010)."), answer("Це фільм 2010 року.")]);
  const events = callbacks();
  const complete = mock.method(events, "onComplete");
  const toolEnd = mock.method(events, "onToolCallEnd");
  const history = await runAgent("Знайди Inception", [], events, model);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(toolEnd.mock.callCount(), 1);
  assert.equal(complete.mock.calls[0]?.arguments[0], "Знайдено: Початок (2010).");
  assert.equal(history.filter((message) => message.role === "tool").length, 1);
  assert.equal(history.filter((message) => message.role === "system").length, 0);
  const toolPrompt = model.doStreamCalls[1]?.prompt.find((message) => message.role === "tool");
  assert.ok(JSON.stringify(toolPrompt).includes("27205"));
  assert.ok(!JSON.stringify(toolPrompt).includes("[object Object]"));
  await runAgent("Якого він року?", history, events, model);
  const nextPrompt = model.doStreamCalls[2]!.prompt;
  const toolCalls = nextPrompt.flatMap((message) => message.role === "assistant" ? message.content.filter((part) => part.type === "tool-call") : []);
  assert.equal(toolCalls.length, 1);
  assert.equal(nextPrompt.filter((message) => message.role === "tool").length, 1);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("agent passes an API failure to the model as a failure", async () => {
  mock.method(globalThis, "fetch", async () => new Response("unauthorized", { status: 401 }));
  const model = testModel([searchCall(), answer("Перевірте ключ TMDB у .env.")]);
  await runAgent("Знайди Inception", [], callbacks(), model);
  const toolPrompt = model.doStreamCalls[1]?.prompt.find((message) => message.role === "tool");
  assert.ok(JSON.stringify(toolPrompt).includes("AUTHENTICATION"));
});

test("agent stops a repeated tool-call loop after eight requests", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => Response.json({ page: 1, total_pages: 0, total_results: 0, results: [] }));
  let call = 0;
  const model = testModel(() => searchCall(`call-${++call}`));
  const events = callbacks();
  const complete = mock.method(events, "onComplete");
  await runAgent("Знайди Inception", [], events, model);
  assert.equal(fetchMock.mock.callCount(), 8);
  assert.equal(model.doStreamCalls.length, 8);
  assert.ok(complete.mock.calls[0]?.arguments[0].includes("ліміту кроків"));
});

test("OpenAI authentication failures give a safe actionable message", async () => {
  const model = testModel([stream([
    { type: "stream-start", warnings: [] },
    { type: "error", error: new APICallError({
      message: "Your API key has expired: secret-key",
      url: "https://api.openai.com/v1/responses",
      requestBodyValues: {},
      statusCode: 401,
      responseBody: "secret-key",
      isRetryable: false,
    }) },
  ])]);
  await assert.rejects(runAgent("Знайди Inception", [], callbacks(), model), (error: Error) => {
    assert.ok(error.message.includes("OPENAI_API_KEY"));
    assert.ok(!error.message.includes("secret-key"));
    return true;
  });
});
