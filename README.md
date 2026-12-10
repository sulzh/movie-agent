# Movie Agent

A TypeScript movie assistant with a web interface and terminal UI. It builds on
the manual agent loop, conversation history, context management, and Ink UI from
`agents-v2`. Movie search is adapted from the TMDB integration in `my-movies`.

## Getting started

Requires Node.js 22.12+ and npm.

```sh
npm ci
cp .env.example .env
```

If your local `.env` is already configured, keep it. Set the following variables:

- `OPENAI_API_KEY` — required to chat with the agent.
- `TMDB_READ_ACCESS_TOKEN` **or** `TMDB_API_KEY` — required for movie search.
- `OPENAI_MODEL` — optional; defaults to `gpt-5-mini`, as in `agents-v2`.

Get a TMDB key from your [API settings](https://www.themoviedb.org/settings/api).
Both [Bearer tokens and v3 API keys](https://developer.themoviedb.org/docs/authentication-application)
are supported. If both are set, the Bearer token takes precedence. `.env` is
excluded from Git. Existing environment variables take precedence over values
in the `.env` file in the current directory.

If OpenAI rejects your key or it has expired, update `OPENAI_API_KEY` in your
local `.env`. The direct search command below works without it.

## Web interface

```sh
npm run web
```

Open **http://localhost:3000**. The home page is the chat. The interface and agent
responses default to English, and TMDB uses `en-US`. The light palette comes from
`my-movies`: a `#fbfbfb` background, white surfaces, and a `#0006f5` blue accent.
One command starts both the Node API and Vite.

Title search works without OpenAI. The **Chat** tab requires a valid
`OPENAI_API_KEY`. To use another port, run `PORT=3001 npm run web`.

- **Search movies:** search by title and original release year, with full pages
  of 20 results, posters, ratings, and a movie details dialog. Copy the search URL
  from the address bar to share it.
- **Chat:** streaming responses, cards for matching movies, follow-up questions,
  response cancellation, and a new chat action.
- **Saved:** bookmark movies from their cards. The list is stored in this
  browser's `localStorage` and does not sync across devices.
- The search view includes a small editorial selection. Its data is fetched
  from TMDB using specific titles and cached on the server for 30 minutes.

`MovieCard`, `SearchBar`, and `Pagination` are adapted from `my-movies` components,
with updated styles, accessibility, mobile layouts, and missing-poster handling.
Redux and the old React Router dependencies are not needed.

Only the server reads API keys. The browser calls `/api/search`, `/api/featured`,
and `/api/chat`; keys are not included in the client build. Conversation history
is stored in server memory, identified by a random ID, and expires after two
hours of inactivity. Each session allows one active request at a time.
The server listens only on `127.0.0.1`. This is a local application and does not
include authentication for public hosting.

```sh
# Development: Vite updates the UI; Node restarts when files in src/ change
npm run dev:web

# Build everything and run the compiled application locally
npm run build
npm run web:prod
```

## Terminal interface

```sh
# Search directly without OpenAI: title and optional release year
npm run search -- "Inception" 2010

# Chat with the agent in the terminal
npm start

# Restart automatically after changes
npm run dev
```

Example conversation:

```text
Find Inception from 2010
Find movies called Dune
Show more results
Now only films from 2021
exit
```

## Current capabilities

`searchMovies` searches **by title**, including original, translated, and
alternative titles. Parameters: `query`, optional `year`, `page` (1–500),
`language` (defaults to `en-US`), and `limit` (1–10, defaults to 5).
Leading and trailing whitespace is removed from the title; empty queries are
not allowed.

The tool calls [`GET /3/search/movie`](https://developer.themoviedb.org/reference/search-movie),
excludes adult results, and returns JSON:

```json
{
  "ok": true,
  "query": "Inception",
  "page": 1,
  "totalPages": 1,
  "totalResults": 1,
  "returnedResults": 1,
  "movies": [
    {
      "id": 27205,
      "title": "Inception",
      "originalTitle": "Inception",
      "releaseDate": "2010-07-15",
      "year": 2010,
      "rating": 8.4,
      "voteCount": 100,
      "overview": "Example synopsis",
      "url": "https://www.themoviedb.org/movie/27205",
      "posterUrl": null,
      "backdropUrl": null
    }
  ]
}
```

This example is illustrative; ratings and result counts change over time.
`totalResults` and `totalPages` refer to the full query. `returnedResults` counts
only the movies returned from the current page after applying `limit`.
Pagination follows TMDB pages: `limit` trims the current page rather than
changing the API's page size.

An empty result is `ok: true` with `movies: []`. A failure is `ok: false` with
`error.code` and a readable message. The client handles missing or invalid keys,
HTTP 429, other HTTP errors, invalid response data, network failures, and a
10-second timeout. Invalid parameters are rejected before making a network
request. The direct CLI exits with a nonzero status on failure.

The agent keeps conversation history only for the lifetime of the process and
runs at most eight steps per request. Filesystem access, shell commands, code
execution, and general web search from the original agent have been removed.
Read-only TMDB requests do not require approval. External Laminar tracing is
not connected.

Discovery by genre, plot, or mood, runtime information, and streaming
availability are not implemented yet. The next tool could be `getMovieDetails`
or `discoverMovies`.

## Project structure and code origins

```text
src/
  agent/
    run.ts                  # Agent loop from agents-v2, adapted for movie search
    executeTool.ts          # Validation and manual tool execution
    tools/searchMovies.ts   # Tool definition and Zod input schema
    system/prompt.ts        # Movie assistant behavior
    context/                # Context management from agents-v2
  movies/
    tmdb.ts                 # TMDB client using native fetch
    types.ts                # Search types adapted from my-movies
  ui/                       # Ink UI from agents-v2
  search.ts                 # Direct CLI without an LLM
  config.ts                 # Local .env loading
  server/                   # HTTP API, chat sessions, and static build serving
web/
  src/components/           # MovieCard, SearchBar, Pagination, MovieDialog, Chat
  src/App.tsx               # Search, editorial selection, and saved movies
  src/styles.css            # Responsive interface
vite.config.ts              # Client build configuration
tests/                      # HTTP contracts and agent loop with a test provider
```

The endpoint, request parameters, and pagination come from
`my-movies/src/app/services/searchService.ts` and `src/app/api.ts`. Types from
`src/app/models.ts` and `src/utils/models.ts` have been narrowed to the actual
search response fields: the old application's detailed `Movie` type included
fields that `/search/movie` does not return. Redux, the old routing setup, and
hardcoded API keys were not carried over.

The tool definition has no `execute` function: the manual loop calls the
dispatcher itself so the AI SDK does not execute the request twice. Results are
serialized as JSON. Conversation history keeps tool-call messages paired with
their results.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

Tests do not use real API keys or call external services. They cover TMDB
requests, parameters, posters, pagination, authentication, results, errors, the
full tool-calling loop, conversation history, and the step limit. HTTP tests also
cover server-side search, selection caching, chat streaming, sessions, request
validation, and private files being inaccessible through the static server.

After building, run `node dist/cli.js` or
`node dist/search.js "Inception" 2010`. Run commands from the project directory
so the local `.env` is loaded.

## Data source

Data: [The Movie Database (TMDB)](https://www.themoviedb.org).

This product uses the TMDB API but is not endorsed or certified by TMDB.

Usage and attribution terms: [TMDB FAQ](https://developer.themoviedb.org/docs/faq).
