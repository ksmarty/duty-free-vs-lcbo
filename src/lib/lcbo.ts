/**
 * LCBO catalogue client.
 *
 * Data comes from lcbo.com's own public Adobe Commerce GraphQL endpoint
 * (https://www.lcbo.com/graphql). It is fast and needs no key, but the edge
 * rejects cross-origin preflights, so the browser asks the local proxy
 * (/api/lcbo, configured in vite.config.ts and server.mjs) first and only
 * falls back to a direct call if the proxy is not there.
 */

export interface Product {
  sku: string;
  name: string;
  /** Total price for the package, in CAD. */
  price: number;
  /** Total liquid in the package, in mL (includes every bottle in a pack). */
  volumeMl: number;
  /** Volume of a single bottle/can in the package. */
  unitVolumeMl: number;
  /** Number of bottles/cans in the package. */
  units: number;
  /** e.g. "750 mL bottle", "24 x 355 mL can". */
  packageLabel: string;
  thumbnailUrl: string | null;
  urlKey: string | null;
  /** True when the number came from the user rather than the catalogue. */
  manual?: boolean;
}

export class LcboError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LcboError";
  }
}

const PROXY_ENDPOINT = `${import.meta.env.BASE_URL}api/lcbo`;
const DIRECT_ENDPOINT = "https://www.lcbo.com/graphql";

const CACHE_KEY = "df-lcbo:search:v2";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_TERMS = 60;

const QUERY = `query Search($q: String!, $n: Int!) {
  products(search: $q, pageSize: $n) {
    items {
      sku
      name
      url_key
      price_range { minimum_price { final_price { value } } }
      short_description { html }
      thumbnail { url }
    }
  }
}`;

interface GqlItem {
  sku?: string;
  name?: string;
  url_key?: string;
  price_range?: { minimum_price?: { final_price?: { value?: number } } };
  short_description?: { html?: string } | null;
  thumbnail?: { url?: string } | null;
}

interface GqlResponse {
  data?: { products?: { items?: GqlItem[] } };
  errors?: { message?: string }[];
}

/* ------------------------------------------------------------------ parsing */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
};

function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#?\w+);/g, (m, code: string) => ENTITIES[code] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

function toMl(value: number, unit: string): number {
  return unit.toLowerCase() === "l" ? Math.round(value * 1000) : Math.round(value);
}

/**
 * Pulls the package size out of the free-text short description.
 * Handles "750 mL bottle", "1.14 L bottle", "24 x 355 mL can",
 * "2 x 750 mL bottle" and the empty-search placeholder values.
 */
