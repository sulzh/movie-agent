import { z } from "zod";
import type {
  MoviesResponse,
  MovieSearchError,
  MovieSearchErrorCode,
  MovieSearchResult,
  SearchMoviesParams,
} from "./types.ts";

// Same endpoint and pagination contract as my-movies/searchService.ts,
// using native fetch in place of Redux Toolkit Query.
const TMDB_URL = "https://api.themoviedb.org/3/";
const REQUEST_TIMEOUT_MS = 10_000;

const responseSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  total_results: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: z.number().int().positive(),
      title: z.string(),
      original_title: z.string(),
      overview: z.string().default(""),
      release_date: z.string().optional(),
      vote_average: z.number(),
      vote_count: z.number().int().nonnegative(),
      poster_path: z.string().nullable().optional(),
      backdrop_path: z.string().nullable().optional(),
    }),
  ),
});

function failure(code: MovieSearchErrorCode, message: string): MovieSearchError {
  return { ok: false, error: { code, message } };
}

export async function searchTMDB(params: SearchMoviesParams): Promise<MovieSearchResult> {
  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();
  const apiKey = process.env.TMDB_API_KEY?.trim();
  if (!token && !apiKey) {
    return failure("CONFIGURATION", "Add TMDB_READ_ACCESS_TOKEN or TMDB_API_KEY to .env.");
  }

  const url = new URL("search/movie", TMDB_URL);
  url.searchParams.set("query", params.query);
  url.searchParams.set("page", String(params.page));
  url.searchParams.set("language", params.language);
  url.searchParams.set("include_adult", "false");
  if (params.year !== undefined) {
    url.searchParams.set("year", String(params.year));
    url.searchParams.set("primary_release_year", String(params.year));
  }
  // Bearer tokens take precedence; v3 API keys from my-movies also work.
  if (!token && apiKey) url.searchParams.set("api_key", apiKey);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      return failure("AUTHENTICATION", "TMDB rejected the access key. Check .env.");
    }
    if (response.status === 429) {
      return failure("RATE_LIMIT", "TMDB rate limit reached. Please try again later.");
    }
    if (!response.ok) {
      return failure("UPSTREAM", `TMDB returned HTTP ${response.status}.`);
    }

    let data: MoviesResponse;
    try {
      const parsed = responseSchema.safeParse(await response.json());
      if (!parsed.success) return failure("INVALID_RESPONSE", "TMDB returned unexpected data.");
      data = parsed.data;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return failure("INVALID_RESPONSE", "TMDB returned invalid JSON.");
    }

    const movies = data.results.slice(0, params.limit).map((movie) => ({
      id: movie.id,
      title: movie.title,
      originalTitle: movie.original_title,
      releaseDate: movie.release_date || null,
      year: movie.release_date && /^\d{4}-/.test(movie.release_date)
        ? Number(movie.release_date.slice(0, 4)) : null,
      rating: movie.vote_average,
      voteCount: movie.vote_count,
      overview: movie.overview,
      url: `https://www.themoviedb.org/movie/${movie.id}`,
      posterUrl: movie.poster_path && /^\/[a-zA-Z0-9._-]+$/.test(movie.poster_path)
        ? `https://image.tmdb.org/t/p/w500${movie.poster_path}` : null,
      backdropUrl: movie.backdrop_path && /^\/[a-zA-Z0-9._-]+$/.test(movie.backdrop_path)
        ? `https://image.tmdb.org/t/p/w1280${movie.backdrop_path}` : null,
    }));
    return {
      ok: true,
      query: params.query,
      page: data.page,
      totalPages: data.total_pages,
      totalResults: data.total_results,
      returnedResults: movies.length,
      movies,
    };
  } catch (error) {
    if (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)) {
      return failure("TIMEOUT", "TMDB did not respond within 10 seconds. Please try again.");
    }
    // Never return the raw error: its URL may contain an API key.
    return failure("NETWORK", "Could not connect to TMDB. Check your connection.");
  }
}
