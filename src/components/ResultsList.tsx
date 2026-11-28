import { useEffect, useState } from "react";
import type { DutyFreeEntry, Rates } from "../lib/compare";
import { formatMoney, formatVolume } from "../lib/compare";
import type { Product } from "../lib/lcbo";

export type SortKey = "match" | "perL" | "price";

/** Rows shown before the "show everything" link — keeps the page short. */
const VISIBLE_ROWS = 10;

const QUICK_PICKS = [
  "Grey Goose",
  "Hennessy VS",
  "Johnnie Walker Black",
  "Casillero del Diablo",
  "Corona Extra",
];

interface Props {
  query: string;
  items: Product[];
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  selectedSku: string | null;
  onSelect: (product: Product) => void;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  entry: DutyFreeEntry;
  rates: Rates;
  onRetry: () => void;
  onQuickPick: (term: string) => void;
  onManual: (price: number, volumeMl: number) => void;
}

export function ResultsList({
  query,
  items,
  status,
  error,
  selectedSku,
  onSelect,
  sort,
  onSort,
  entry,
  rates,
  onRetry,
  onQuickPick,
  onManual,
}: Props) {
  const [manualPrice, setManualPrice] = useState("");
  const [manualVolume, setManualVolume] = useState("750");
  const [showAll, setShowAll] = useState(false);

  const rate = rates[entry.currency] ?? 1;
  const dfPerL = entry.price > 0 && entry.volumeMl > 0
    ? (entry.price * rate) / (entry.volumeMl / 1000)
    : null;

  const sorted = [...items].sort((a, b) => {
    if (sort === "price") return a.price - b.price;
    if (sort === "perL") {
      return a.price / a.volumeMl - b.price / b.volumeMl;
    }
    return 0; // "match" keeps the API relevance order
  });

  const showSkeletons = status === "loading" && items.length === 0;
  const visible = showAll ? sorted : sorted.slice(0, VISIBLE_ROWS);

  // A new search starts collapsed again.
  useEffect(() => setShowAll(false), [items]);
  const trimmed = query.trim();

  return (
    <section className="card results" aria-labelledby="results-heading">
      <div className="results-head">
        <h2 id="results-heading">At the LCBO</h2>
        {items.length > 1 && (
          <label className="sort-wrap">
            <span className="sr-only">Sort results</span>
            <select
              className="select compact"
              value={sort}
              onChange={(e) => onSort(e.target.value as SortKey)}
            >
              <option value="match">Best match</option>
              <option value="perL">Cheapest per litre</option>
              <option value="price">Cheapest price</option>
            </select>
          </label>
        )}
      </div>

      {status === "idle" && (
        <div className="results-empty">
          <div className="chip-row">
            {QUICK_PICKS.map((pick) => (
              <button key={pick} type="button" className="chip" onClick={() => onQuickPick(pick)}>
                {pick}
              </button>
            ))}
          </div>
        </div>
      )}

      {showSkeletons && (
        <div className="result-list" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`skeleton w${[70, 40, 40][i % 3]}`} />
          ))}
        </div>
      )}

      {status === "error" && error && (
        <div className="results-error" role="alert">
          <p>{error}</p>
          <button type="button" className="button ghost" onClick={onRetry}>
            Try again
          </button>
        </div>
      )}

      {status === "ready" && items.length === 0 && (
        <div className="results-empty">
          <p className="hint">
            Nothing matched <strong>{trimmed}</strong>. Try fewer words.
          </p>
        </div>
      )}

      {sorted.length > 0 && (
        <ul className="result-list">
          {visible.map((product) => {
            const perL = product.price / (product.volumeMl / 1000);
            const diff = dfPerL && dfPerL > 0 ? ((perL - dfPerL) / perL) * 100 : null;
            const good = diff !== null && diff > 2;
            const bad = diff !== null && diff < -2;
            return (
              <li key={product.sku}>
                <button
                  type="button"
                  className={`result ${selectedSku === product.sku ? "is-selected" : ""}`}
                  aria-pressed={selectedSku === product.sku}
                  onClick={() => onSelect(product)}
                >
                  {product.thumbnailUrl ? (
                    <img
                      className="thumb"
                      src={product.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.visibility = "hidden";
                      }}
                    />
                  ) : (
                    <span className="thumb thumb-empty" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path d="M10 3h4v3l2 3v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3z" />
                      </svg>
                    </span>
                  )}
                  <span className="result-main">
                    <span className="result-name">{product.name}</span>
                    <span className="result-meta">
                      {product.units > 1
                        ? `${product.units} × ${formatVolume(product.unitVolumeMl)}`
                        : formatVolume(product.volumeMl)}
                      {product.manual ? " · your price" : ""}
                    </span>
                  </span>
                  <span className="result-price">
                    <span className="price">{formatMoney(product.price)}</span>
                    <span className="per-l">{formatMoney(perL)}/L</span>
                    {diff !== null && (
                      <span className={`diff ${good ? "diff-good" : ""} ${bad ? "diff-bad" : ""}`}>
                        {diff > 0 ? "−" : "+"}
                        {Math.abs(diff).toFixed(0)}%
                        <span className="diff-unit"> vs yours</span>
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {sorted.length > visible.length && (
        <button type="button" className="link-button show-all" onClick={() => setShowAll(true)}>
          Show all {sorted.length} bottles
        </button>
      )}

      <details className="manual" open={status === "error"}>
        <summary>Type the LCBO price instead</summary>
        <form
          className="manual-form"
          onSubmit={(e) => {
            e.preventDefault();
            const price = Number(manualPrice);
            const ml = Number(manualVolume);
            if (price > 0 && ml > 0) onManual(price, ml);
          }}
        >
          <div className="input-wrap">
            <span className="prefix">$</span>
            <input
              className="input with-prefix"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="LCBO price"
              aria-label="LCBO price in Canadian dollars"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
            />
          </div>
          <div className="input-wrap">
            <input
              className="input with-suffix"
              type="number"
              inputMode="numeric"
              min="0"
              step="10"
              aria-label="LCBO bottle size in millilitres"
              value={manualVolume}
              onChange={(e) => setManualVolume(e.target.value)}
            />
            <span className="suffix">mL</span>
          </div>
          <button type="submit" className="button">
            Compare
          </button>
        </form>
      </details>
    </section>
  );
}
