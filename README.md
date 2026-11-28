# Duty-Free vs LCBO

Standing in a duty free with a bottle in your hand, there are three screens: search the bottle you
are holding, type the price, currency and size, then see the comparison. Volume is normalised, so a
1 L duty-free bottle is measured against the LCBO's 1.14 L — per litre, per 750 mL and for the whole
bottle — plus every other size the LCBO carries, so you can see whether a bigger bottle is a better
deal.

Live LCBO shelf prices, no account, no database. The only thing the server does is pass search
queries through to lcbo.com (browsers are not allowed to call it directly — see
[Why a tiny proxy](#why-a-tiny-proxy)).

## What it does

- **Three steps, no clutter.** 1) which bottle did you see — type-ahead against the LCBO catalogue
  and pick the match; 2) what did you pay — price, currency and size on one screen; 3) the verdict,
  with every LCBO option listed next to it. The step bar lets you jump back at any point.
- **Search the real LCBO catalogue.** Type-ahead against lcbo.com's own product search (Adobe
  Commerce GraphQL, no API key). Prices come back as the shelf price, tax in.
- **Normalise the volume.** Duty-free bottles rarely match LCBO sizes, so every comparison is done
  per litre. A 1 L bottle at $45 is compared against the LCBO's 1.14 L at $63.99, not against
  whatever happens to be first in the list.
- **Handle foreign currency.** Prices can be entered in CAD, USD, EUR, GBP, CHF, MXN or AUD.
  Exchange rates come from open.er-api.com and are cached for 12 hours; the rate field is editable
  if you paid with a card at a worse rate.
- **Type a price in by hand.** If the bottle is not in the catalogue (or the catalogue is having a
  bad day), enter the LCBO price and size and the maths still works.
- **Everything the LCBO lists about the bottle.** "All LCBO details" opens a sheet with the full
  catalogue record fetched live by SKU: price and any discount, per-litre and per-750 mL, volume,
  country, stock, categories, the description, case pricing, gallery and related bottles.
- **Keep your bottle.** Name, price, currency and size persist in `localStorage`, so reopening the
  app mid-trip restores what you were looking at.

## Running it

```bash
npm install
npm run dev      # http://localhost:5173, with the /api/lcbo passthrough
npm run build    # typecheck + production bundle into dist/
npm start        # serve dist/ on :4173 (PORT to override) with the same passthrough
```

Both servers also answer the JSON API, so `http://localhost:5173/api/` (dev) and
`http://localhost:4173/api/` (production) show the docs — the app's header links to it as **API ↗** (new tab), and the docs page links back.

