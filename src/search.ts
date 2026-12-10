import "./config.ts";
import { executeTool } from "./agent/executeTool.ts";

const [query, year] = process.argv.slice(2);
if (!query) {
  console.error('Використання: npm run search -- "Inception" [2010]');
  process.exitCode = 1;
} else {
  const output = await executeTool("searchMovies", {
    query,
    ...(year !== undefined ? { year: Number(year) } : {}),
  });
  const result = JSON.parse(output);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
