import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, relative, resolve } from "node:path";
import { createApiHandler, json, type ApiOptions } from "./api.ts";

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
export interface AppOptions extends ApiOptions {
  staticDir?: string;
  middleware?: Middleware;
}

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2",
};

export function createMovieApp(options: AppOptions = {}) {
  const api = createApiHandler(options);
  async function route(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (await api(req, res, url)) return;
    if (options.middleware) {
      options.middleware(req, res, () => { res.writeHead(404); res.end("Not found"); });
      return;
    }
    if (!options.staticDir || !["GET", "HEAD"].includes(req.method ?? "")) {
      res.writeHead(404); res.end("Not found"); return;
    }
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.includes("\0") || pathname.split("/").some((part) => part.startsWith("."))) {
      res.writeHead(404); res.end("Not found"); return;
    }
    const root = resolve(options.staticDir);
    let filename = resolve(root, "." + pathname);
    if (relative(root, filename).startsWith("..")) {
      res.writeHead(404); res.end("Not found"); return;
    }
    if (!extname(pathname)) filename = resolve(root, "index.html");
    try {
      const content = await readFile(filename);
      res.writeHead(200, {
        "Content-Type": mime[extname(filename)] ?? "application/octet-stream",
        "Cache-Control": extname(filename) === ".html" ? "no-cache" : "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(req.method === "HEAD" ? undefined : content);
    } catch {
      res.writeHead(404); res.end("Not found");
    }
  }
  return (req: IncomingMessage, res: ServerResponse) => {
    void route(req, res).catch(() => {
      if (!res.headersSent) json(res, 500, { ok: false, error: { message: "Не вдалося обробити запит. Спробуйте ще раз." } });
      else res.end();
    });
  };
}
