/**
 * Tiny static + proxy server, no dependencies.
 *
 *   npm run build && npm start
 *
 * lcbo.com's catalogue GraphQL is happy to be called from a server but rejects
 * the browser's CORS preflight, so the app talks to `/api/lcbo` and this file
 * forwards it. Responses are cached in memory for ten minutes, which keeps the
 * app instant on repeat lookups and keeps us well under LCBO's rate limits.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createLcboApi } from "./lcbo-api.mjs";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const DIST = join(ROOT, "dist");
const PORT = Number(process.env.PORT || 4173);
const LCBO_ENDPOINT = "https://www.lcbo.com/graphql";
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map();
const api = createLcboApi();

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function serveFile(res, path) {
  const body = await readFile(path);
  res.writeHead(200, {
    "content-type": TYPES[extname(path)] || "application/octet-stream",
    "cache-control": path.endsWith(".html") ? "no-cache" : "public, max-age=31536000, immutable",
  });
  res.end(body);
}

async function proxyLcbo(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const key = body.toString("utf8");

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "x-cache": "hit" });
    res.end(hit.text);
    return;
  }

  try {
    const upstream = await fetch(LCBO_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        store: "en",
        "user-agent": "duty-free-vs-lcbo/0.1 (personal price check)",
      },
      body,
    });
    const text = await upstream.text();
    if (upstream.ok && !text.trimStart().startsWith("<")) {
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      cache.set(key, { at: Date.now(), text });
    }
    res.writeHead(upstream.status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-cache": "miss",
    });
    res.end(text);
  } catch {
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ errors: [{ message: "Could not reach www.lcbo.com" }] }));
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  const pathname = decodeURIComponent(url.pathname);

  if (pathname.endsWith("/api/lcbo")) {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { allow: "POST, OPTIONS" });
      res.end();
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end("POST only");
      return;
    }
    await proxyLcbo(req, res);
    return;
  }

  // The standalone LCBO proxy API (and its docs page at /api/).
  if (pathname === "/api" || pathname.endsWith("/api") || pathname.endsWith("/api/") || pathname.includes("/api/")) {
    if (await api(req, res)) return;
  }

  // Strip a /preview/<id>/ style prefix so the same build works behind a proxy.
  const direct = normalize(join(DIST, pathname));
  if (direct.startsWith(DIST)) {
    try {
      const info = await stat(direct);
      if (info.isFile()) {
        await serveFile(res, direct);
        return;
      }
    } catch {
      /* fall through to the SPA entry */
    }
  }

  try {
    await serveFile(res, join(DIST, "index.html"));
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Run `npm run build` first.");
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Duty-free vs LCBO on http://localhost:${PORT}`);
});
