import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PriceStep } from "./components/PriceStep";
import { ResultsList, type SortKey } from "./components/ResultsList";
import { VerdictCard } from "./components/VerdictCard";
import { ProductModal } from "./components/ProductModal";
import {
  DEFAULT_RATES,
  bestMatch,
  compare,
  formatVolume,
  type CurrencyCode,
  type DutyFreeEntry,
  type Rates,
} from "./lib/compare";
import { LcboError, manualProduct, peekCache, searchLcbo, type Product } from "./lib/lcbo";

const ENTRY_KEY = "df:entry:v2";
const RATES_KEY = "df:rates:v2";
const RATES_AT_KEY = "df:ratesAt:v2";
/** Live FX is worth re-checking twice a day; the stored table is a cache, not truth. */
const RATES_MAX_AGE_MS = 12 * 60 * 60 * 1000;

const STEP_LABELS = ["Bottle", "Price", "Compare"] as const;
type Step = 0 | 1 | 2;

const EMPTY_ENTRY: DutyFreeEntry = {
  name: "",
  price: 0,
  currency: "CAD",
  volumeMl: 1000,
};

type RateStatus = "idle" | "loading" | "live" | "offline";
type SearchStatus = "idle" | "loading" | "ready" | "error";

interface SearchState {
  status: SearchStatus;
  items: Product[];
  error: string | null;
}

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as object) } as T;
  } catch {
    return fallback;
  }
}

