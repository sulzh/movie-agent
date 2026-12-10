import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { executeTool } from "../src/agent/executeTool.ts";

const originalKey = process.env.TMDB_API_KEY;
const originalToken = process.env.TMDB_READ_ACCESS_TOKEN;
beforeEach(() => {
  process.env.TMDB_API_KEY = "test-secret-key";
  delete process.env.TMDB_READ_ACCESS_TOKEN;
});
afterEach(() => {
  mock.restoreAll();
  if (originalKey === undefined) delete process.env.TMDB_API_KEY;
  else process.env.TMDB_API_KEY = originalKey;
  if (originalToken === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN;
  else process.env.TMDB_READ_ACCESS_TOKEN = originalToken;
});

const movie = {
  id: 27205,
  title: "Початок",
  original_title: "Inception",
  overview: "Опис із TMDB",
  release_date: "2010-07-15",
  vote_average: 8.4,
  vote_count: 100,
  poster_path: "/poster.jpg",
  backdrop_path: "/backdrop.jpg",
};
const payload = { page: 1, total_pages: 2, total_results: 21, results: [movie] };
const search = async (args: Record<string, unknown> = { query: "Inception" }) =>
  JSON.parse(await executeTool("searchMovies", args));

test("search sends an encoded title, year and page; returns normalized JSON", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(String(input));
    assert.equal(url.origin + url.pathname, "https://api.themoviedb.org/3/search/movie");
    assert.equal(url.searchParams.get("query"), "Початок & Inception");
    assert.equal(url.searchParams.get("year"), "2010");
    assert.equal(url.searchParams.get("primary_release_year"), "2010");
    assert.equal(url.searchParams.get("page"), "2");
    assert.equal(url.searchParams.get("language"), "uk-UA");
    assert.equal(url.searchParams.get("include_adult"), "false");
    assert.equal(url.searchParams.get("api_key"), "test-secret-key");
    assert.ok(init?.signal instanceof AbortSignal);
    return Response.json({ ...payload, page: 2, results: [movie, { ...movie, id: 2 }] });
  });
  const result = await search({ query: "  Початок & Inception  ", year: 2010, page: 2, limit: 1 });
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(result.ok, true);
  assert.equal(result.totalResults, 21);
  assert.equal(result.page, 2);
  assert.equal(result.returnedResults, 1);
  assert.equal(result.movies.length, 1);
  assert.equal(result.movies[0].year, 2010);
  assert.equal(result.movies[0].url, "https://www.themoviedb.org/movie/27205");
  assert.equal(result.movies[0].originalTitle, "Inception");
  assert.equal(result.movies[0].voteCount, 100);
  assert.equal(result.movies[0].posterUrl, "https://image.tmdb.org/t/p/w500/poster.jpg");
  assert.equal(result.movies[0].backdropUrl, "https://image.tmdb.org/t/p/w1280/backdrop.jpg");
  assert.ok(!JSON.stringify(result).includes("test-secret-key"));
});

test("Bearer token takes precedence and defaults reach TMDB", async () => {
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token";
  mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.has("api_key"), false);
    assert.equal(url.searchParams.has("year"), false);
    assert.equal(url.searchParams.get("page"), "1");
    assert.equal(url.searchParams.get("language"), "uk-UA");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-token");
    return Response.json(payload);
  });
  assert.equal((await search()).ok, true);
});

test("empty search is a successful result, not an API failure", async () => {
  mock.method(globalThis, "fetch", async () => Response.json({
    page: 1, total_pages: 0, total_results: 0, results: [],
  }));
  const result = await search();
  assert.equal(result.ok, true);
  assert.deepEqual(result.movies, []);
  assert.equal(result.totalResults, 0);
});

test("unreleased movies can omit their release date and overview", async () => {
  const { release_date: _date, overview: _overview, ...unreleased } = movie;
  mock.method(globalThis, "fetch", async () => Response.json({ ...payload, results: [unreleased] }));
  const result = await search();
  assert.equal(result.movies[0].year, null);
  assert.equal(result.movies[0].releaseDate, null);
  assert.equal(result.movies[0].overview, "");
});

test("missing credentials returns a configuration error without a request", async () => {
  delete process.env.TMDB_API_KEY;
  const fetchMock = mock.method(globalThis, "fetch", async () => { throw new Error("must not run"); });
  assert.equal((await search()).error.code, "CONFIGURATION");
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("invalid inputs never trigger an API request", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => { throw new Error("must not run"); });
  for (const args of [
    { query: " " }, { query: "x", year: 0 }, { query: "x", page: 501 },
    { query: "x", limit: 11 }, { query: "x", page: 1.2 },
    { query: "x", language: "not-a-language" },
  ]) {
    assert.equal((await search(args)).error.code, "INVALID_INPUT");
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

for (const [status, code] of [[401, "AUTHENTICATION"], [403, "AUTHENTICATION"], [429, "RATE_LIMIT"], [500, "UPSTREAM"]] as const) {
  test(`HTTP ${status} returns ${code} without leaking the response body`, async () => {
    mock.method(globalThis, "fetch", async () => new Response("test-secret-key", { status }));
    const result = await search();
    assert.equal(result.ok, false);
    assert.equal(result.error.code, code);
    assert.ok(!JSON.stringify(result).includes("test-secret-key"));
  });
}

test("invalid JSON and an unexpected response shape are reported separately from empty results", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("not json"));
  assert.equal((await search()).error.code, "INVALID_RESPONSE");
  fetchMock.mock.mockImplementation(async () => Response.json({ results: [] }));
  assert.equal((await search()).error.code, "INVALID_RESPONSE");
});

test("timeouts and network errors do not expose credentials", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    throw new DOMException("test-secret-key", "TimeoutError");
  });
  const timeout = await search();
  assert.equal(timeout.error.code, "TIMEOUT");
  fetchMock.mock.mockImplementation(async () => { throw new Error("https://example.test?api_key=test-secret-key"); });
  const network = await search();
  assert.equal(network.error.code, "NETWORK");
  assert.ok(!JSON.stringify([timeout, network]).includes("test-secret-key"));
});
