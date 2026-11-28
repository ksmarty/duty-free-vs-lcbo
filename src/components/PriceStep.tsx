import type { CurrencyCode, DutyFreeEntry, Rates } from "../lib/compare";
import { CURRENCIES, CURRENCY_SYMBOLS, formatMoney } from "../lib/compare";

const VOLUME_CHIPS: { ml: number; label: string }[] = [
  { ml: 375, label: "375 mL" },
  { ml: 500, label: "500 mL" },
  { ml: 750, label: "750 mL" },
  { ml: 1000, label: "1 L" },
  { ml: 1140, label: "1.14 L" },
  { ml: 1500, label: "1.5 L" },
  { ml: 1750, label: "1.75 L" },
];

interface Props {
  entry: DutyFreeEntry;
  onChange: (patch: Partial<DutyFreeEntry>) => void;
  rates: Rates;
  rateStatus: "idle" | "loading" | "live" | "offline";
  onRateChange: (currency: CurrencyCode, value: number) => void;
  onRefreshRates: () => void;
  pickedLabel?: string | null;
}

export function PriceStep({
  entry,
  onChange,
  rates,
  rateStatus,
  onRateChange,
  onRefreshRates,
  pickedLabel,
}: Props) {
  const rate = rates[entry.currency] ?? 1;
  const cad = entry.price * rate;

  return (
    <section className="card form-card" aria-labelledby="price-heading">
      <h2 id="price-heading">What did you pay?</h2>
      {pickedLabel ? <p className="picked">{pickedLabel}</p> : null}

      <div className="grid-2">
        <div className="field">
          <label className="label" htmlFor="df-price">
            Price
          </label>
          <div className="input-wrap">
            <span className="prefix">{CURRENCY_SYMBOLS[entry.currency]}</span>
            <input
              id="df-price"
              className="input with-prefix"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={entry.price === 0 ? "" : entry.price}
              onChange={(e) => onChange({ price: Number(e.target.value) || 0 })}
            />
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="df-currency">
            Currency
          </label>
          <select
            id="df-currency"
            className="input select"
            value={entry.currency}
            onChange={(e) => onChange({ currency: e.target.value as CurrencyCode })}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
        </div>
      </div>

      {entry.currency !== "CAD" && (
        <div className="rate-line">
          <span>
            1 {entry.currency} ={" "}
            <input
              aria-label={`Rate for one ${entry.currency} in Canadian dollars`}
              className="inline-number"
              type="number"
              min="0"
              step="0.001"
              value={rate}
              onChange={(e) => onRateChange(entry.currency, Number(e.target.value) || 0)}
            />{" "}
            CAD
          </span>
          <button
            type="button"
            className="link-button"
            onClick={onRefreshRates}
            disabled={rateStatus === "loading"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-sm">
              <path d="M20 12a8 8 0 1 1-2.34-5.66" />
              <path d="M20 4v4h-4" />
            </svg>
            {rateStatus === "loading"
              ? "Updating…"
              : rateStatus === "live"
                ? "Live rate"
                : rateStatus === "offline"
                  ? "Retry rate"
                  : "Use live rate"}
          </button>
        </div>
      )}

      {entry.currency !== "CAD" && entry.price > 0 && (
        <p className="hint tight">
          {formatMoney(entry.price)} {entry.currency} ≈ {formatMoney(cad)} CAD
          {rateStatus === "offline" ? " · estimated rate" : ""}
        </p>
      )}

      <div className="field">
        <label className="label" htmlFor="df-volume">
          Size
        </label>
        <div className="chips" role="group" aria-label="Bottle size presets">
          {VOLUME_CHIPS.map((v) => (
            <button
              key={v.ml}
              type="button"
              className={`chip ${entry.volumeMl === v.ml ? "is-active" : ""}`}
              aria-pressed={entry.volumeMl === v.ml}
              onClick={() => onChange({ volumeMl: v.ml })}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="input-wrap">
          <input
            id="df-volume"
            className="input with-suffix"
            type="number"
            inputMode="numeric"
            min="0"
            step="10"
            value={entry.volumeMl || ""}
            onChange={(e) => onChange({ volumeMl: Number(e.target.value) || 0 })}
          />
          <span className="suffix">mL</span>
        </div>
      </div>
    </section>
  );
}