export function parsePackage(
  raw: string | null | undefined,
): { units: number; unitVolumeMl: number; volumeMl: number; label: string } | null {
  if (!raw) return null;
  const text = plainText(raw).replace(/__EMPTY__VALUE__/gi, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;

  const multi = text.match(/(\d+)\s*[x×]\s*([\d.]+)\s*(ml|l)\b/i);
  if (multi) {
    const units = Math.max(1, Number(multi[1]));
    const unitVolumeMl = toMl(Number(multi[2]), multi[3]);
    if (!unitVolumeMl) return null;
    return { units, unitVolumeMl, volumeMl: units * unitVolumeMl, label: text };
  }

  const single = text.match(/([\d.]+)\s*(ml|l)\b/i);
  if (single) {
    const unitVolumeMl = toMl(Number(single[1]), single[2]);
    if (!unitVolumeMl) return null;
    return { units: 1, unitVolumeMl, volumeMl: unitVolumeMl, label: text };
  }

  return null;
}

function toProduct(item: GqlItem): Product | null {
  const price = item.price_range?.minimum_price?.final_price?.value;
  const name = (item.name ?? "").trim();
  if (!item.sku || !name || typeof price !== "number" || price <= 0) return null;

  const pack = parsePackage(item.short_description?.html);
  if (!pack) return null;

  const thumb = item.thumbnail?.url;
  return {
    sku: String(item.sku),
    name,
    price: Math.round(price * 100) / 100,
    volumeMl: pack.volumeMl,
    unitVolumeMl: pack.unitVolumeMl,
    units: pack.units,
    packageLabel: pack.label,
    thumbnailUrl: thumb ? thumb.replace(/\.thumb\.\d+\.\d+\./, ".thumb.512.512.") : null,
    urlKey: item.url_key ?? null,
  };
}

/* --------------------------------------------------------------- full record */

/**
 * Everything the catalogue will tell us about one bottle, for the detail sheet.
 * `manufacturer` and `custom_attributesV2` are deliberately absent: the endpoint
 * answers "Internal server error" for both.
 */
export interface ProductDetail {
  sku: string;
  name: string;
  price: number;
  regularPrice: number | null;
  discountAmount: number | null;
  discountPercent: number | null;
  currency: string;
  stockStatus: string | null;
  country: string | null;
  weightKg: number | null;
  packageLabel: string | null;
  volumeMl: number | null;
  description: string | null;
  categories: string[];
  imageUrl: string | null;
  gallery: string[];
  related: { sku: string; name: string }[];
  tierPrices: { quantity: number; price: number }[];
  urlKey: string | null;
  updatedFrom: "proxy" | "direct";
}

const DETAIL_QUERY = `query Detail($sku: String!) {
  products(filter: { sku: { eq: $sku } }, pageSize: 1) {
    items {
      sku
      name
      url_key
      stock_status
      country_of_manufacture
      special_price
      price_range {
        minimum_price {
          final_price { value currency }
          regular_price { value }
          discount { amount_off percent_off }
        }
      }
      short_description { html }
      description { html }
      categories { name url_path }
      image { url }
      thumbnail { url }
      media_gallery { url }
      related_products { sku name }
      url_rewrites { url }
      price_tiers { quantity final_price { value } }
      ... on SimpleProduct { weight }
    }
  }
}`;

interface GqlDetail {
  sku?: string;
  name?: string;
  url_key?: string;
  stock_status?: string | null;
  country_of_manufacture?: string | null;
  special_price?: number | null;
  weight?: number | null;
  price_range?: {
    minimum_price?: {
      final_price?: { value?: number; currency?: string };
      regular_price?: { value?: number };
      discount?: { amount_off?: number | null; percent_off?: number | null } | null;
    };
  };
  short_description?: { html?: string } | null;
  description?: { html?: string } | null;
  categories?: { name?: string }[] | null;
  image?: { url?: string } | null;
  thumbnail?: { url?: string } | null;
  media_gallery?: { url?: string }[] | null;
  related_products?: { sku?: string; name?: string }[] | null;
  url_rewrites?: { url?: string }[] | null;
  price_tiers?: { quantity?: number; final_price?: { value?: number } }[] | null;
}

const detailMemory = new Map<string, ProductDetail>();

function toDetail(item: GqlDetail, source: "proxy" | "direct"): ProductDetail | null {
  const price = item.price_range?.minimum_price?.final_price?.value;
  const name = (item.name ?? "").trim();
  if (!item.sku || !name || typeof price !== "number" || price <= 0) return null;

  const minim = item.price_range?.minimum_price;
  const packageRaw = item.short_description?.html;
  const pack = parsePackage(packageRaw);
  const gallery = (item.media_gallery ?? [])
    .map((m) => m?.url)
    .filter((u): u is string => typeof u === "string");

  return {
    sku: String(item.sku),
    name,
    price: Math.round(price * 100) / 100,
    regularPrice: minim?.regular_price?.value ?? null,
    discountAmount: minim?.discount?.amount_off ?? null,
    discountPercent: minim?.discount?.percent_off ?? null,
    currency: minim?.final_price?.currency ?? "CAD",
    stockStatus: item.stock_status ?? null,
    country: item.country_of_manufacture ?? null,
    weightKg: typeof item.weight === "number" ? item.weight : null,
    packageLabel: packageRaw ? plainText(packageRaw).replace(/__EMPTY__VALUE__/gi, "").trim() || null : null,
    volumeMl: pack?.volumeMl ?? null,
    description: item.description?.html ? plainText(item.description.html) || null : null,
    categories: [...new Set((item.categories ?? [])
      .map((c) => c?.name)
      .filter((n): n is string => typeof n === "string" && n !== "Products"))].slice(0, 8),
    imageUrl: item.image?.url ?? item.thumbnail?.url ?? null,
    gallery: gallery.length > 1 ? gallery.filter((u, i) => gallery.indexOf(u) === i) : [],
    related: (item.related_products ?? [])
      .map((r) => ({ sku: String(r?.sku ?? ""), name: r?.name ?? "" }))
      .filter((r) => r.sku && r.name),
    tierPrices: (item.price_tiers ?? [])
      .map((t) => ({ quantity: Number(t?.quantity ?? 0), price: Number(t?.final_price?.value ?? 0) }))
      .filter((t) => t.quantity > 0 && t.price > 0),
    urlKey: item.url_key ?? item.url_rewrites?.[0]?.url ?? null,
    updatedFrom: source,
  };
}

/** Loads the whole catalogue record for one SKU (cached for the session). */
export async function fetchProductDetail(sku: string, signal?: AbortSignal): Promise<ProductDetail> {
  const clean = sku.trim();
  const cached = detailMemory.get(clean);
  if (cached) return cached;

  const body = JSON.stringify({ query: DETAIL_QUERY, variables: { sku: clean } });
  const endpoints: { url: string; source: "proxy" | "direct" }[] = preferProxy
    ? [
        { url: PROXY_ENDPOINT, source: "proxy" },
        { url: DIRECT_ENDPOINT, source: "direct" },
      ]
    : [
        { url: DIRECT_ENDPOINT, source: "direct" },
        { url: PROXY_ENDPOINT, source: "proxy" },
      ];

  let lastError: unknown = null;

  for (const endpoint of endpoints) {
    let response: Response;
    try {
      response = await post(endpoint.url, body, signal);
    } catch (error) {
      if ((error as Error)?.name === "AbortError") throw error;
      lastError = error;
      continue;
    }

    if (!response.ok) {
      if (endpoint.source === "proxy" && [404, 405, 501, 502, 503].includes(response.status)) {
        preferProxy = false;
      }
      lastError = new LcboError(messageForStatus(response.status));
      continue;
    }

    let payload: GqlResponse;
    try {
      payload = (await response.json()) as GqlResponse;
    } catch {
      lastError = new LcboError("LCBO sent a non-JSON answer — their storefront may be in maintenance mode.");
      continue;
    }

    if (payload.errors?.length) {
      lastError = new LcboError(payload.errors[0]?.message ?? "LCBO rejected the lookup.");
      continue;
    }

    const item = (payload.data as { products?: { items?: GqlDetail[] } } | undefined)?.products?.items?.[0];
    const detail = item ? toDetail(item, endpoint.source) : null;
    if (!detail) {
      lastError = new LcboError("The LCBO catalogue has no record for that bottle.");
      continue;
    }

    if (endpoint.source === "proxy") preferProxy = true;
    detailMemory.set(clean, detail);
    return detail;
  }

  if (lastError instanceof LcboError) throw lastError;
  throw new LcboError("Could not reach the LCBO catalogue. Check your connection and try again.");
}

/* -------------------------------------------------------------------- cache */

interface CacheEntry {
  at: number;
  items: Product[];
}

type Cache = Record<string, CacheEntry>;

function readCache(): Cache {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Cache) : {};
  } catch {
    return {};
  }
}

