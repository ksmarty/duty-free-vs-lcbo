import type { Product } from "./lcbo";

export type CurrencyCode = "CAD" | "USD" | "EUR" | "GBP" | "CHF" | "MXN" | "AUD";

export interface Currency {
  code: CurrencyCode;
  label: string;
  symbol: string;
}

export const CURRENCIES: Currency[] = [
  { code: "CAD", label: "CAD", symbol: "$" },
  { code: "USD", label: "USD", symbol: "$" },
  { code: "EUR", label: "EUR", symbol: "€" },
  { code: "GBP", label: "GBP", symbol: "£" },
  { code: "CHF", label: "CHF", symbol: "CHF " },
  { code: "MXN", label: "MXN", symbol: "MX$" },
  { code: "AUD", label: "AUD", symbol: "A$" },
];

export const CURRENCY_SYMBOLS = CURRENCIES.reduce(
  (map, currency) => ({ ...map, [currency.code]: currency.symbol }),
  {} as Record<CurrencyCode, string>,
);

export type Rates = Record<CurrencyCode, number>;

/** Rough fallbacks, used until the live table arrives (or when it never does). */
export const DEFAULT_RATES: Rates = {
  CAD: 1,
  USD: 1.4,
  EUR: 1.51,
  GBP: 1.76,
  CHF: 1.56,
  MXN: 0.079,
  AUD: 0.9,
};

export interface DutyFreeEntry {
  name: string;
  price: number;
  currency: CurrencyCode;
  volumeMl: number;
}

export type Verdict = "dutyfree" | "lcbo" | "even";

export interface Comparison {
  /** Duty-free price converted to Canadian dollars. */
  dfCad: number;
  dfPerL: number;
  dfPer750: number;
  lcboPrice: number;
  lcboVolumeMl: number;
  lcboPerL: number;
  lcboPer750: number;
  /** What the duty-free volume would cost at the LCBO. */
  lcboCostForDfVolume: number;
  /** Positive means the LCBO costs more, i.e. money kept. */
  savingsAtDfVolume: number;
  /** Positive when duty-free is cheaper, per litre. */
  savingsPct: number;
  verdict: Verdict;
  dfBar: number;
  lcboBar: number;
}

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const perLitre = (price: number, volumeMl: number) => price / (volumeMl / 1000);

export function compare(
  entry: DutyFreeEntry,
  product: Pick<Product, "price" | "volumeMl"> | null,
  rates: Rates,
): Comparison | null {
  if (!product || !(entry.price > 0) || !(entry.volumeMl > 0) || !(product.volumeMl > 0)) return null;

  const rate = rates[entry.currency] ?? DEFAULT_RATES[entry.currency] ?? 1;
  const dfCad = entry.price * rate;
  const dfPerL = perLitre(dfCad, entry.volumeMl);
  const lcboPerL = perLitre(product.price, product.volumeMl);
  if (!(dfPerL > 0) || !(lcboPerL > 0)) return null;

  const savingsPct = round(((lcboPerL - dfPerL) / lcboPerL) * 100, 1);
  const verdict: Verdict = Math.abs(savingsPct) < 2 ? "even" : savingsPct > 0 ? "dutyfree" : "lcbo";

  const lcboCostForDfVolume = (lcboPerL * entry.volumeMl) / 1000;
  const maxPerL = Math.max(dfPerL, lcboPerL);

  return {
    dfCad: round(dfCad),
    dfPerL: round(dfPerL),
    dfPer750: round((dfPerL * 750) / 1000),
    lcboPrice: product.price,
    lcboVolumeMl: product.volumeMl,
    lcboPerL: round(lcboPerL),
    lcboPer750: round((lcboPerL * 750) / 1000),
    lcboCostForDfVolume: round(lcboCostForDfVolume),
    savingsAtDfVolume: round(lcboCostForDfVolume - dfCad),
    savingsPct,
    verdict,
    dfBar: Math.max(6, Math.round((dfPerL / maxPerL) * 100)),
    lcboBar: Math.max(6, Math.round((lcboPerL / maxPerL) * 100)),
  };
}

/* ------------------------------------------------------------------- matching */

const STOP_WORDS = new Set([
  "the", "and", "with", "for", "of", "a", "an", "ml", "l", "litre", "liter", "bottle",
  "can", "cans", "pack", "lcbo", "product", "products", "by", "de", "du", "la", "le",
]);

const JUNK = /(gift|sampler|tasting|collection|variety|case of|pack of|mini|advent|trio|duo|free|bag)/i;

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

/**
 * Ranks an LCBO product against what the shopper typed. Name overlap dominates;
 * size similarity only nudges, because 1 L duty-free vs 750 mL LCBO is normal.
 */
export function matchScore(product: Product, entry: DutyFreeEntry): number {
  const wanted = tokens(entry.name);
  if (!wanted.length) return 0;
  const have = tokens(product.name);
  const haveSet = new Set(have);

  let hits = 0;
  for (const token of wanted) {
    if (haveSet.has(token)) hits += 1;
    else if (have.some((h) => h.startsWith(token) || token.startsWith(h))) hits += 0.6;
  }

  let score = hits / wanted.length;

  // Extra words in the catalogue name mean a different bottle: "La Poire",
  // "Berry Rouge", "Altius" are flavours and upgrades, not the plain product.
  const related = (h: string) => wanted.some((w) => h === w || h.startsWith(w) || w.startsWith(h));
  const extra = have.filter((h) => !related(h)).length;
  score -= Math.min(0.3, extra * 0.06);

  if (entry.volumeMl > 0) {
    const ratio = product.volumeMl / entry.volumeMl;
    if (Math.abs(ratio - 1) <= 0.02) score += 0.25;
    else if (Math.abs(ratio - 1) <= 0.15) score += 0.15;
    else if (Math.abs(ratio - 1) > 0.6) score -= 0.08;
  }

  if (JUNK.test(product.name)) score -= 0.15;
  return round(score, 3);
}

export function bestMatch(items: Product[], entry: DutyFreeEntry): Product | null {
  if (!items.length) return null;
  let best = items[0];
  let bestScore = matchScore(best, entry);
  for (const item of items.slice(1)) {
    const score = matchScore(item, entry);
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ formatting */

const money = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoney(value: number): string {
  return money.format(Number.isFinite(value) ? value : 0);
}

export function formatVolume(ml: number): string {
  if (!Number.isFinite(ml) || ml <= 0) return "—";
  if (ml >= 1000) {
    const litres = ml / 1000;
    return `${Number.isInteger(litres) ? litres : round(litres, 3)} L`;
  }
  return `${Math.round(ml)} mL`;
}