`npm run dev` alone is enough for local use. For anything deployed, `npm start` (or any host that
can run `server.mjs`) is the supported path. On a host that only runs static files and functions —
Vercel, for instance — the passthrough lives in a serverless function instead; see
[Deploying](#deploying-to-vercel). Without one of those, search falls back to a direct browser call
that lcbo.com's CDN blocks, and you would be typing prices in by hand.

## Deploying to Vercel

Vercel builds the Vite app and turns everything under `api/` into a serverless function, so the
whole thing deploys with no configuration file:

```bash
npm i -g vercel
vercel --prod
```

`vercel-handler.mjs` is the serverless entry point, and each route in `api/` is a two-line
re-export of it (`api/lcbo.js`, `api/v1/search.js`, `api/v1/product/[sku].js`, …). Vercel only
routes single-segment dynamic files, so the file tree spells the routes out while the logic stays
in one place. It reuses the same dependency-free modules as `server.mjs`, so the routes are
identical wherever it runs:

| Route | What it serves |
| --- | --- |
| `POST /api/lcbo` | GraphQL passthrough to lcbo.com, plus CORS (`OPTIONS` → `204`) and a 10-minute body cache |
| `GET /api/` | The browsable catalogue page from `api-page.mjs` |
| `GET /api/v1/...` | The read-only JSON API from `lcbo-api.mjs` |

Pushing to `main` redeploys if the project is connected to this repository. The function needs
the Node.js runtime (the default) and `fetch`, so Node 20 is pinned in `package.json`.

## Why a tiny proxy

`https://www.lcbo.com/graphql` is a public, unauthenticated endpoint that answers this query:

```graphql
query Search($q: String!, $n: Int!) {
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
}
```

Two properties of its CDN make a browser-only app impossible:

1. **The CORS preflight fails.** `OPTIONS` returns `503` (a CloudFront error page) even though the
   response carries `access-control-allow-origin: *`, so browsers refuse the real request.
2. **It only accepts `content-type: application/json`.** Sending `text/plain` to skip the preflight
   gets the storefront's maintenance page back instead of JSON.

So `server.mjs` (and the Vite dev proxy) forwards the query server-side, where neither problem
applies. It also rewrites the `user-agent` — the edge returns `403` for anything containing the
`HeadlessChrome` token, which would otherwise break any automated check.

The passthrough caches identical query bodies for 10 minutes and is deliberately dumb: it is a CORS
shim, not an API of its own. The browsable API below is a separate, read-only layer on top.

## The LCBO API

`lcbo-api.mjs` (no dependencies) turns that endpoint into a small read-only JSON API over the whole
catalogue, including store stock. Both servers mount it — `server.mjs` directly, and Vite through a
plugin — so the same URLs work in `npm run dev` and in production, under any base path.
Open **`/api/`** for a browsable catalogue — search bottles, tap one for the same detail sheet the app
shows, walk the category tree, or look up stores — with the endpoint reference collapsed at the bottom.
**`/api/v1`** returns just the endpoint list as JSON. CORS is `*`, so other tools can call it too.

| Endpoint | What it answers |
| --- | --- |
| `GET /api/v1/search` | `q`, `name`, `category`, `sku`, `upc`, `priceMin`, `priceMax`, `minVolumeMl`, `maxVolumeMl`, `stockType`, `inStock`, `sort`, `page`, `pageSize` (max 100) |
| `GET /api/v1/product/:sku` | The full record: price and discount, per-litre, country, categories, description, gallery, case pricing, related |
| `GET /api/v1/categories` | The category tree — `q`, `parent`, `productsOnly` (with no other criterion it starts at Spirits/Beer/Wine instead of the promo collections), `pageSize` |
| `GET /api/v1/stores` | All 693 stores — `q`, `city`, `postal`, `id`, `limit` |
| `GET /api/v1/stock/:sku` | Which stores carry a bottle — `city`, `q`, `store`, `all`, `limit` |

```bash
curl 'localhost:4173/api/v1/search?q=whisky&priceMax=60&sort=price&pageSize=3'
curl 'localhost:4173/api/v1/stock/417196?city=Toronto&limit=5'
```

Notes on what LCBO's schema can and cannot do, since they shape the parameters:

- Free text is a query argument (`products(search:)`), not a filter. `ProductAttributeFilterInput`
  offers only `name`, `category_uid`/`category_url_path`, `sku`, `upc`, `price` and a few LCBO
  attributes — there is no producer, country or ABV filter, so those are not exposed.
- Sorting goes through `sort: { price: ASC }` (`ProductAttributeSortInput`); facets (`aggregations`)
  return `Internal server error`, so there are no counts per brand or country.
- Volume is prose in `short_description.html`, so `minVolumeMl`/`maxVolumeMl` filter after fetching
  and set `"volumeFiltered": true` in the response.
- City and postal filters are applied here, not upstream: `storelocator` ignores `municipality` and
  `postalCode` filters and always returns all 693 stores.
- **Stock quantities are approximate.** `getProductStoreInventory` returns the same `store_qty` for
  every store that carries a SKU (an LCBO quirk, not a bug here) and `null` for curated
  single-store calls, so each response carries a `note` saying so. Treat it as "they list it", not
  "they counted 122 on the shelf".

## Volume parsing

LCBO packages arrive as prose in `short_description.html` — `750 mL bottle`, `1.14 L bottle`,
`24 x 355 mL can`, `2 x 750 mL bottle`. `parsePackage()` in `src/lib/lcbo.ts` turns that into either
a single volume with a unit count, or a pack size, which is what makes a 24-can case comparable to
a 750 mL bottle.

## Known limits

- **No ABV.** lcbo.com exposes no alcohol content field (their `custom_attributesV2` resolver returns
  `Internal server error`), so the app compares price per volume of liquid, not per unit of alcohol.
  For spirits of the same strength that is the same thing; for a 5% beer against a 40% whisky it is
  not, which is why comparisons stay within one search.
- LCBO prices are Ontario shelf prices and already include tax. Duty-free prices do not include the
  Canadian duty you may owe above your personal exemption (1.14 L of spirits, 1.5 L of wine or 8.5 L
  of beer after 48 hours away).
- Product matching is token overlap plus a volume nudge (`matchScore()` in `src/lib/compare.ts`). It
  handles flavours, gift packs and case sizes, but it is a heuristic — the list is there so you can
  override it with one click.

Not affiliated with the LCBO. Prices are theirs, mistakes are the app's.
