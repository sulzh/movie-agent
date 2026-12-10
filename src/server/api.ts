import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ModelMessage } from "ai";
import { z } from "zod";
import { runAgent } from "../agent/run.ts";
import { searchMoviesInputSchema } from "../agent/tools/searchMovies.ts";
import { searchTMDB } from "../movies/tmdb.ts";
import type { ChatEvent, Movie, MovieSearchResult } from "../movies/types.ts";

export interface ApiOptions {
	search?: typeof searchTMDB;
	run?: typeof runAgent;
}

interface Session {
	history: ModelMessage[];
	updatedAt: number;
	busy: boolean;
}

const chatSchema = z.object({
	message: z.string().trim().min(1).max(2000),
	sessionId: z.string().uuid().optional(),
});
const selections = [
	["Interstellar", 2014],
	["Dune: Part Two", 2024],
	["The Grand Budapest Hotel", 2014],
	["Past Lives", 2023],
	["Perfect Days", 2023],
	["Everything Everywhere All at Once", 2022],
] as const;

export function json(res: ServerResponse, status: number, data: unknown) {
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "no-store",
	});
	res.end(JSON.stringify(data));
}

function error(res: ServerResponse, status: number, message: string) {
	json(res, status, { ok: false, error: { message } });
}

function searchStatus(result: MovieSearchResult): number {
	if (result.ok) return 200;
	if (result.error.code === "CONFIGURATION") return 503;
	if (result.error.code === "RATE_LIMIT") return 429;
	if (result.error.code === "TIMEOUT") return 504;
	return 502;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of req) {
		size += Buffer.byteLength(chunk);
		if (size > 16_384) throw new Error("BODY_TOO_LARGE");
		chunks.push(Buffer.from(chunk));
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createApiHandler(options: ApiOptions = {}) {
	const search = options.search ?? searchTMDB;
	const run = options.run ?? runAgent;
	const sessions = new Map<string, Session>();
	let featuredCache: { data: MovieSearchResult; expires: number } | undefined;
	let pendingFeatured: Promise<MovieSearchResult> | undefined;

	async function featured(): Promise<MovieSearchResult> {
		if (featuredCache && featuredCache.expires > Date.now())
			return featuredCache.data;
		if (pendingFeatured) return pendingFeatured;
		pendingFeatured = (async () => {
			const results = await Promise.all(
				selections.map(([query, year]) =>
					search({
						query,
						year,
						page: 1,
						language: "en-US",
						limit: 5,
					}),
				),
			);
			const movies: Movie[] = [];
			for (let index = 0; index < results.length; index++) {
				const result = results[index]!;
				if (!result.ok) continue;
				const [title, year] = selections[index]!;
				const movie =
					result.movies.find(
						(item) =>
							item.year === year &&
							item.originalTitle.toLowerCase() === title.toLowerCase(),
					) ?? result.movies.find((item) => item.year === year);
				if (movie && !movies.some((item) => item.id === movie.id))
					movies.push(movie);
			}
			if (!movies.length)
				return (
					results.find((result) => !result.ok) ?? {
						ok: true,
						query: "",
						page: 1,
						totalPages: 0,
						totalResults: 0,
						returnedResults: 0,
						movies: [],
					}
				);
			const data: MovieSearchResult = {
				ok: true,
				query: "",
				page: 1,
				totalPages: 1,
				totalResults: movies.length,
				returnedResults: movies.length,
				movies,
			};
			featuredCache = { data, expires: Date.now() + 30 * 60_000 };
			return data;
		})();
		try {
			return await pendingFeatured;
		} finally {
			pendingFeatured = undefined;
		}
	}

	return async function handleApi(
		req: IncomingMessage,
		res: ServerResponse,
		url: URL,
	): Promise<boolean> {
		if (!url.pathname.startsWith("/api/")) return false;
		res.setHeader("X-Content-Type-Options", "nosniff");
		const origin = req.headers.origin;
		let allowedOrigin = !origin;
		if (origin) {
			try {
				allowedOrigin = new URL(origin).host === req.headers.host;
			} catch {
				allowedOrigin = false;
			}
		}
		if (!allowedOrigin) {
			error(res, 403, "Requests from another site are not allowed.");
			return true;
		}
		if (url.pathname === "/api/health" && req.method === "GET") {
			json(res, 200, { ok: true });
			return true;
		}
		if (url.pathname === "/api/featured" && req.method === "GET") {
			const result = await featured();
			json(res, searchStatus(result), result);
			return true;
		}
		if (url.pathname === "/api/search" && req.method === "GET") {
			const params = url.searchParams;
			const parsed = searchMoviesInputSchema.safeParse({
				query: params.get("query") ?? "",
				...(params.get("year") ? { year: Number(params.get("year")) } : {}),
				...(params.has("page") ? { page: Number(params.get("page")) } : {}),
			});
			if (!parsed.success) {
				error(res, 400, "Check the movie title, year and page number.");
				return true;
			}
			// The web grid shows a complete TMDB page; the agent keeps its small default.
			const result = await search({ ...parsed.data, limit: 20 });
			json(res, searchStatus(result), result);
			return true;
		}
		if (url.pathname !== "/api/chat" || req.method !== "POST") {
			error(res, 404, "API endpoint not found.");
			return true;
		}
		if (!req.headers["content-type"]?.startsWith("application/json")) {
			error(res, 415, "A JSON request is required.");
			return true;
		}
		if (Number(req.headers["content-length"]) > 16_384) {
			req.resume();
			error(res, 413, "The request is too large.");
			return true;
		}
		let body: unknown;
		try {
			body = await readJson(req);
		} catch (cause) {
			error(
				res,
				cause instanceof Error && cause.message === "BODY_TOO_LARGE"
					? 413
					: 400,
				"The request is invalid or too large.",
			);
			return true;
		}
		const parsed = chatSchema.safeParse(body);
		if (!parsed.success) {
			error(res, 400, "Enter a message of up to 2000 characters.");
			return true;
		}
		if (!options.run && !process.env.OPENAI_API_KEY?.trim()) {
			error(
				res,
				503,
				"Your movie assistant is unavailable. You can still search by title.",
			);
			return true;
		}
		for (const [id, session] of sessions) {
			if (!session.busy && Date.now() - session.updatedAt > 2 * 60 * 60_000)
				sessions.delete(id);
		}
		const sessionId =
			parsed.data.sessionId && sessions.has(parsed.data.sessionId)
				? parsed.data.sessionId
				: randomUUID();
		let session = sessions.get(sessionId);
		if (session?.busy) {
			error(res, 409, "Please wait for the previous response.");
			return true;
		}
		if (!session) {
			if (sessions.size >= 100) {
				const oldest = [...sessions].find(([, item]) => !item.busy);
				if (oldest) sessions.delete(oldest[0]);
				else {
					error(res, 503, "Your assistant is busy. Please try again later.");
					return true;
				}
			}
			session = { history: [], updatedAt: Date.now(), busy: false };
			sessions.set(sessionId, session);
		}
		session.busy = true;
		const abort = new AbortController();
		const onClose = () => {
			if (!res.writableEnded) abort.abort();
		};
		res.on("close", onClose);
		res.writeHead(200, {
			"Content-Type": "application/x-ndjson; charset=utf-8",
			"Cache-Control": "no-store",
			"X-Accel-Buffering": "no",
		});
		const send = (event: ChatEvent) => {
			if (!res.destroyed && !res.writableEnded)
				res.write(JSON.stringify(event) + "\n");
		};
		send({ type: "session", sessionId });
		try {
			session.history = await run(
				parsed.data.message,
				session.history,
				{
					onToken: (token) => send({ type: "token", token }),
					onToolCallStart: () =>
						send({ type: "status", message: "Searching for movies…" }),
					onToolCallEnd: (_name, output) => {
						const result = JSON.parse(output) as MovieSearchResult;
						if (result.ok) send({ type: "movies", movies: result.movies });
					},
					onComplete: () => {},
				},
				undefined,
				abort.signal,
			);
			send({ type: "done" });
		} catch {
			if (!abort.signal.aborted)
				send({
					type: "error",
					message:
						"Could not get a response from your assistant. Please try again later or search by title.",
				});
		} finally {
			session.busy = false;
			session.updatedAt = Date.now();
			res.off("close", onClose);
			res.end();
		}
		return true;
	};
}
