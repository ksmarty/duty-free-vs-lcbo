/**
 * LCBO proxy API — dependency-free, shared by the vite dev server and server.mjs.
 *
 * It fronts https://www.lcbo.com/graphql (Adobe Commerce GraphQL, no API key) and adds
 * the things the storefront's own schema makes awkward: one search endpoint that takes
 * name, category, price range and volume together, a per-store stock view, and a store
 * index. Everything is cached in memory, because LCBO caps lookups per IP.
 *
 * Mount with:
 *   const api = createLcboApi();
 *   // node http / vite middleware
 *   const handled = await api(req, res);   // resolves true when it answered
 */

import { docsPage } from "./api-page.mjs";

export const LCBO_ENDPOINT = "https://www.lcbo.com/graphql";

/** CloudFront rejects the literal "HeadlessChrome" token, so the proxy always presents its own agent. */
const UPSTREAM_HEADERS = {
  "content-type": "application/json",
  accept: "application/json",
  store: "en",
  "user-agent": "lcbo-proxy/1.0 (personal price check)",
};

const UPSTREAM_TIMEOUT_MS = 12_000;
const CACHE_LIMIT = 400;

const CACHE_TTLS = {
  search: 5 * 60 * 1000,
  product: 10 * 60 * 1000,
  categories: 60 * 60 * 1000,
  stores: 30 * 60 * 1000,
  stock: 5 * 60 * 1000,
};

// ---------------------------------------------------------------- small utils

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Numeric query param, NaN when absent or blank (Number(null) would be 0). */
function num(params, key) {
  const raw = params.get(key);
  if (raw == null || raw.trim() === "") return Number.NaN;
  const value = Number(raw);
  return Number.isFinite(value) ? value : Number.NaN;
}