function writeCache(cache: Cache) {
  try {
    const entries = Object.entries(cache)
      .filter(([, entry]) => Date.now() - entry.at < CACHE_TTL_MS * 2)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, CACHE_MAX_TERMS);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage full or blocked — the memory cache still helps */
  }
}

const key = (term: string) => term.trim().toLowerCase();
const memory = new Map<string, CacheEntry>();

/** Cached results for a term, without touching the network. */
export function peekCache(term: string): { items: Product[]; fresh: boolean } | null {
  const k = key(term);
  if (!k) return null;
  const entry = memory.get(k) ?? readCache()[k];
  if (!entry || !Array.isArray(entry.items)) return null;
  const fresh = Date.now() - entry.at < CACHE_TTL_MS;
  if (fresh) return { items: entry.items, fresh };
  return { items: entry.items, fresh: false };
}

function storeInCache(term: string, items: Product[]) {
  const k = key(term);
  if (!k) return;
  const entry = { at: Date.now(), items };
  memory.set(k, entry);
  const cache = readCache();
  cache[k] = entry;
  writeCache(cache);
}

/* ------------------------------------------------------------------ network */

let preferProxy = true;

async function post(url: string, body: string, signal?: AbortSignal): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", store: "en" },
    body,
    signal,
  });
}

