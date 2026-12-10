import type {
	ChatEvent,
	MovieSearchResult,
	MovieSearchSuccess,
} from "../../src/movies/types.ts";

export async function fetchMovies(
	path: string,
	signal?: AbortSignal,
): Promise<MovieSearchSuccess> {
	const response = await fetch(path, { signal });
	const result = (await response.json()) as MovieSearchResult;
	if (!response.ok || !result.ok) {
		if (!result.ok && result.error.code === "RATE_LIMIT")
			throw new Error("Too many requests. Please try again in a moment.");
		throw new Error("Could not load movies. Please try again.");
	}
	return result;
}

export async function* streamChat(
	message: string,
	sessionId: string | undefined,
	signal: AbortSignal,
): AsyncGenerator<ChatEvent> {
	const response = await fetch("/api/chat", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ message, sessionId }),
		signal,
	});
	if (!response.ok) {
		const data = await response.json();
		throw new Error(
			data.error?.message ??
				"Your assistant is unavailable. Please try again later.",
		);
	}
	if (!response.body) throw new Error("Could not open the conversation.");
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let completed = false;
	try {
		while (true) {
			const { done, value } = await reader.read();
			buffer += decoder.decode(value, { stream: !done });
			const lines = buffer.split("\n");
			buffer = lines.pop() ?? "";
			if (done && buffer.trim()) {
				lines.push(buffer);
				buffer = "";
			}
			for (const line of lines) {
				if (!line.trim()) continue;
				const event = JSON.parse(line) as ChatEvent;
				if (event.type === "done") completed = true;
				if (event.type === "error") throw new Error(event.message);
				yield event;
			}
			if (done) break;
		}
		if (!completed)
			throw new Error(
				"The connection was interrupted. Please send your message again.",
			);
	} finally {
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}