function useLcboSearch(term: string, nonce: number): SearchState {
  const [state, setState] = useState<SearchState>({ status: "idle", items: [], error: null });

  useEffect(() => {
    const cleaned = term.trim();
    if (cleaned.length < 2) {
      setState({ status: "idle", items: [], error: null });
      return;
    }

    const cached = peekCache(cleaned);
    if (cached?.fresh) {
      setState({ status: "ready", items: cached.items, error: null });
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState((prev) => ({ ...prev, status: "loading", error: null }));
      searchLcbo(cleaned, controller.signal)
        .then((result) => setState({ status: "ready", items: result.items, error: null }))
        .catch((error: unknown) => {
          if ((error as Error)?.name === "AbortError") return;
          setState({
            status: "error",
            items: [],
            error:
              error instanceof LcboError
                ? error.message
                : "Could not reach the LCBO catalogue. Type the price in below and you can still compare.",
          });
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term, nonce]);

  return state;
}

export default function App() {
  const [step, setStep] = useState<Step>(0);
  const [entry, setEntry] = useState<DutyFreeEntry>(() => readStored(ENTRY_KEY, EMPTY_ENTRY));
  const [rates, setRates] = useState<Rates>(() => readStored(RATES_KEY, DEFAULT_RATES));
  const [rateStatus, setRateStatus] = useState<RateStatus>("idle");
  const [sort, setSort] = useState<SortKey>("match");
  const [overrideSku, setOverrideSku] = useState<string | null>(null);
  const [manual, setManual] = useState<Product | null>(null);
  const [nonce, setNonce] = useState(0);
  const [detailOpen, setDetailOpen] = useState(false);
  const nameRef = useRef(entry.name);

  const search = useLcboSearch(entry.name, nonce);

  useEffect(() => {
    try {
      localStorage.setItem(ENTRY_KEY, JSON.stringify(entry));
    } catch {
      /* private mode */
    }
  }, [entry]);

  useEffect(() => {
    try {
      localStorage.setItem(RATES_KEY, JSON.stringify(rates));
    } catch {
      /* private mode */
    }
  }, [rates]);

  const refreshRates = useCallback(async () => {
    setRateStatus("loading");
    try {
      const response = await fetch("https://open.er-api.com/v6/latest/CAD");
      if (!response.ok) throw new Error("fx failed");
      const payload = (await response.json()) as { rates?: Record<string, number> };
      const perCad = payload.rates;
      if (!perCad) throw new Error("fx empty");
      setRates((prev) => {
        const next: Rates = { ...prev, CAD: 1 };
        (Object.keys(prev) as CurrencyCode[]).forEach((code) => {
          if (code === "CAD") return;
          const rate = perCad[code];
          if (typeof rate === "number" && rate > 0) {
            next[code] = Math.round((1 / rate) * 10000) / 10000;
          }
        });
        return next;
      });
      try {
        localStorage.setItem(RATES_AT_KEY, String(Date.now()));
      } catch {
        /* private mode */
      }
      setRateStatus("live");
    } catch {
      setRateStatus("offline");
    }
  }, []);

  useEffect(() => {
    let fetchedAt = 0;
    try {
      fetchedAt = Number(localStorage.getItem(RATES_AT_KEY)) || 0;
    } catch {
      fetchedAt = 0;
    }
    if (Date.now() - fetchedAt > RATES_MAX_AGE_MS) void refreshRates();
  }, [refreshRates]);

  // A new bottle name means the old pick no longer applies.
  useEffect(() => {
    if (nameRef.current !== entry.name) {
      nameRef.current = entry.name;
      setOverrideSku(null);
      setManual(null);
    }
  }, [entry.name]);

  const selected: Product | null = useMemo(() => {
    if (manual) return manual;
    if (overrideSku) {
      const found = search.items.find((item) => item.sku === overrideSku);
      if (found) return found;
    }
    return bestMatch(search.items, entry);
  }, [manual, overrideSku, search.items, entry]);

  const comparison = useMemo(() => compare(entry, selected, rates), [entry, selected, rates]);

  const patch = useCallback((next: Partial<DutyFreeEntry>) => {
    setEntry((prev) => ({ ...prev, ...next }));
  }, []);

  const onRateChange = useCallback((currency: CurrencyCode, value: number) => {
    setRates((prev) => ({ ...prev, [currency]: value }));
    setRateStatus("idle");
  }, []);

  const canCompare = entry.price > 0 && entry.volumeMl > 0 && comparison !== null;

  const pick = useCallback((product: Product) => {
    setManual(null);
    setOverrideSku(product.sku);
  }, []);

  const goTo = (next: Step) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const pickedLabel = selected
    ? selected.manual
      ? "Your own LCBO price"
      : `${selected.name} · ${formatVolume(selected.volumeMl)} at the LCBO`
    : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M13 4h6v4l3 4v15a1 1 0 0 1-1 1H11a1 1 0 0 1-1-1V12l3-4z" />
            <path className="mark-line" d="M10 17h12" />
          </svg>
          <span className="wordmark">Duty-Free vs LCBO</span>
        </div>
        <a
          className="api-link"
          href={`${import.meta.env.BASE_URL}api/`}
          target="_blank"
          rel="noreferrer noopener"
        >
          API <span aria-hidden="true">↗</span>
        </a>
      </header>

      <h1 className="sr-only">Duty-free vs LCBO price check</h1>

      <ol className="steps">
        {STEP_LABELS.map((label, index) => {
          const state = index === step ? "is-current" : index < step ? "is-done" : "";
          const content = (
            <>
              <span className="step-num" aria-hidden="true">
                {index + 1}
              </span>
              {label}
            </>
          );
          return (
            <li key={label} className={`step ${state}`}>
              {index < step ? (
                <button type="button" className="step-button" onClick={() => goTo(index as Step)}>
                  {content}
                </button>
              ) : (
                <span className="step-static" aria-current={index === step ? "step" : undefined}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      <main className="wizard">
        {step === 0 && (
          <div className="wizard-col">
            <section className="card form-card" aria-labelledby="find-heading">
              <h2 id="find-heading">Which bottle did you see?</h2>
              <div className="search-wrap">
                <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="11" cy="11" r="6.5" />
                  <path d="M16 16l4.5 4.5" />
                </svg>
                <input
                  id="df-name"
                  className="input search-input"
                  type="search"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Grey Goose, Hennessy VS, Malbec…"
                  value={entry.name}
                  autoFocus
                  onChange={(e) => patch({ name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && selected) goTo(1);
                  }}
                />
              </div>
            </section>

            <ResultsList
              query={entry.name}
              items={search.items}
              status={search.status}
              error={search.error}
              selectedSku={selected?.sku ?? null}
              onSelect={(product) => {
                pick(product);
                goTo(1);
              }}
              sort={sort}
              onSort={setSort}
              entry={entry}
              rates={rates}
              onRetry={() => setNonce((n) => n + 1)}
              onQuickPick={(term) => patch({ name: term })}
              onManual={(price, volumeMl) => {
                setManual(manualProduct(price, volumeMl, entry.name.trim() || "LCBO"));
                setOverrideSku(null);
                goTo(1);
              }}
            />

            <div className="wizard-actions">
              <button
                type="button"
                className="button"
                disabled={!selected}
                onClick={() => goTo(1)}
              >
                Next: price
              </button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="wizard-col">
            <PriceStep
              entry={entry}
              onChange={patch}
              rates={rates}
              rateStatus={rateStatus}
              onRateChange={onRateChange}
              onRefreshRates={refreshRates}
              pickedLabel={pickedLabel}
            />

            <div className="wizard-actions">
              <button type="button" className="button ghost" onClick={() => goTo(0)}>
                Back
              </button>
              <button
                type="button"
                className="button"
                disabled={!canCompare}
                onClick={() => goTo(2)}
              >
                Compare
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <>
            <div className="wizard-actions">
              <button type="button" className="button ghost" onClick={() => goTo(0)}>
                Change bottle
              </button>
              <button type="button" className="button ghost" onClick={() => goTo(1)}>
                Edit price
              </button>
            </div>

            <div className="wizard-col">
              <VerdictCard
                entry={entry}
                product={selected}
                comparison={comparison}
                loading={false}
                onShowDetail={selected && !selected.manual ? () => setDetailOpen(true) : undefined}
              />
            </div>
          </>
        )}
      </main>

      {detailOpen && selected && !selected.manual ? (
        <ProductModal
          sku={selected.sku}
          name={selected.name}
          onClose={() => setDetailOpen(false)}
        />
      ) : null}

      <footer className="footer">
        <p className="source-note">
          Prices from{" "}
          <a href="https://lcbo.dev/" target="_blank" rel="noreferrer noopener">
            lcbo.dev
          </a>{" "}
          · not affiliated with the LCBO
        </p>
      </footer>
    </div>
  );
}