export function parsePackage(raw) {
  const text = String(raw ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();

  const label = text.replace(/__EMPTY__VALUE__/gi, "").trim();
  const pack = label.match(/(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i);
  if (pack) {
    const units = Number(pack[1]);
    const unitVolumeMl = toMl(Number(pack[2].replace(",", ".")), pack[3]);
    if (units > 0 && unitVolumeMl > 0) {
      return { units, unitVolumeMl, volumeMl: units * unitVolumeMl, packageLabel: label };
    }
  }

  const single = label.match(/(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i);
  if (single) {
    const unitVolumeMl = toMl(Number(single[1].replace(",", ".")), single[2]);
    if (unitVolumeMl > 0) return { units: 1, unitVolumeMl, volumeMl: unitVolumeMl, packageLabel: label };
  }

  return { units: 1, unitVolumeMl: 0, volumeMl: 0, packageLabel: label };
}

function toMl(value, unit) {
  const ml = /^l$/i.test(unit) ? value * 1000 : value;
  return Math.round(ml * 10) / 10;
}

const money = (n) => (typeof n === "number" ? Math.round(n * 100) / 100 : null);

const thumb = (url) =>
  typeof url === "string" ? url.replace(/\.thumb\.\d+\.\d+\./, ".thumb.512.512.") : null;

function attribute(item) {
  return { sku: item.sku, name: item.name, urlKey: item.url_key ?? null };
}

// ---------------------------------------------------------------- cache

export function createLcboApi() {
  const cache = new Map();
  const pending = new Map();

  function remember(key, ttl, value) {
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(key, { value, at: Date.now(), ttl });
  }

  /**
   * Cache a value for `ttl` ms. Concurrent callers share one upstream request,
   * so a burst of identical searches costs a single lookup.
   */
  async function cached(key, ttl, load) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return { value: hit.value, cached: true };
    if (pending.has(key)) return { value: await pending.get(key), cached: true };

    const promise = load().then(
      (value) => {
        remember(key, ttl, value);
        pending.delete(key);
        return value;
      },
      (error) => {
        pending.delete(key);
        throw error;
      },
    );
    pending.set(key, promise);
    return { value: await promise, cached: false };
  }

  async function gql(query, variables) {
    let response;
    try {
      response = await fetch(LCBO_ENDPOINT, {
        method: "POST",
        headers: UPSTREAM_HEADERS,
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (cause) {
      throw new ApiError(502, "Could not reach www.lcbo.com — check the connection and try again.", cause);
    }

    const text = await response.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ApiError(502, `LCBO answered ${response.status} with something that is not JSON.`);
    }
    if (!response.ok) {
      throw new ApiError(502, `LCBO answered ${response.status}.`, payload);
    }
    if (payload.errors?.length) {
      const message = payload.errors.map((e) => e.message).filter(Boolean).join("; ");
      throw new ApiError(502, `LCBO rejected the query: ${message}`);
    }
    return payload.data;
  }

  // ------------------------------------------------------------ search

  const SEARCH_QUERY = `query Search($q:String,$f:ProductAttributeFilterInput,$size:Int!,$page:Int!,$sort:ProductAttributeSortInput){
    products(search:$q, filter:$f, pageSize:$size, currentPage:$page, sort:$sort){
      total_count
      items{
        sku name url_key stock_status only_x_left_in_stock
        price_range{ minimum_price{ final_price{ value currency } regular_price{ value } discount{ amount_off percent_off } } }
        short_description{ html }
        thumbnail{ url }
      }
    }
  }`;

  const SORT_FIELDS = {
    relevance: undefined,
    price: { price: "ASC" },
    "price-desc": { price: "DESC" },
    name: { name: "ASC" },
    "name-desc": { name: "DESC" },
    newest: { created_at: "DESC" },
    updated: { updated_at: "DESC" },
  };

  function toResult(item) {
    const price = item.price_range?.minimum_price ?? {};
    const regular = price.regular_price?.value ?? null;
    const final = price.final_price?.value ?? null;
    const pack = parsePackage(item.short_description?.html);
    return {
      sku: item.sku,
      name: item.name,
      urlKey: item.url_key ?? null,
      url: item.url_key ? `https://www.lcbo.com/en/${item.url_key}` : null,
      price: money(final),
      regularPrice: money(regular),
      discount: money(price.discount?.amount_off),
      discountPercent: price.discount?.percent_off ?? null,
      currency: price.final_price?.currency ?? "CAD",
      perLitre: final && pack.volumeMl ? money((final / pack.volumeMl) * 1000) : null,
      volumeMl: pack.volumeMl,
      unitVolumeMl: pack.unitVolumeMl,
      units: pack.units,
      packageLabel: pack.packageLabel,
      inStock: item.stock_status === "IN_STOCK",
      stockStatus: item.stock_status ?? null,
      onlyXLeft: item.only_x_left_in_stock ?? null,
      thumbnail: thumb(item.thumbnail?.url),
    };
  }

  /** Resolve `?category=` — a uid, a url path, or a name — to a category uid. */
  async function resolveCategory(value) {
    if (/^[A-Za-z0-9+/=]+$/.test(value) && value.length % 4 === 0) return { uid: value, label: value };

    const isPath = value.includes("/");
    const data = await gql(
      isPath
        ? `query($v:String){ categories(filters:{url_path:{eq:$v}}, pageSize:5){ items{ uid name url_path } } }`
        : `query($v:String){ categories(filters:{name:{match:$v}}, pageSize:20){ items{ uid name url_path level } } }`,
      { v: value },
    );
    const items = data.categories?.items ?? [];
    if (!items.length) throw new ApiError(404, `No LCBO category matched "${value}".`);
    const pick =
      items.find((c) => String(c.url_path ?? "").startsWith("products/")) ??
      items.sort((a, b) => String(b.url_path ?? "").length - String(a.url_path ?? "").length)[0];
    return { uid: pick.uid, label: pick.name, urlPath: pick.url_path ?? null };
  }

  async function search(params) {
    const q = (params.get("q") ?? params.get("search") ?? "").trim();
    const name = (params.get("name") ?? "").trim();
    const sku = (params.get("sku") ?? "").trim();
    const upc = (params.get("upc") ?? "").trim();
    const category = (params.get("category") ?? params.get("categoryPath") ?? "").trim();
    const stockType = (params.get("stockType") ?? "").trim();
    const priceMin = num(params, "priceMin");
    const priceMax = num(params, "priceMax");
    const minVolumeMl = num(params, "minVolumeMl");
    const maxVolumeMl = num(params, "maxVolumeMl");
    const inStockOnly = /^(1|true|yes)$/i.test(params.get("inStock") ?? "");
    const page = clamp(Number(params.get("page")) || 1, 1, 100);
    const pageSize = clamp(Number(params.get("pageSize") ?? params.get("limit")) || 24, 1, 100);
    const sortKey = (params.get("sort") ?? "relevance").toLowerCase();

    if (!Object.hasOwn(SORT_FIELDS, sortKey)) {
      throw new ApiError(400, `sort must be one of: ${Object.keys(SORT_FIELDS).join(", ")}.`);
    }
    if (!q && !name && !sku && !upc && !category && !Number.isFinite(priceMin) && !Number.isFinite(priceMax)) {
      throw new ApiError(400, "Give at least one of q, name, sku, upc, category, priceMin, priceMax.");
    }

    const filter = {};
    if (name) filter.name = { match: name };
    if (sku) filter.sku = { eq: sku };
    if (upc) filter.lcbo_upc_number = { match: upc };
    if (stockType) filter.lcbo_stock_type = { match: stockType };
    if (Number.isFinite(priceMin) || Number.isFinite(priceMax)) {
      filter.price = {
        ...(Number.isFinite(priceMin) ? { from: String(priceMin) } : {}),
        ...(Number.isFinite(priceMax) ? { to: String(priceMax) } : {}),
      };
    }

    let categoryLabel = null;
    if (category) {
      const resolved = await resolveCategory(category);
      filter.category_uid = { eq: resolved.uid };
      categoryLabel = resolved.label;
    }

    const key = `search:${JSON.stringify({ q, filter, page, pageSize, sortKey })}`;
    const { value, cached: isCached } = await cached(key, CACHE_TTLS.search, () =>
      gql(SEARCH_QUERY, {
        q: q || null,
        // LCBO's resolver throws "Internal server error" on an explicit null for
        // filter/sort, so send empty objects instead of leaving them out.
        f: Object.keys(filter).length ? filter : {},
        size: pageSize,
        page,
        sort: SORT_FIELDS[sortKey] ?? {},
      }),
    );

    const total = value.products?.total_count ?? 0;
    let items = (value.products?.items ?? []).map(toResult);
    let volumeFiltered = false;

    if (Number.isFinite(minVolumeMl) || Number.isFinite(maxVolumeMl)) {
      volumeFiltered = true;
      items = items.filter((item) => {
        if (!item.volumeMl) return false;
        if (Number.isFinite(minVolumeMl) && item.volumeMl < minVolumeMl) return false;
        if (Number.isFinite(maxVolumeMl) && item.volumeMl > maxVolumeMl) return false;
        return true;
      });
    }
    if (inStockOnly) items = items.filter((item) => item.inStock);

    return {
      query: { q: q || null, name: name || null, sku: sku || null, upc: upc || null, category: categoryLabel, page, pageSize, sort: sortKey },
      totalMatches: total,
      count: items.length,
      volumeFiltered,
      items,
      cached: isCached,
    };
  }

  // ------------------------------------------------------------ product

  const PRODUCT_QUERY = `query Product($sku:String!){
    products(filter:{sku:{eq:$sku}}, pageSize:1){
      items{
        sku name url_key canonical_url stock_status only_x_left_in_stock country_of_manufacture
        special_price
        price_range{ minimum_price{ final_price{ value currency } regular_price{ value } discount{ amount_off percent_off } } }
        description{ html } short_description{ html }
        categories{ name url_path }
        image{ url } thumbnail{ url } media_gallery{ url }
        related_products{ sku name }
        price_tiers{ quantity final_price{ value } }
        ... on SimpleProduct{ weight }
      }
    }
  }`;

  async function product(sku) {
    const { value, cached: isCached } = await cached(`product:${sku}`, CACHE_TTLS.product, async () => {
      const data = await gql(PRODUCT_QUERY, { sku });
      const item = data.products?.items?.[0];
      if (!item) throw new ApiError(404, `No LCBO product with SKU ${sku}.`);
      const price = item.price_range?.minimum_price ?? {};
      const pack = parsePackage(item.short_description?.html);
      return {
        sku: item.sku,
        name: item.name,
        urlKey: item.url_key ?? null,
        url: absoluteUrl(item.canonical_url ?? item.url_key),
        price: money(price.final_price?.value ?? null),
        regularPrice: money(price.regular_price?.value ?? null),
        discount: money(price.discount?.amount_off),
        discountPercent: price.discount?.percent_off ?? null,
        currency: price.final_price?.currency ?? "CAD",
        perLitre:
          price.final_price?.value && pack.volumeMl
            ? money((price.final_price.value / pack.volumeMl) * 1000)
            : null,
        inStock: item.stock_status === "IN_STOCK",
        stockStatus: item.stock_status ?? null,
        onlyXLeft: item.only_x_left_in_stock ?? null,
        country: item.country_of_manufacture ?? null,
        weightKg: item.weight ?? null,
        volumeMl: pack.volumeMl,
        unitVolumeMl: pack.unitVolumeMl,
        units: pack.units,
        packageLabel: pack.packageLabel,
        categories: productCategories(item.categories),
        description: stripHtml(item.description?.html),
        image: item.image?.url ?? null,
        thumbnail: thumb(item.thumbnail?.url),
        gallery: [...new Set((item.media_gallery ?? []).map((g) => g.url).filter(Boolean))],
        related: (item.related_products ?? []).map(attribute),
        tierPrices: (item.price_tiers ?? []).map((t) => ({ quantity: t.quantity, price: money(t.final_price?.value) })),
      };
    });
    return { ...value, cached: isCached };
  }

  /**
   * The product tree carries the real classification (Spirits > Vodka > Unflavoured);
   * everything outside `products/` is a merchandising collection such as "Top 200".
   */
  function productCategories(categories) {
    const ranked = (categories ?? [])
      .filter((c) => String(c.url_path ?? "").startsWith("products/") || String(c.url_path ?? "") === "")
      .map((c) => c.name)
      .filter((name) => name && name !== "Products");
    return [...new Set(ranked)].slice(0, 8);
  }

  function absoluteUrl(value) {
    if (!value) return null;
    const text = String(value);
    if (/^https?:\/\//i.test(text)) return text;
    return `https://www.lcbo.com/en/${text.replace(/^\/+/, "")}`;
  }

  function stripHtml(html) {
    return html
      ? String(html)
          .replace(/<\/(p|div|li|h\d)>/gi, "\n")
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]*>/g, "")
          .replace(/&nbsp;/gi, " ")
          .replace(/&amp;/gi, "&")
          .replace(/&#39;|&apos;/gi, "'")
          .replace(/&quot;/gi, '"')
          .replace(/\n{3,}/g, "\n\n")
          .trim()
      : null;
  }

  // ------------------------------------------------------------ categories

  async function categories(params) {
    const q = (params.get("q") ?? "").trim();
    const parent = (params.get("parent") ?? "").trim();
    const pageSize = clamp(Number(params.get("pageSize")) || 50, 1, 300);
    const page = clamp(Number(params.get("page")) || 1, 1, 50);
    const productsOnly = /^(1|true|yes)$/i.test(params.get("productsOnly") ?? "");

    // `productsOnly` with no other criterion means "start at the product tree": the storefront's
    // own root category, so the caller gets Spirits/Beer/Wine instead of promo collections.
    let resolvedParent = parent;
    if (!q && !parent && productsOnly) {
      const root = await cached("categories:root", CACHE_TTLS.categories, () =>
        gql(
          `query{ categories(filters:{url_path:{eq:"products"}}, pageSize:1){ items{ uid } } }`,
          {},
        ),
      );
      resolvedParent = root.value.categories?.items?.[0]?.uid ?? "";
    }

    const filter = {};
    if (q) filter.name = { match: q };
    if (resolvedParent) filter.parent_category_uid = { eq: resolvedParent };

    // Storefront collections outnumber the real product tree by a wide margin ("Vodka" is one hit
    // among many promotions), so fetch a wider page and filter before slicing.
    const upstreamSize = productsOnly ? clamp(pageSize * 8, 120, 300) : pageSize;
    const key = `categories:${q}:${resolvedParent}:${pageSize}:${page}:${upstreamSize}`;
    const { value, cached: isCached } = await cached(key, CACHE_TTLS.categories, () =>
      gql(
        `query($f:CategoryFilterInput,$size:Int,$page:Int){
          categories(filters:$f, pageSize:$size, currentPage:$page){
            total_count
            items{ uid name url_path level children_count }
          }
        }`,
        { f: Object.keys(filter).length ? filter : {}, size: upstreamSize, page },
      ),
    );

    let items = (value.categories?.items ?? []).map((c) => ({
      uid: c.uid,
      name: c.name,
      urlPath: c.url_path ?? null,
      level: c.level ?? null,
      childrenCount: c.children_count != null ? Number(c.children_count) : null,
    }));
    if (productsOnly) items = items.filter((c) => String(c.urlPath ?? "").startsWith("products/"));
    if (productsOnly) items = items.slice(0, pageSize);

    return {
      totalMatches: value.categories?.total_count ?? 0,
      count: items.length,
      items,
      cached: isCached,
    };
  }

  // ------------------------------------------------------------ stores

  const STORE_QUERY = `{ storelocator(pageSize:700){
    total_count
    items{
      name stloc_identifier short_description description
      address{ city province street1 street2 zip }
      location{ latitude longitude }
    }
  } }`;

  /** LCBO ships the province as a numeric region id ("221"); every store is in Ontario. */
  function provinceName(code) {
    if (!code) return null;
    return /^\d+$/.test(String(code)) ? "ON" : String(code);
  }

  async function storeIndex() {
    const { value } = await cached("stores:index", CACHE_TTLS.stores, async () => {
      const data = await gql(STORE_QUERY);
      const items = data.storelocator?.items ?? [];
      return items.map((s) => ({
        id: s.stloc_identifier,
        name: s.name,
        city: s.address?.city ?? null,
        province: provinceName(s.address?.province),
        street: [s.address?.street1, s.address?.street2].filter(Boolean).join(", ") || null,
        postalCode: s.address?.zip ?? null,
        latitude: s.location?.latitude ? Number(s.location.latitude) : null,
        longitude: s.location?.longitude ? Number(s.location.longitude) : null,
      }));
    });
    return value;
  }

  async function stores(params) {
    const q = (params.get("q") ?? "").trim().toLowerCase();
    const city = (params.get("city") ?? "").trim().toLowerCase();
    const postal = (params.get("postal") ?? params.get("postalCode") ?? "").replace(/\s+/g, "").toLowerCase();
    const id = (params.get("id") ?? "").trim();
    const limit = clamp(Number(params.get("limit") ?? params.get("pageSize")) || 50, 1, 700);

    const index = await storeIndex();
    let items = index;
    if (id) items = items.filter((s) => s.id === id);
    if (city) items = items.filter((s) => (s.city ?? "").toLowerCase() === city);
    if (postal) items = items.filter((s) => (s.postalCode ?? "").toLowerCase().startsWith(postal));
    if (q) {
      items = items.filter((s) =>
        [s.name, s.city, s.street, s.id].some((v) => String(v ?? "").toLowerCase().includes(q)),
      );
    }
    return {
      totalStores: index.length,
      count: Math.min(items.length, limit),
      items: items.slice(0, limit),
      cached: true,
    };
  }

  // ------------------------------------------------------------ stock

  const STOCK_QUERY = `query($sku:String!){
    getProductStoreInventory(sku:$sku){
      status
      error
      store{ name stloc_identifier store_qty available_sdp }
    }
  }`;

  const ONE_STORE_QUERY = `query($store:String!,$sku:[String]){
    getStoreProductInventory(stlocIdentifier:$store, sku:$sku){
      status
      error
      store{ name stloc_identifier store_qty available_sdp }
    }
  }`;

  async function stock(sku, params) {
    const city = (params.get("city") ?? "").trim().toLowerCase();
    const q = (params.get("q") ?? "").trim().toLowerCase();
    const storeId = (params.get("store") ?? "").trim();
    const limit = clamp(Number(params.get("limit")) || 200, 1, 700);
    const includeZero = /^(1|true|yes)$/i.test(params.get("all") ?? "");

    const index = await storeIndex();
    const byId = new Map(index.map((s) => [s.id, s]));

    if (storeId) {
      const { value, cached: isCached } = await cached(`stock:${sku}:${storeId}`, CACHE_TTLS.stock, () =>
        gql(ONE_STORE_QUERY, { store: storeId, sku: [sku] }),
      );
      const row = value.getStoreProductInventory;
      if (!row?.store) throw new ApiError(404, `LCBO returned no inventory for SKU ${sku} at store ${storeId}.`);
      const meta = byId.get(storeId) ?? {};
      return {
        sku,
        store: {
          ...meta,
          id: row.store.stloc_identifier ?? storeId,
          name: row.store.name ?? meta.name ?? null,
          reportedQuantity: row.store.store_qty ?? null,
          availableForPickup: row.store.available_sdp === 1 || row.store.available_sdp === true,
        },
        cached: isCached,
      };
    }

    const { value, cached: isCached } = await cached(`stock:${sku}`, CACHE_TTLS.stock, () => gql(STOCK_QUERY, { sku }));
    const payload = value.getProductStoreInventory;
    const rows = (payload?.store ?? []).map((s) => {
      const meta = byId.get(String(s.stloc_identifier)) ?? {};
      return {
        id: String(s.stloc_identifier),
        name: meta.name ?? s.name ?? null,
        city: meta.city ?? null,
        province: meta.province ?? null,
        street: meta.street ?? null,
        postalCode: meta.postalCode ?? null,
        reportedQuantity: s.store_qty ?? null,
        availableForPickup: s.available_sdp === 1 || s.available_sdp === true,
      };
    });

    let items = includeZero ? rows : rows.filter((r) => (r.reportedQuantity ?? 0) > 0 || r.availableForPickup);
    if (city) items = items.filter((r) => (r.city ?? "").toLowerCase() === city);
    if (q) {
      items = items.filter((r) =>
        [r.name, r.city, r.street, r.id].some((v) => String(v ?? "").toLowerCase().includes(q)),
      );
    }
    items.sort((a, b) => String(a.city ?? "").localeCompare(String(b.city ?? "")) || String(a.name).localeCompare(String(b.name)));

    return {
      sku,
      status: payload?.status ?? null,
      summary: {
        storesStocked: rows.length,
        storesReported: items.length,
        reportedQuantityTotal: rows.reduce((sum, r) => sum + (r.reportedQuantity ?? 0), 0),
      },
      note:
        "LCBO reports the same quantity figure for every store on a SKU, so treat reportedQuantity as indicative and use ?store=<id> for a single store. Presence in the list means the store carries the bottle.",
      count: Math.min(items.length, limit),
      items: items.slice(0, limit),
      cached: isCached,
    };
  }

  // ------------------------------------------------------------ routing

  async function api(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const at = path.indexOf("/api/");
    if (at === -1) return false;

    const route = path.slice(at + 5); // after "/api/"
    const isApi = route === "" || route === "v1" || route.startsWith("v1/");
    if (!isApi) return false; // leave /api/lcbo (the GraphQL passthrough) alone

    if (req.method === "OPTIONS") {
      send(res, 204, null);
      return true;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { ok: false, error: "Only GET is supported on this endpoint." }, { allow: "GET, OPTIONS" });
      return true;
    }

    const started = Date.now();
    try {
      // Everything below is addressed by path, so a mount under /preview/<id>/ works:
      // `prefix` is whatever sits in front of /api (for example "/preview/abc/").
      const prefix = path.slice(0, at);
      if (route === "" || route === "docs") {
        send(res, 200, docsPage(prefix, endpointList(prefix)), { "content-type": "text/html; charset=utf-8" });
        return true;
      }
      if (route === "v1" || route === "v1/") {
        sendJson(res, 200, { ok: true, prefix: `${prefix}/api/v1`, endpoints: endpointList(prefix) });
        return true;
      }
      if (route.startsWith("v1/search")) {
        sendJson(res, 200, { ok: true, endpoint: "search", ...(await search(url.searchParams)), tookMs: Date.now() - started });
        return true;
      }
      if (route.startsWith("v1/categories")) {
        sendJson(res, 200, { ok: true, endpoint: "categories", ...(await categories(url.searchParams)), tookMs: Date.now() - started });
        return true;
      }
      if (route.startsWith("v1/stores")) {
        sendJson(res, 200, { ok: true, endpoint: "stores", ...(await stores(url.searchParams)), tookMs: Date.now() - started });
        return true;
      }
      const productMatch = route.match(/^v1\/products?\/([^/]+)$/);
      if (productMatch) {
        sendJson(res, 200, { ok: true, endpoint: "product", product: await product(decodeURIComponent(productMatch[1])), tookMs: Date.now() - started });
        return true;
      }
      const stockMatch = route.match(/^v1\/stock\/([^/]+)$/);
      if (stockMatch) {
        sendJson(res, 200, { ok: true, endpoint: "stock", ...(await stock(decodeURIComponent(stockMatch[1]), url.searchParams)), tookMs: Date.now() - started });
        return true;
      }
      sendJson(res, 404, { ok: false, error: `Unknown endpoint /api/${route}. See /api/ for the list.` });
      return true;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500;
      sendJson(res, status, {
        ok: false,
        error: error instanceof Error ? error.message : "Unexpected error.",
        tookMs: Date.now() - started,
      });
      return true;
    }
  }

  api.endpointList = endpointList;
  return api;
}

class ApiError extends Error {
  constructor(status, message, cause) {
    super(message);
    this.status = status;
    this.cause = cause;
  }
}

function endpointList(prefix = "") {
  const base = `${prefix}/api/v1`;
  return [
    {
      path: "/api/v1/search",
      description: "Search the LCBO catalogue by text, name, category, SKU, UPC, price range or volume.",
      params: {
        q: "free text, e.g. grey goose",
        name: "name match, e.g. vodka",
        category: "category name, url path (products/spirits/vodka) or uid",
        sku: "exact SKU",
        upc: "UPC number",
        priceMin: "CAD, inclusive",
        priceMax: "CAD, inclusive",
        minVolumeMl: "drops items smaller than this (parsed from the package text)",
        maxVolumeMl: "drops items larger than this",
        stockType: "LCBO stock type, e.g. Vintages",
        inStock: "1 to keep only in-stock bottles",
        sort: "relevance | price | price-desc | name | name-desc | newest | updated",
        page: "1-based page, default 1",
        pageSize: "default 24, max 100",
      },
      example: `${base}/search?q=whisky&priceMax=60&sort=price`,
    },
    {
      path: "/api/v1/product/:sku",
      description: "One bottle, with categories, description, gallery, tier prices and related products.",
      example: `${base}/product/417196`,
    },
    {
      path: "/api/v1/categories",
      description: "Browse the category tree.",
      params: { q: "name match", parent: "parent category uid", productsOnly: "1 to keep only products/ paths (with no q or parent, starts at the product tree)", pageSize: "max 300" },
      example: `${base}/categories?q=vodka&productsOnly=1`,
    },
    {
      path: "/api/v1/stores",
      description: "The 693 LCBO stores, with address and coordinates.",
      params: { q: "name, city, street or id", city: "exact city", postal: "postal code prefix", id: "store id", limit: "default 50, max 700" },
      example: `${base}/stores?city=Toronto&limit=5`,
    },
    {
      path: "/api/v1/stock/:sku",
      description: "Which stores carry a bottle, and the quantity LCBO reports there.",
      params: { city: "exact city", q: "name / street filter", store: "single store id", all: "1 to include stores reportedly at zero", limit: "default 200" },
      example: `${base}/stock/417196?city=Toronto`,
    },
  ];
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(body ?? "");
}

function sendJson(res, status, body, headers = {}) {
  send(
    res,
    status,
    JSON.stringify(body, null, 2),
    { "content-type": "application/json; charset=utf-8", ...headers },
  );
}
