import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { embeddedApi } from "./store.ts";
import type { Config } from "../core.ts";

// Serve the production bundle and its authenticated, same-origin data on loopback.
export function serveDashboard(c: Config, port: number) {
  const assets = new URL("../../src/main/resources/static/", import.meta.url);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'",
      );
      if (url.pathname.startsWith("/api/v1/")) {
        const auth = req.headers.authorization;
        if (!auth?.startsWith("Bearer ")) {
          res.writeHead(401).end();
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 1048576) {
            res.writeHead(413).end();
            return;
          }
          chunks.push(chunk);
        }
        const data = size
          ? JSON.parse(Buffer.concat(chunks).toString())
          : undefined;
        const reply = await embeddedApi(
          { ...c, key: auth.slice(7) },
          url.pathname.slice(8) + url.search,
          data,
          req.method ?? "GET",
        );
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(reply));
        return;
      }
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (file !== "index.html" && !/^assets\/[\w.-]+\.(css|js)$/.test(file)) {
        res.writeHead(404).end();
        return;
      }
      const bytes = await readFile(new URL(file, assets));
      res.setHeader(
        "Content-Type",
        file.endsWith(".js")
          ? "text/javascript"
          : file.endsWith(".css")
            ? "text/css"
            : "text/html",
      );
      res.end(bytes);
    } catch (e: any) {
      res
        .writeHead(
          e.message === "Project access denied"
            ? 403
            : e.code === "ENOENT"
              ? 404
              : 400,
        )
        .end();
    }
  });
  server.listen(port, "127.0.0.1", () =>
    console.log(
      "Dashboard at http://127.0.0.1:" +
        (server.address() as { port: number }).port,
    ),
  );
  return server;
}
