import { defineConfig } from "vite";
import type { Connect, ViteDevServer, PreviewServer } from "vite";
import react from "@vitejs/plugin-react";
import { createLcboApi } from "./lcbo-api.mjs";

/**
 * lcbo.com's catalogue GraphQL answers with `access-control-allow-origin: *`
 * but fails the CORS preflight (CloudFront replies 503 to OPTIONS), so a browser
 * cannot POST to it directly. Both the dev server and server.mjs expose the same
 * `/api/lcbo` passthrough; the app falls back to a direct call if it is missing.
 */
function baseFromArgs(): string {
  const i = process.argv.indexOf("--base");
  const raw = i >= 0 ? process.argv[i + 1] : "/";
  if (!raw || raw === "/" || raw === "." || raw === "./") return "/";
  const withSlash = raw.startsWith("/") ? raw : `/${raw}`;
  return withSlash.endsWith("/") ? withSlash : `${withSlash}/`;
}

const HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  store: "en",
  // CloudFront rejects the "HeadlessChrome" token outright, so the proxy always
  // presents its own agent instead of forwarding whatever the browser sent.
  "user-agent": "duty-free-vs-lcbo/0.1 (personal price check)",
};

/**
 * Mounts the standalone LCBO proxy API (/api/v1/*, docs at /api/) on both the dev
 * server and `vite preview`, so it behaves the same as `node server.mjs`.
 */
function lcboApiPlugin() {
  const api = createLcboApi() as (req: Connect.IncomingMessage, res: import("node:http").ServerResponse) => Promise<boolean>;
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    api(req, res)
      .then((handled) => {
        if (!handled) next();
      })
      .catch(next);
  };

  return {
    name: "lcbo-proxy-api",
    configureServer(server: ViteDevServer) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server: PreviewServer) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(() => {
  const base = baseFromArgs();
  const proxy = {
    target: "https://www.lcbo.com",
    changeOrigin: true,
    secure: true,
    headers: HEADERS,
    rewrite: () => "/graphql",
  };

  const entries: Record<string, typeof proxy> = {
    "/api/lcbo": proxy,
  };
  if (base !== "/") entries[`${base}api/lcbo`] = proxy;

  return {
    plugins: [react(), lcboApiPlugin()],
    server: { proxy: entries },
    preview: { proxy: entries },
  };
});
