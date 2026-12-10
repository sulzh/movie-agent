import "../config.ts";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createMovieApp } from "./app.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const production = process.argv.includes("--production");
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
	throw new Error("PORT має бути від 1 до 65535.");
const vite = production
	? undefined
	: await (await import("vite")).createServer({
			configFile: resolve(root, "vite.config.ts"),
			server: { middlewareMode: true },
		});
const server = createServer(
	createMovieApp({
		staticDir: resolve(root, "dist/web"),
		middleware: vite?.middlewares,
	}),
);
server.on("error", (error: NodeJS.ErrnoException) => {
	console.error(
		error.code === "EADDRINUSE"
			? `Порт ${port} зайнятий. Задайте інший: PORT=3001 npm run web`
			: "Не вдалося запустити вебсервер.",
	);
	void vite?.close();
	process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
	console.log(`\n  Movie Agent  http://localhost:${port}\n`);
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.once(signal, () => {
		server.close();
		server.closeAllConnections();
		void vite?.close().then(() => process.exit());
	});
}
