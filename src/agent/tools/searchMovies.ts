import { tool } from "ai";
import { z } from "zod";

export const searchMoviesInputSchema = z.object({
	query: z
		.string()
		.trim()
		.min(1)
		.max(200)
		.describe("Movie title to search for."),
	year: z
		.number()
		.int()
		.min(1800)
		.max(9999)
		.optional()
		.describe(
			"Optional release year to distinguish movies with the same title.",
		),
	page: z
		.number()
		.int()
		.min(1)
		.max(500)
		.default(1)
		.describe(
			"TMDB result page. Increment when the user asks for more results.",
		),
	language: z
		.string()
		.regex(/^[a-z]{2}-[A-Z]{2}$/)
		.default("en-US")
		.describe("Language of titles and descriptions, e.g. en-US or uk-UA."),
	limit: z
		.number()
		.int()
		.min(1)
		.max(10)
		.default(5)
		.describe("Maximum results to return from this page."),
});

export const searchMovies = tool({
	description:
		"Search TMDB for movies by original, translated or alternative title. " +
		"Supports an optional release year and pagination. This is a title search, " +
		"not a genre, plot, runtime or streaming-availability search.",
	inputSchema: searchMoviesInputSchema,
});
