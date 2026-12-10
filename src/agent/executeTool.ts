import { searchMoviesInputSchema } from "./tools/searchMovies.ts";
import { searchTMDB } from "../movies/tmdb.ts";

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  if (name !== "searchMovies") {
    return JSON.stringify({ ok: false, error: { code: "UNKNOWN_TOOL", message: "Невідомий інструмент." } });
  }
  const parsed = searchMoviesInputSchema.safeParse(args);
  if (!parsed.success) {
    return JSON.stringify({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Некоректні параметри пошуку.", details: parsed.error.issues },
    });
  }
  // The runner executes tools manually; no execute function is registered
  // with streamText, so each TMDB request happens exactly once.
  const result = await searchTMDB(parsed.data);
  return JSON.stringify(result);
}
