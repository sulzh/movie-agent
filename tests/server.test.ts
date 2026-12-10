import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMovieApp, type AppOptions } from "../src/server/app.ts";
import type { MovieSearchError, MovieSearchSuccess } from "../src/movies/types.ts";

const fixture: MovieSearchSuccess = {
  ok: true, query: "Inception", page: 1, totalPages: 2, totalResults: 21, returnedResults: 1,
  movies: [{ id: 27205, title: "Початок", originalTitle: "Inception", releaseDate: "2010-07-15", year: 2010, rating: 8.4, voteCount: 100, overview: "Опис", url: "https://www.themoviedb.org/movie/27205", posterUrl: null, backdropUrl: null }],
};

async function withServer(options: AppOptions, check: (base: string) => Promise<void>) {
  const server = createServer(createMovieApp(options));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try { await check(base); }
  finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
const post = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("web search validates parameters and requests a complete TMDB page", async () => {
  let requests = 0;
  await withServer({ search: async (params) => {
    requests++;
    assert.deepEqual(params, { query: "Початок", year: 2010, page: 2, language: "en-US", limit: 20 });
    return { ...fixture, page: 2 };
  } }, async (base) => {
    const invalid = await fetch(`${base}/api/search?query=%20&page=0`);
    assert.equal(invalid.status, 400);
    assert.equal(requests, 0);
    const valid = await fetch(`${base}/api/search?${new URLSearchParams({ query: "Початок", year: "2010", page: "2" })}`);
    assert.equal(valid.status, 200);
    assert.equal((await valid.json() as MovieSearchSuccess).page, 2);
    assert.equal(requests, 1);
  });
});

test("TMDB failures remain failures over HTTP", async () => {
  await withServer({ search: async () => ({ ok: false, error: { code: "RATE_LIMIT", message: "Спробуйте пізніше." } }) }, async (base) => {
    const response = await fetch(`${base}/api/search?query=Inception`);
    assert.equal(response.status, 429);
    assert.equal((await response.json() as MovieSearchError).error.code, "RATE_LIMIT");
  });
});

test("featured movies are resolved through TMDB and cached without inventing results", async () => {
  let requests = 0;
  await withServer({ search: async ({ query, year }) => {
    requests++;
    return { ...fixture, movies: [{ ...fixture.movies[0]!, id: year!, originalTitle: query, year: year! }] };
  } }, async (base) => {
    const first = await fetch(`${base}/api/featured`);
    const data = await first.json() as MovieSearchSuccess;
    assert.equal(data.ok, true);
    assert.ok(data.movies.length > 0);
    assert.equal(requests, 6);
    await fetch(`${base}/api/featured`);
    assert.equal(requests, 6);
  });
});

test("chat streams tokens and movie cards, and keeps history on the server", async () => {
  let turn = 0;
  await withServer({ run: async (message, history, callbacks, _model, signal) => {
    assert.ok(signal instanceof AbortSignal);
    assert.equal(history.length, turn * 2);
    turn++;
    callbacks.onToken("Знайдено ");
    callbacks.onToolCallStart("searchMovies", {});
    callbacks.onToolCallEnd("searchMovies", JSON.stringify(fixture));
    callbacks.onToken("фільм.");
    return [...history, { role: "user", content: message }, { role: "assistant", content: "Знайдено фільм." }];
  } }, async (base) => {
    const first = await fetch(`${base}/api/chat`, post({ message: "Знайди Inception" }));
    assert.match(first.headers.get("content-type")!, /ndjson/);
    const events = (await first.text()).trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(events[0].type, "session");
    assert.equal(events.filter((event) => event.type === "token").map((event) => event.token).join(""), "Знайдено фільм.");
    assert.equal(events.find((event) => event.type === "movies").movies[0].id, 27205);
    assert.equal(events.at(-1).type, "done");
    const second = await fetch(`${base}/api/chat`, post({ message: "Якого року?", sessionId: events[0].sessionId }));
    await second.text();
    assert.equal(turn, 2);
  });
});

test("chat failures do not expose credentials or internal provider details", async () => {
  await withServer({ run: async () => { throw new Error("secret-key-and-provider-details"); } }, async (base) => {
    const response = await fetch(`${base}/api/chat`, post({ message: "Знайди фільм" }));
    const text = await response.text();
    assert.ok(text.includes('"type":"error"'));
    assert.ok(!text.includes("secret-key"));
    assert.ok(!text.includes('"type":"done"'));
  });
});

test("an active chat blocks duplicate turns and aborts when its client stops reading", async () => {
  let markAborted!: () => void;
  const aborted = new Promise<void>((resolve) => { markAborted = resolve; });
  await withServer({ run: async (_message, history, _callbacks, _model, signal) => {
    await new Promise<void>((resolve) => {
      signal!.addEventListener("abort", () => { markAborted(); resolve(); }, { once: true });
    });
    return history;
  } }, async (base) => {
    const first = await fetch(`${base}/api/chat`, post({ message: "Знайди фільм" }));
    const reader = first.body!.getReader();
    const chunk = await reader.read();
    const session = JSON.parse(new TextDecoder().decode(chunk.value).trim());
    const duplicate = await fetch(`${base}/api/chat`, post({ message: "Ще один", sessionId: session.sessionId }));
    assert.equal(duplicate.status, 409);
    await duplicate.text();
    await reader.cancel();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([aborted, new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Client cancellation did not reach the model")), 2000);
      })]);
    } finally { clearTimeout(timer); }
  });
});

test("chat rejects malformed, empty and oversized requests before calling the model", async () => {
  let calls = 0;
  await withServer({ run: async () => { calls++; return []; } }, async (base) => {
    assert.equal((await fetch(`${base}/api/chat`, post({ message: " " }))).status, 400);
    assert.equal((await fetch(`${base}/api/chat`, post({ message: "x".repeat(2001) }))).status, 400);
    assert.equal((await fetch(`${base}/api/chat`, post({ message: "x".repeat(20_000) }))).status, 413);
    assert.equal((await fetch(`${base}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" })).status, 400);
    assert.equal((await fetch(`${base}/api/chat`, { method: "POST", body: "plain text" })).status, 415);
    assert.equal(calls, 0);
  });
});

test("API rejects cross-origin requests", async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/api/health`, { headers: { Origin: "https://other.example" } })).status, 403);
    assert.equal((await fetch(`${base}/api/health`, { headers: { Origin: "null" } })).status, 403);
    assert.equal((await fetch(`${base}/api/health`, { headers: { Origin: base } })).status, 200);
  });
});

test("production serves only public build files and supports SPA paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "movie-agent-web-"));
  try {
    await mkdir(join(root, "public"));
    await writeFile(join(root, "public/index.html"), "<h1>Movie Agent</h1>");
    await writeFile(join(root, ".env"), "PRIVATE_CREDENTIAL");
    await withServer({ staticDir: join(root, "public") }, async (base) => {
      assert.equal((await fetch(base)).status, 200);
      assert.equal((await fetch(`${base}/saved`)).status, 200);
      assert.equal((await fetch(`${base}/.env`)).status, 404);
      assert.equal((await fetch(`${base}/%2eenv`)).status, 404);
      const missing = await fetch(`${base}/missing.js`);
      assert.equal(missing.status, 404);
      assert.ok(!(await missing.text()).includes("PRIVATE_CREDENTIAL"));
    });
  } finally { await rm(root, { recursive: true, force: true }); }
});