function messageForStatus(status: number): string {
  if (status === 403) return "LCBO turned the request away (403). Try again in a moment, or type the price in by hand.";
  if (status === 429) return "LCBO is rate-limiting us (60 lookups a minute). Try again in a moment.";
  if (status >= 500) return "LCBO's catalogue is having a bad moment. Try again, or type the price in by hand.";
  return `LCBO catalogue returned ${status}. Try again, or type the price in by hand.`;
}

export interface SearchResult {
  items: Product[];
  /** Where the data came from, for the small print. */
  source: "proxy" | "direct";
}

export async function searchLcbo(term: string, signal?: AbortSignal): Promise<SearchResult> {
  const cleaned = term.trim();
  if (cleaned.length < 2) return { items: [], source: "proxy" };

  const cached = peekCache(cleaned);
  if (cached?.fresh) return { items: cached.items, source: "proxy" };

  const body = JSON.stringify({ query: QUERY, variables: { q: cleaned, n: 40 } });
  const endpoints: { url: string; source: "proxy" | "direct" }[] = preferProxy
    ? [
        { url: PROXY_ENDPOINT, source: "proxy" },
        { url: DIRECT_ENDPOINT, source: "direct" },
      ]
    : [
        { url: DIRECT_ENDPOINT, source: "direct" },
        { url: PROXY_ENDPOINT, source: "proxy" },
      ];

  let lastError: unknown = null;

  for (const endpoint of endpoints) {
    let response: Response;
    try {
      response = await post(endpoint.url, body, signal);
    } catch (error) {
      if ((error as Error)?.name === "AbortError") throw error;
      lastError = error;
      continue; // network/CORS problem with this route — try the other one
    }

    if (!response.ok) {
      if (endpoint.source === "proxy" && [404, 405, 501, 502, 503].includes(response.status)) {
        preferProxy = false; // static host, no proxy — go straight to lcbo.com next time
      }
      lastError = new LcboError(messageForStatus(response.status));
      continue;
    }

    let payload: GqlResponse;
    try {
      payload = (await response.json()) as GqlResponse;
    } catch {
      // A maintenance page instead of JSON: not a search problem, try the other route.
      lastError = new LcboError("LCBO sent a non-JSON answer — their storefront may be in maintenance mode.");
      continue;
    }

    if (payload.errors?.length) {
      lastError = new LcboError(payload.errors[0]?.message ?? "LCBO rejected the lookup.");
      continue;
    }

    // Keep LCBO's own relevance order — the list offers its own sort control.
    const items = (payload.data?.products?.items ?? [])
      .map(toProduct)
      .filter((p): p is Product => p !== null);

    if (endpoint.source === "proxy") preferProxy = true;
    storeInCache(cleaned, items);
    return { items, source: endpoint.source };
  }

  if (cached) return { items: cached.items, source: "proxy" };
  if (lastError instanceof LcboError) throw lastError;
  throw new LcboError("Could not reach the LCBO catalogue. Check your connection, or type the price in by hand.");
}

/** Builds a Product from a price and size the shopper read off the shelf tag. */
export function manualProduct(price: number, volumeMl: number, name = "LCBO"): Product {
  return {
    sku: "manual",
    name,
    price: Math.round(price * 100) / 100,
    volumeMl,
    unitVolumeMl: volumeMl,
    units: 1,
    packageLabel: `${volumeMl} mL`,
    thumbnailUrl: null,
    urlKey: null,
    manual: true,
  };
}
