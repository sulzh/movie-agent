// Adapted from my-movies/src/app/models.ts and src/utils/models.ts.
// Search results contain fewer fields than the movie-details endpoint.
export interface MovieSummary {
  id: number;
  title: string;
  original_title: string;
  overview: string;
  release_date?: string;
  vote_average: number;
  vote_count: number;
  poster_path?: string | null;
  backdrop_path?: string | null;
}

export interface MoviesResponse {
  page: number;
  results: MovieSummary[];
  total_results: number;
  total_pages: number;
}

export interface SearchMoviesParams {
  query: string;
  year?: number;
  page: number;
  language: string;
  limit: number;
}

export type MovieSearchErrorCode =
  | "CONFIGURATION"
  | "AUTHENTICATION"
  | "RATE_LIMIT"
  | "NETWORK"
  | "TIMEOUT"
  | "UPSTREAM"
  | "INVALID_RESPONSE";

export interface MovieSearchError {
  ok: false;
  error: { code: MovieSearchErrorCode; message: string };
}

export interface MovieSearchSuccess {
  ok: true;
  query: string;
  page: number;
  totalPages: number;
  totalResults: number;
  returnedResults: number;
  movies: {
    id: number;
    title: string;
    originalTitle: string;
    releaseDate: string | null;
    year: number | null;
    rating: number;
    voteCount: number;
    overview: string;
    url: string;
    posterUrl: string | null;
    backdropUrl: string | null;
  }[];
}

export type MovieSearchResult = MovieSearchSuccess | MovieSearchError;

export type Movie = MovieSearchSuccess["movies"][number];

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "token"; token: string }
  | { type: "status"; message: string }
  | { type: "movies"; movies: Movie[] }
  | { type: "done" }
  | { type: "error"; message: string };
