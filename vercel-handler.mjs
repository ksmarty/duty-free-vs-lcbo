// Vercel serverless entry point.
//
// On a static host the app has no server, so src/lib/lcbo.ts falls back to
// calling https://www.lcbo.com/graphql directly — which the browser blocks:
// LCBO's CloudFront answers the CORS preflight with HTTP 503 ("Response to
// preflight request doesn't pass access control check: It does not have HTTP
// ok status"). This function is that missing server:
//
//   POST /api/lcbo      → GraphQL passthrough to the LCBO storefront
//   GET  /api/          → browsable catalogue page (api-page.mjs)
//   GET  /api/v1/...    → the read-only JSON API (lcbo-api.mjs)
//
// It reuses the same two dependency-free modules that server.mjs and the Vite
// dev plugin use, so behaviour is identical in dev, locally and on Vercel.
//
// Vercel's `api/` directory only routes single-segment dynamic files, so every
// path below has its own thin re-export of this handler (see api/v1/*.js):
// the routing lives in the file tree, the logic lives here.

import { createLcboApi } from "./lcbo-api.mjs";

const GRAPHQL_ENDPOINT = "https://www.lcbo.com/graphql";
// CloudFront 403s any user-agent containing "HeadlessChrome", so send our own.
const USER_AGENT = "duty-free-vs-lcbo/0.1 (personal price check)";
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const TIMEOUT_MS = 15_000;

const graphqlCache = new Map();
const api = createLcboApi();

export default async function handler(req, res) {
  const url = new URL(req.url ?? "/", `https://${req.headers.host ?? "localhost"}`);
  const pathname = url.pathname;

  if (pathname === "/api/lcbo" || pathname === "/api/lcbo/") {
    return proxyGraphql(req, res);
  }

  // The API layer addresses everything by path and looks for "/api/" in it, so
  // hand it a URL that always contains that marker (Vercel may deliver "/api"
  // for a bare directory request).
  const apiPath = pathname === "/api" ? "/api/" : pathname;
  req.url = apiPath + url.search;

  try {
    const handled = await api(req, res);
    if (!handled) {
      res.statusCode = 404;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.setHeader("access-control-allow-origin", "*");
      res.end(JSON.stringify({ ok: false, error: `No route for ${pathname}` }, null, 2));
    }
  } catch (error) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.setHeader("access-control-allow-origin", "*");
      res.end(JSON.stringify({ ok: false, error: error?.message ?? "Unexpected error" }, null, 2));
    } else {
      res.end();
    }
  }
}

async function proxyGraphql(req, res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("access-control-max-age", "86400");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("allow", "POST, OPTIONS");
    res.end(JSON.stringify({ errors: [{ message: "Use POST." }] }));
    return;
  }

  let body;
  try {
    body = await readBody(req);
  } catch {
    body = "";
  }
  if (!body) {
    res.statusCode = 400;
    res.end(JSON.stringify({ errors: [{ message: "Empty request body." }] }));
    return;
  }

  const key = body;
  const hit = graphqlCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    res.statusCode = hit.status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("x-proxy-cache", "hit");
    res.end(hit.payload);
    return;
  }

  try {
    const upstream = await fetch(GRAPHQL_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        store: "en",
        "user-agent": USER_AGENT,
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const payload = await upstream.text();
    const contentType = upstream.headers.get("content-type") ?? "";
    const okJson = contentType.includes("json");

    if (upstream.ok && okJson) {
      if (graphqlCache.size >= CACHE_MAX) graphqlCache.delete(graphqlCache.keys().next().value);
      graphqlCache.set(key, { at: Date.now(), status: 200, payload });
    }

    res.statusCode = upstream.ok && okJson ? 200 : upstream.status === 200 ? 502 : upstream.status;
    res.setHeader("content-type", okJson ? "application/json; charset=utf-8" : "text/plain; charset=utf-8");
    res.setHeader("x-proxy-cache", "miss");
    res.end(upstream.ok && okJson ? payload : stripHtml(payload));
  } catch (error) {
    res.statusCode = 504;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        errors: [{ message: `Could not reach www.lcbo.com (${error?.message ?? "timeout"})` }],
      }),
    );
  }
}

function readBody(req) {
  if (typeof req.body === "string") return Promise.resolve(req.body);
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString("utf8"));
  if (req.body && typeof req.body === "object") return Promise.resolve(JSON.stringify(req.body));

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// An HTML answer from CloudFront is the storefront's maintenance page, not a
// GraphQL response — say so instead of dumping markup on the client.
function stripHtml(text) {
  if (!/^\s*</.test(text ?? "")) return text ?? "";
  return JSON.stringify({
    errors: [
      {
        message:
          "www.lcbo.com answered with an HTML page instead of JSON — the storefront is probably in maintenance mode. Try again in a minute.",
      },
    ],
  });
}
