/**
 * The human page served at /api/.
 *
 * The JSON API is the product; this is the shop window. It is a small, dependency-free
 * catalogue browser over the same five endpoints — search cards, category browsing, store
 * lookup, and a product sheet modelled on the app's own detail modal — with the endpoint
 * reference folded away at the bottom for anyone who came for the JSON.
 */

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 32 32%27%3E%3Crect width=%2732%27 height=%2732%27 rx=%278%27 fill=%27%23173a31%27/%3E%3Cpath d=%27M13 8h6v4l3 4v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8l3-4z%27 fill=%27%23e8d9ac%27/%3E%3C/svg%3E";

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * @param {string} prefix whatever sits in front of /api ("" at the root, or e.g. "/preview/abc")
 * @param {Array<{path: string, description: string, params?: Record<string, string>}>} endpoints
 */
export function docsPage(prefix, endpoints) {
  const api = `${prefix}/api/v1`;
  const home = `${prefix}/`;

  const rows = (endpoints ?? [])
    .map((endpoint) => {
      const params = Object.entries(endpoint.params ?? {})
        .map(
          ([name, help]) =>
            `<tr><td><code>${escapeHtml(name)}</code></td><td>${escapeHtml(help)}</td></tr>`,
        )
        .join("");
      const example = endpoint.example
        ? `<p class="ref-try"><a href="${escapeHtml(endpoint.example)}">${escapeHtml(endpoint.example)}</a></p>`
        : "";
      return `<div class="ref-block">
  <h3><code>GET ${escapeHtml(endpoint.path)}</code></h3>
  <p class="ref-desc">${escapeHtml(endpoint.description)}</p>
  ${params ? `<table class="ref-table">${params}</table>` : ""}
  ${example}
</div>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" href="${FAVICON}">
<title>LCBO catalogue — browse the shelf</title>
<style>
  :root {
    --paper:#f5f0e6; --card:#fffdf8; --ink:#17150f; --ink-soft:#38332a; --muted:#726b5e;
    --line:#e6ddcb; --line-strong:#d5cab5; --green:#1d5c46; --gold:#c39439;
    --serif:"Iowan Old Style", Palatino, Georgia, serif;
    --sans:-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    --mono:ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  * { box-sizing:border-box; }
  html, body { overflow-x:hidden; }
  body { margin:0; background:var(--paper); color:var(--ink); font:14px/1.55 var(--sans);
    -webkit-font-smoothing:antialiased; }
  body.is-open { overflow:hidden; }
  button { font:inherit; color:inherit; }
  code { font-family:var(--mono); font-size:12.5px; }
  .page { max-width:940px; margin:0 auto; padding:0 22px 60px; }

  /* ---------- top bar ---------- */
  .topbar { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:22px 0 6px; }
  .brand { display:flex; align-items:center; gap:11px; }
  .brand-mark { display:grid; place-items:center; width:34px; height:34px; border-radius:10px;
    background:var(--ink); }
  .brand-mark svg { width:19px; height:19px; fill:none; stroke:#f0e2bd; stroke-width:1.5;
    stroke-linecap:round; stroke-linejoin:round; }
  .brand-name { font-family:var(--serif); font-size:16px; letter-spacing:0.005em; }
  .back-link { flex:none; font-size:12px; color:var(--muted); text-decoration:none;
    border-bottom:1px solid var(--line-strong); padding-bottom:1px; }
  .back-link:hover { color:var(--ink); border-color:var(--ink); }

  /* ---------- hero ---------- */
  .hero { padding:20px 0 4px; max-width:620px; }
  .hero h1 { font-family:var(--serif); font-size:30px; font-weight:500; line-height:1.12;
    margin:0 0 8px; letter-spacing:-0.005em; }
  .hero p { margin:0; color:var(--ink-soft); font-size:13.5px; }

  /* ---------- search ---------- */
  .search { display:flex; gap:8px; margin:20px 0 10px; }
  .search input { flex:1; min-width:0; padding:12px 14px; font:inherit; color:var(--ink);
    background:#fff; border:1px solid var(--line-strong); border-radius:11px; }
  .search input::placeholder { color:#a49b8a; }
  .search input:focus { outline:none; border-color:var(--green); box-shadow:0 0 0 3px rgba(29,92,70,0.12); }
  .search button { flex:none; padding:12px 20px; border:0; border-radius:11px; cursor:pointer;
    background:var(--ink); color:#f4eee1; font-size:12px; font-weight:600; letter-spacing:0.06em;
    text-transform:uppercase; }
  .search button:hover { background:#2b271e; }
  .chips { display:flex; flex-wrap:wrap; gap:7px; }
  .chip { padding:6px 12px; font-size:12px; color:var(--ink-soft); background:var(--card);
    border:1px solid var(--line); border-radius:999px; cursor:pointer; }
  .chip:hover { border-color:var(--green); color:var(--ink); }
  .chip.is-on { background:var(--ink); border-color:var(--ink); color:#f4eee1; }

  /* ---------- tabs ---------- */
  .tabs { display:flex; gap:20px; margin:24px 0 14px; border-bottom:1px solid var(--line); }
  .tab { padding:8px 0 9px; border:0; background:none; cursor:pointer; color:var(--muted);
    font-size:11.5px; letter-spacing:0.09em; text-transform:uppercase; }
  .tab.is-on { color:var(--ink); box-shadow:inset 0 -2px 0 var(--ink); }

  .status { margin:0 0 12px; font-size:12.5px; color:var(--muted); }
  .status.is-error { color:#a63d2c; }

  /* ---------- result cards ---------- */
  .cards { list-style:none; display:grid; grid-template-columns:repeat(auto-fill, minmax(272px, 1fr));
    gap:9px; margin:0; padding:0; }
  .card-btn { display:grid; grid-template-columns:54px minmax(0,1fr) auto; align-items:center;
    gap:12px; width:100%; padding:11px 13px; text-align:left; cursor:pointer; background:var(--card);
    border:1px solid var(--line); border-radius:13px; transition:border-color 120ms ease, box-shadow 120ms ease; }
  .card-btn:hover { border-color:var(--line-strong); box-shadow:0 10px 22px -18px rgba(23,21,15,0.8); }
  .card-thumb { width:54px; height:54px; object-fit:contain; background:#fff; border-radius:9px;
    border:1px solid var(--line); }
  .card-thumb.is-empty { background:linear-gradient(160deg,#f7f2e6,#efe7d6); }
  .card-main { display:flex; flex-direction:column; gap:2px; min-width:0; }
  .card-name { font-family:var(--serif); font-size:14.5px; line-height:1.24;
    display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .card-meta { font-size:11.5px; color:var(--muted); overflow-wrap:anywhere; }
  .card-price { display:flex; flex-direction:column; align-items:flex-end; gap:1px; flex:none; }
  .card-money { font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; }
  .card-per { font-size:10.5px; color:var(--muted); white-space:nowrap; }
  .more { display:block; margin:16px auto 0; padding:9px 18px; cursor:pointer; background:var(--card);
    border:1px solid var(--line-strong); border-radius:999px; font-size:12px; color:var(--ink-soft); }
  .more:hover { background:#f7f2e6; border-color:var(--green); }

  /* ---------- category list ---------- */
  .cat-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:9px; }
  .cat-btn { display:flex; flex-direction:column; gap:3px; padding:12px 14px; text-align:left;
    cursor:pointer; background:var(--card); border:1px solid var(--line); border-radius:12px; }
  .cat-btn:hover { border-color:var(--green); }
  .cat-name { font-family:var(--serif); font-size:14.5px; }
  .cat-path { font-family:var(--mono); font-size:10.5px; color:var(--muted); overflow-wrap:anywhere; }
  .cat-count { font-size:11px; color:var(--gold); letter-spacing:0.04em; text-transform:uppercase; }
  .cat-back { grid-column:1 / -1; justify-self:start; }

  /* ---------- stores ---------- */
  .store-list { list-style:none; margin:14px 0 0; padding:0; }
  .store { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:14px; align-items:baseline;
    padding:11px 2px; border-top:1px solid var(--line); }
  .store:first-child { border-top:0; }
  .store-name { font-size:13.5px; font-weight:600; }
  .store-addr { font-size:12px; color:var(--muted); }
  .store-city { font-size:11px; letter-spacing:0.06em; text-transform:uppercase; color:var(--muted);
    white-space:nowrap; }

  /* ---------- skeletons ---------- */
  .sk { background:linear-gradient(90deg, #efe7d6 25%, #f7f2e6 37%, #efe7d6 63%);
    background-size:400% 100%; animation:shimmer 1.4s ease infinite; border-radius:7px; }
  .sk-card { height:78px; border:1px solid var(--line); border-radius:13px; }
  @keyframes shimmer { from { background-position:100% 0; } to { background-position:0 0; } }

  /* ---------- endpoint reference ---------- */
  .reference { margin-top:40px; border-top:1px solid var(--line); padding-top:16px; }
  .reference > summary { cursor:pointer; font-size:11.5px; letter-spacing:0.09em; text-transform:uppercase;
    color:var(--muted); }
  .reference > summary:hover { color:var(--ink); }
  .ref-intro { margin:14px 0 18px; font-size:13px; color:var(--ink-soft); max-width:64ch; }
  .ref-block { padding:14px 0; border-top:1px solid var(--line); }
  .ref-block h3 { margin:0 0 4px; font-size:13px; font-weight:600; }
  .ref-desc { margin:0 0 8px; font-size:12.5px; color:var(--muted); }
  .ref-table { width:100%; border-collapse:collapse; }
  .ref-table td { padding:5px 10px 5px 0; border-top:1px solid var(--line); vertical-align:top;
    font-size:12.5px; }
  .ref-table td:first-child { width:140px; }
  .ref-table td:last-child { color:var(--muted); }
  .ref-try { margin:8px 0 0; font-size:12px; overflow-wrap:anywhere; }
  .ref-try a { color:var(--green); text-decoration-color:rgba(29,92,70,0.35);
    text-underline-offset:2px; }

  footer { margin-top:34px; font-size:11px; color:#9c9484; }
  footer a { color:var(--muted); }

  /* ---------- product sheet ---------- */
  .backdrop { position:fixed; inset:0; z-index:60; display:flex; align-items:center;
    justify-content:center; padding:22px; background:rgba(23,21,15,0.55);
    animation:fade 140ms ease; }
  .backdrop[hidden] { display:none; }
  .sheet { width:100%; max-width:560px; max-height:calc(100dvh - 44px); overflow-y:auto;
    background:var(--card); border-radius:16px; box-shadow:0 24px 60px rgba(23,21,15,0.32);
    animation:rise 180ms cubic-bezier(0.2,0.8,0.3,1); }
  .sheet-bar { position:sticky; top:0; z-index:2; display:flex; align-items:center;
    justify-content:space-between; gap:12px; padding:11px 16px; background:var(--card);
    border-bottom:1px solid var(--line); font-size:11px; letter-spacing:0.06em;
    text-transform:uppercase; color:var(--muted); }
  .sheet-close { width:27px; height:27px; display:grid; place-items:center; cursor:pointer;
    background:transparent; border:1px solid var(--line-strong); border-radius:999px; font-size:13px;
    line-height:1; color:var(--ink-soft); }
  .sheet-close:hover { background:#f7f2e6; }
  .sheet-body { padding:18px 20px 22px; }
  .sheet-head { display:grid; grid-template-columns:96px minmax(0,1fr); gap:16px; align-items:start; }
  .sheet-media { width:96px; height:120px; object-fit:contain; background:#fff; border:1px solid var(--line);
    border-radius:11px; }
  .sheet-title { font-family:var(--serif); font-size:21px; font-weight:500; line-height:1.18; margin:0 0 5px; }
  .sheet-price { display:flex; align-items:baseline; gap:8px; font-size:18px; font-weight:600;
    font-variant-numeric:tabular-nums; }
  .sheet-was { font-size:12.5px; font-weight:400; color:var(--muted); }
  .sheet-sub { margin:5px 0 0; font-size:12px; color:var(--muted); }
  .pill { display:inline-flex; margin-top:8px; padding:3px 9px; font-size:10.5px; letter-spacing:0.06em;
    text-transform:uppercase; color:var(--green); background:rgba(29,92,70,0.09); border-radius:999px; }
  .sheet-facts { display:grid; grid-template-columns:1fr 1fr; gap:12px 18px; margin:20px 0 0;
    padding-top:16px; border-top:1px solid var(--line); }
  .sheet-facts div { min-width:0; }
  .sheet-facts dt { font-size:10px; letter-spacing:0.08em; text-transform:uppercase; color:var(--muted); }
  .sheet-facts dd { margin:2px 0 0; font-size:13px; font-variant-numeric:tabular-nums;
    overflow-wrap:anywhere; }
  .sheet-h { margin:22px 0 8px; font-size:10.5px; letter-spacing:0.1em; text-transform:uppercase;
    color:var(--muted); }
  .sheet-chips { display:flex; flex-wrap:wrap; gap:6px; }
  .sheet-chip { padding:4px 9px; font-size:11.5px; color:var(--ink-soft); background:#f7f2e6;
    border-radius:999px; }
  .sheet-prose { font-size:13px; line-height:1.55; color:var(--ink-soft); white-space:pre-line; }
  .stock-line { font-size:12.5px; color:var(--ink-soft); margin:0 0 6px; }
  .stock-list { list-style:none; margin:0; padding:0; }
  .stock-list li { display:flex; justify-content:space-between; gap:12px; padding:6px 0;
    border-top:1px solid var(--line); font-size:12.5px; }
  .stock-list li span:last-child { color:var(--muted); white-space:nowrap; }
  .sheet-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:18px;
    padding-top:14px; border-top:1px solid var(--line); }
  .sheet-link { font-size:11.5px; color:var(--green); text-decoration:none;
    border-bottom:1px solid rgba(29,92,70,0.3); }
  .sheet-link:hover { border-color:var(--green); }
  .raw { margin:14px 0 0; }
  .raw > summary { cursor:pointer; font-size:10.5px; letter-spacing:0.1em; text-transform:uppercase;
    color:var(--muted); }
  .raw pre { margin:8px 0 0; padding:13px; max-height:260px; overflow:auto; background:#17150f;
    color:#e8e2d4; border-radius:10px; font-family:var(--mono); font-size:11.5px; line-height:1.5; }
  .sheet-state { padding:26px 20px; font-size:13px; color:var(--ink-soft); }
  .sheet-state.is-error { color:#a63d2c; }

  @keyframes fade { from { opacity:0; } to { opacity:1; } }
  @keyframes rise { from { opacity:0; transform:translateY(10px); } to { opacity:1; transform:none; } }

  @media (max-width:560px) {
    .page { padding:0 16px 48px; }
    .hero h1 { font-size:25px; }
    .cards, .cat-grid { grid-template-columns:minmax(0,1fr); }
    .search { flex-wrap:wrap; }
    .search button { width:100%; }
    .backdrop { padding:0; align-items:flex-end; }
    .sheet { max-width:100%; max-height:92dvh; border-radius:16px 16px 0 0; }
    .sheet-head { grid-template-columns:76px minmax(0,1fr); gap:13px; }
    .sheet-media { width:76px; height:98px; }
    .sheet-title { font-size:19px; }
    .sheet-facts { grid-template-columns:minmax(0,1fr); gap:10px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .backdrop, .sheet { animation:none; }
    .sk { animation:none; }
  }
</style>
</head>
<body>
<div class="page">
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M13 4h6v4l3 4v15a1 1 0 0 1-1 1H11a1 1 0 0 1-1-1V12l3-4z"/><path d="M10 17h12"/></svg></span>
      <span class="brand-name">LCBO catalogue</span>
    </div>
    <a class="back-link" href="${home}">Price comparison &rarr;</a>
  </header>

  <section class="hero">
    <h1>Everything the LCBO shelves, in one search.</h1>
    <p>Live shelf prices, per-litre maths and per-store stock — read straight from the same
    catalogue the store front uses. Prefer the raw data? The same five endpoints answer JSON at
    <code>${escapeHtml(api)}</code>.</p>
  </section>

  <form class="search" id="search-form" role="search">
    <input id="q" name="q" type="search" autocomplete="off" placeholder="Grey Goose, malbec, Corona…"
      aria-label="Search the LCBO catalogue" />
    <button type="submit">Search</button>
  </form>
  <div class="chips" id="chips"></div>

  <nav class="tabs" role="tablist" aria-label="Views">
    <button class="tab is-on" id="tab-bottles" role="tab" aria-selected="true" aria-controls="panel-bottles">Bottles</button>
    <button class="tab" id="tab-categories" role="tab" aria-selected="false" aria-controls="panel-categories">Categories</button>
    <button class="tab" id="tab-stores" role="tab" aria-selected="false" aria-controls="panel-stores">Stores</button>
  </nav>

  <section id="panel-bottles" role="tabpanel" aria-labelledby="tab-bottles">
    <p class="status" id="status" aria-live="polite">Loading bottles…</p>
    <ul class="cards" id="results"></ul>
    <button class="more" id="more" type="button" hidden>Show more</button>
  </section>

  <section id="panel-categories" role="tabpanel" aria-labelledby="tab-categories" hidden>
    <p class="status" id="cat-status" aria-live="polite">Loading categories…</p>
    <div class="cat-grid" id="cats"></div>
  </section>

  <section id="panel-stores" role="tabpanel" aria-labelledby="tab-stores" hidden>
    <form class="search" id="store-form" role="search">
      <input id="city" name="city" type="search" autocomplete="off" placeholder="City: Toronto, Ottawa, Kingston…"
        aria-label="Filter stores by city" />
      <button type="submit">Filter</button>
    </form>
    <p class="status" id="store-status" aria-live="polite">Loading stores…</p>
    <ul class="store-list" id="stores"></ul>
  </section>

  <details class="reference">
    <summary>Endpoint reference</summary>
    <p class="ref-intro">Five read-only GETs over the same catalogue. Nothing is authenticated, CORS is
    open, responses are cached in memory for a few minutes, and every JSON body carries
    <code>tookMs</code>.</p>
    ${rows}
  </details>

  <footer>Data &copy; LCBO, fetched live. Not affiliated with the LCBO. &middot;
    <a href="${home}">Price comparison app</a></footer>
</div>

<div class="backdrop" id="backdrop" hidden>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="sheet-bar">
      <span>lcbo.com</span>
      <button class="sheet-close" id="sheet-close" type="button" aria-label="Close">&#10005;</button>
    </div>
    <div class="sheet-state" id="sheet-state">Loading the bottle…</div>
    <div id="sheet-body" hidden>
      <div class="sheet-body">
        <div class="sheet-head">
          <img class="sheet-media" id="sheet-media" alt="" />
          <div>
            <h2 class="sheet-title" id="sheet-title"></h2>
            <div class="sheet-price">
              <span id="sheet-price"></span>
              <s class="sheet-was" id="sheet-was" hidden></s>
            </div>
            <p class="sheet-sub" id="sheet-sub"></p>
            <span class="pill" id="sheet-pill" hidden></span>
          </div>
        </div>

        <dl class="sheet-facts" id="sheet-facts"></dl>

        <div id="sheet-cats-wrap" hidden>
          <h3 class="sheet-h">Filed under</h3>
          <div class="sheet-chips" id="sheet-cats"></div>
        </div>

        <div id="sheet-desc-wrap" hidden>
          <h3 class="sheet-h">The LCBO's note</h3>
          <p class="sheet-prose" id="sheet-desc"></p>
        </div>

        <div id="sheet-stock-wrap" hidden>
          <h3 class="sheet-h">Where it's stocked</h3>
          <p class="stock-line" id="sheet-stock-line"></p>
          <ul class="stock-list" id="sheet-stock"></ul>
        </div>

        <div class="sheet-actions">
          <a class="sheet-link" id="sheet-json" href="#" target="_blank" rel="noreferrer noopener">Product JSON &nearr;</a>
          <a class="sheet-link" id="sheet-store-json" href="#" target="_blank" rel="noreferrer noopener">Stock JSON &nearr;</a>
        </div>

        <details class="raw">
          <summary>Raw record</summary>
          <pre id="sheet-raw"></pre>
        </details>
      </div>
    </div>
  </div>
</div>

<script>
(function () {
  var API = ${JSON.stringify(api)};
  var QUICK = ["Grey Goose", "whisky", "malbec", "Corona", "prosecco", "cream liqueur"];

  var $ = function (id) { return document.getElementById(id); };
  var money = function (value) {
    return value === null || value === undefined ? "—" : "$" + Number(value).toFixed(2);
  };
  var volume = function (ml) {
    if (!ml) return "";
    if (ml >= 1000) return (Math.round(ml / 100) / 10) + " L";
    return Math.round(ml) + " mL";
  };
  var el = function (tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null && text !== "") node.textContent = text;
    return node;
  };

  function getJSON(url) {
    return fetch(url).then(function (res) {
      return res.json().then(
        function (data) {
          if (!res.ok || !data || data.ok === false) {
            throw new Error((data && data.error) || "Request failed (" + res.status + ")");
          }
          return data;
        },
        function () { throw new Error("Response was not JSON (" + res.status + ")."); },
      );
    });
  }

  var COUNTRIES = {
    FR: "France", IT: "Italy", ES: "Spain", PT: "Portugal", DE: "Germany", GB: "United Kingdom",
    IE: "Ireland", US: "United States", CA: "Canada", MX: "Mexico", AU: "Australia",
    NZ: "New Zealand", AR: "Argentina", CL: "Chile", ZA: "South Africa", JP: "Japan",
    SC: "Scotland", AT: "Austria", GR: "Greece", HU: "Hungary", NL: "Netherlands",
  };
  var countryName = function (code) {
    if (!code) return null;
    return COUNTRIES[String(code).toUpperCase()] || code;
  };

  var state = { open: false, q: "", category: "", page: 1, lastFocus: null };

  // ---------------------------------------------------------------- tabs

  function showPanel(name) {
    ["bottles", "categories", "stores"].forEach(function (key) {
      $("panel-" + key).hidden = key !== name;
      $("tab-" + key).classList.toggle("is-on", key === name);
      $("tab-" + key).setAttribute("aria-selected", key === name ? "true" : "false");
    });
  }
  $("tab-bottles").addEventListener("click", function () { showPanel("bottles"); });
  $("tab-categories").addEventListener("click", function () {
    showPanel("categories");
    if (!$("cats").childElementCount) loadCategories();
  });
  $("tab-stores").addEventListener("click", function () {
    showPanel("stores");
    if (!$("stores").childElementCount) loadStores("");
  });

  // ---------------------------------------------------------------- search

  function skeleton(count) {
    var list = $("results");
    list.textContent = "";
    for (var i = 0; i < count; i += 1) {
      var li = el("li");
      li.append(el("div", "sk sk-card"));
      list.append(li);
    }
  }

  function card(item) {
    var li = el("li");
    var button = el("button", "card-btn");
    button.type = "button";

    var img = el("img", "card-thumb");
    if (item.thumbnail) {
      img.src = item.thumbnail;
      img.alt = "";
      img.loading = "lazy";
    } else {
      img.className += " is-empty";
      img.alt = "";
    }

    var main = el("span", "card-main");
    main.append(el("span", "card-name", item.name));
    var meta = [];
    if (item.packageLabel) meta.push(item.packageLabel);
    else if (item.volumeMl) meta.push(volume(item.volumeMl));
    if (item.units > 1 && item.volumeMl) meta.push(volume(item.volumeMl) + " total");
    main.append(el("span", "card-meta", meta.join(" · ")));

    var price = el("span", "card-price");
    price.append(el("span", "card-money", money(item.price)));
    if (item.perLitre) price.append(el("span", "card-per", money(item.perLitre) + " / L"));

    button.append(img, main, price);
    button.addEventListener("click", function () { openSheet(item.sku, button); });
    li.append(button);
    return li;
  }

  function runSearch(term, category, page, append, label) {
    var url = API + "/search?pageSize=24&page=" + page;
    if (term) url += "&q=" + encodeURIComponent(term);
    if (category) url += "&category=" + encodeURIComponent(category);

    state.q = term;
    state.category = category;
    state.label = label || "";
    var status = $("status");
    status.classList.remove("is-error");
    $("more").hidden = true;

    if (!append) {
      status.textContent = "Searching the catalogue…";
      skeleton(6);
    }

    return getJSON(url)
      .then(function (data) {
        var list = $("results");
        if (!append) list.textContent = "";
        data.items.forEach(function (item) { list.append(card(item)); });

        if (!data.items.length) {
          status.textContent = state.label
            ? 'No bottles filed under "' + state.label + '" — try another shelf, or search above.'
            : 'Nothing matched "' + (term || "that filter") + '". Try fewer words.';
          status.classList.add("is-error");
          return;
        }
        var heading = state.label
          ? "Browsing " + state.label
          : 'Showing "' + (term || "the catalogue") + '"';
        status.textContent =
          heading + " · " + data.count + " of " + data.totalMatches.toLocaleString() + " bottles" +
          (data.volumeFiltered ? " (volume filtered)" : "");
        state.page = page;
        $("more").hidden = data.items.length < 24 || data.count >= data.totalMatches;
      })
      .catch(function (error) {
        if (!append) $("results").textContent = "";
        status.textContent = error.message;
        status.classList.add("is-error");
      });
  }

  $("search-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var term = $("q").value.trim();
    showPanel("bottles");
    runSearch(term, "", 1, false);
  });

  $("more").addEventListener("click", function () {
    runSearch(state.q, state.category, state.page + 1, true, state.label);
  });

  var chips = $("chips");
  QUICK.forEach(function (term) {
    var chip = el("button", "chip", term);
    chip.type = "button";
    chip.addEventListener("click", function () {
      $("q").value = term;
      showPanel("bottles");
      runSearch(term, "", 1, false);
    });
    chips.append(chip);
  });

  // ---------------------------------------------------------------- categories

  var catTrail = [];

  function loadCategories(parentUid) {
    var status = $("cat-status");
    status.classList.remove("is-error");
    status.textContent = "Loading categories…";
    var url = API + "/categories?productsOnly=1&pageSize=60";
    if (parentUid) url += "&parent=" + encodeURIComponent(parentUid);

    return getJSON(url)
      .then(function (data) {
        var grid = $("cats");
        grid.textContent = "";

        if (catTrail.length) {
          var upLabel = catTrail.length > 1 ? catTrail[catTrail.length - 2].name : "All categories";
          var back = el("button", "chip cat-back", "← " + upLabel);
          back.type = "button";
          back.addEventListener("click", function () {
            catTrail.pop();
            loadCategories(catTrail.length ? catTrail[catTrail.length - 1].uid : "");
          });
          grid.append(back);
        }

        data.items.forEach(function (item) {
          var button = el("button", "cat-btn");
          button.type = "button";
          button.append(el("span", "cat-name", item.name));
          button.append(el("span", "cat-path", item.urlPath || ""));
          if (item.childrenCount) {
            button.append(el("span", "cat-count", item.childrenCount + " sub-categories"));
          }
          button.addEventListener("click", function () {
            if (item.childrenCount) {
              catTrail.push({ uid: item.uid, name: item.name });
              loadCategories(item.uid);
              return;
            }
            $("q").value = "";
            showPanel("bottles");
            runSearch("", item.uid, 1, false, item.name);
          });
          grid.append(button);
        });

        var where = catTrail.length ? catTrail[catTrail.length - 1].name : "the product tree";
        status.textContent = data.count + " categories under " + where +
          (catTrail.length ? " · tap a shelf to see its bottles" : "");
      })
      .catch(function (error) {
        status.textContent = error.message;
        status.classList.add("is-error");
      });
  }

  // ---------------------------------------------------------------- stores

  function loadStores(city) {
    var status = $("store-status");
    status.classList.remove("is-error");
    status.textContent = "Loading stores…";
    var url = API + "/stores?limit=40" + (city ? "&city=" + encodeURIComponent(city) : "");
    return getJSON(url)
      .then(function (data) {
        var list = $("stores");
        list.textContent = "";
        data.items.forEach(function (store) {
          var li = el("li", "store");
          var main = el("div");
          main.append(el("div", "store-name", store.name));
          main.append(el("div", "store-addr", store.street || ""));
          li.append(main);
          li.append(el("span", "store-city", store.postalCode || store.city || ""));
          list.append(li);
        });
        if (!data.items.length) {
          status.textContent = city
            ? "No store matched that city. LCBO spells them his own way — try fewer letters."
            : "No stores returned.";
          status.classList.add("is-error");
          return;
        }
        status.textContent = data.count + " of " + data.totalStores + " stores" +
          (city ? " in " + city : " (first " + data.count + ")");
      })
      .catch(function (error) {
        status.textContent = error.message;
        status.classList.add("is-error");
      });
  }

  $("store-form").addEventListener("submit", function (event) {
    event.preventDefault();
    loadStores($("city").value.trim());
  });

  // ---------------------------------------------------------------- product sheet

  var backdrop = $("backdrop");

  function closeSheet() {
    state.open = false;
    backdrop.hidden = true;
    document.body.classList.remove("is-open");
    if (state.lastFocus) state.lastFocus.focus();
  }

  function factRow(dl, label, value) {
    if (!value && value !== 0) return;
    var wrap = el("div");
    wrap.append(el("dt", null, label));
    wrap.append(el("dd", null, value));
    dl.append(wrap);
  }

  function renderSheet(product, stock) {
    var stateNode = $("sheet-state");
    stateNode.hidden = true;
    $("sheet-body").hidden = false;

    var media = $("sheet-media");
    if (product.image || product.thumbnail) {
      media.src = product.image || product.thumbnail;
      media.alt = "";
    } else {
      media.removeAttribute("src");
      media.style.background = "linear-gradient(160deg,#f7f2e6,#efe7d6)";
    }

    $("sheet-title").textContent = product.name || "LCBO bottle";
    $("sheet-price").textContent = money(product.price);

    var was = $("sheet-was");
    if (product.regularPrice && product.discount > 0) {
      was.textContent = money(product.regularPrice);
      was.hidden = false;
    } else {
      was.hidden = true;
    }

    var sub = [];
    if (product.packageLabel) sub.push(product.packageLabel);
    else if (product.volumeMl) sub.push(volume(product.volumeMl));
    if (product.perLitre) sub.push(money(product.perLitre) + " per litre");
    $("sheet-sub").textContent = sub.join(" · ");

    var pill = $("sheet-pill");
    if (product.stockStatus) {
      pill.textContent = product.stockStatus === "IN_STOCK" ? "In stock" : "Sold out";
      pill.hidden = false;
    } else {
      pill.hidden = true;
    }

    var facts = $("sheet-facts");
    facts.textContent = "";
    factRow(facts, "SKU", product.sku);
    factRow(facts, "Price", money(product.price));
    factRow(facts, "Per litre", product.perLitre ? money(product.perLitre) : null);
    factRow(facts, "Per 750 mL", product.perLitre ? money((product.perLitre * 0.75)) : null);
    factRow(facts, "Volume", product.volumeMl ? volume(product.volumeMl) : null);
    factRow(facts, "Units", product.units > 1 ? product.units + " × " + volume(product.unitVolumeMl) : null);
    factRow(facts, "Country", countryName(product.country));
    factRow(facts, "Currency", product.currency);

    var cats = $("sheet-cats");
    cats.textContent = "";
    (product.categories || []).forEach(function (name) {
      cats.append(el("span", "sheet-chip", name));
    });
    $("sheet-cats-wrap").hidden = !(product.categories && product.categories.length);

    var desc = $("sheet-desc");
    desc.textContent = product.description || "";
    $("sheet-desc-wrap").hidden = !product.description;

    var stockWrap = $("sheet-stock-wrap");
    var stockList = $("sheet-stock");
    stockList.textContent = "";
    if (stock && stock.summary && stock.summary.storesStocked) {
      stockWrap.hidden = false;
      $("sheet-stock-line").textContent =
        "Listed at " + stock.summary.storesStocked.toLocaleString() + " stores" +
        (stock.items.length ? " — first few in " + (stock.items[0].city || "Ontario") + ":" : ".");
      stock.items.slice(0, 6).forEach(function (store) {
        var li = el("li");
        li.append(el("span", null, store.name));
        li.append(el("span", null, store.city || store.postalCode || ""));
        stockList.append(li);
      });
    } else {
      stockWrap.hidden = true;
    }

    $("sheet-json").href = API + "/product/" + encodeURIComponent(product.sku);
    $("sheet-store-json").href = API + "/stock/" + encodeURIComponent(product.sku);
    $("sheet-raw").textContent = JSON.stringify(product, null, 2);
  }

  function openSheet(sku, from) {
    state.open = true;
    state.lastFocus = from || null;
    backdrop.hidden = false;
    document.body.classList.add("is-open");
    $("sheet-state").hidden = false;
    $("sheet-state").className = "sheet-state";
    $("sheet-state").textContent = "Loading the bottle…";
    $("sheet-body").hidden = true;
    $("sheet-raw").textContent = "";
    $("sheet-close").focus();

    Promise.all([
      getJSON(API + "/product/" + encodeURIComponent(sku)),
      getJSON(API + "/stock/" + encodeURIComponent(sku) + "?limit=6").catch(function () { return null; }),
    ])
      .then(function (result) { renderSheet(result[0].product, result[1]); })
      .catch(function (error) {
        $("sheet-state").className = "sheet-state is-error";
        $("sheet-state").textContent = error.message;
      });
  }

  $("sheet-close").addEventListener("click", closeSheet);
  backdrop.addEventListener("click", function (event) {
    if (event.target === backdrop) closeSheet();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && state.open) closeSheet();
  });

  // ---------------------------------------------------------------- boot

  $("q").value = "whisky";
  runSearch("whisky", "", 1, false);
})();
</script>
</body>
</html>`;
}
