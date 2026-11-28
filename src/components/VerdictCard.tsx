import type { Comparison, DutyFreeEntry } from "../lib/compare";
import { formatMoney, formatVolume } from "../lib/compare";
import type { Product } from "../lib/lcbo";

interface Props {
  entry: DutyFreeEntry;
  product: Product | null;
  comparison: Comparison | null;
  loading: boolean;
  onShowDetail?: () => void;
}

export function VerdictCard({ entry, product, comparison, loading, onShowDetail }: Props) {
  if (!product) {
    return (
      <section className="card verdict-placeholder" aria-label="How it works">
        <h2>Type a bottle to compare.</h2>
        <p className="hint">
          {loading ? "Searching the LCBO…" : "Every comparison is per litre, so bottle sizes can't fake a bargain."}
        </p>
      </section>
    );
  }

  if (!comparison) {
    return (
      <section className="card verdict-placeholder" aria-label="Add a price">
        <h2>Add the duty-free price and size.</h2>
      </section>
    );
  }

  const { verdict, savingsPct, dfPerL, lcboPerL, dfPer750, lcboPer750, dfBar, lcboBar } = comparison;

  const headline =
    verdict === "dutyfree"
      ? `Duty-free wins by ${Math.abs(savingsPct).toFixed(0)}%`
      : verdict === "lcbo"
        ? `LCBO is ${Math.abs(savingsPct).toFixed(0)}% cheaper`
        : "It's a wash";

  const kept = comparison.savingsAtDfVolume;
  return (
    <section className={`verdict verdict-${verdict}`} aria-live="polite">
      <div className="verdict-top">
        <span className="verdict-against">
          vs {product.name} · {formatVolume(comparison.lcboVolumeMl)}
          {product.manual ? " (your price)" : ""}
        </span>
      </div>

      <h2 className="verdict-headline">{headline}</h2>

      <div className="bars">
        <div className="bar-row">
          <div className="bar-labels">
            <span>Duty-free</span>
            <span className="bar-value">{formatMoney(dfPerL)}/L</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill bar-df" style={{ width: `${dfBar}%` }} />
          </div>
        </div>
        <div className="bar-row">
          <div className="bar-labels">
            <span>LCBO</span>
            <span className="bar-value">{formatMoney(lcboPerL)}/L</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill bar-lcbo" style={{ width: `${lcboBar}%` }} />
          </div>
        </div>
      </div>

      <table className="compare-table">
        <tbody>
          <tr>
            <th scope="row">Per litre</th>
            <td>{formatMoney(dfPerL)}</td>
            <td>{formatMoney(lcboPerL)}</td>
          </tr>
          <tr>
            <th scope="row">Per 750 mL</th>
            <td>{formatMoney(dfPer750)}</td>
            <td>{formatMoney(lcboPer750)}</td>
          </tr>
          <tr>
            <th scope="row">Each bottle, as sold</th>
            <td>{formatMoney(comparison.dfCad)}</td>
            <td>{formatMoney(comparison.lcboPrice)}</td>
          </tr>
        </tbody>
      </table>

      <p className="verdict-foot">
        {formatVolume(entry.volumeMl)} of {product.name} would cost{" "}
        <strong>{formatMoney(comparison.lcboCostForDfVolume)}</strong> at the LCBO. You're paying{" "}
        <strong>{formatMoney(comparison.dfCad)}</strong>
        {kept > 0.5
          ? ` — keep ${formatMoney(kept)}.`
          : kept < -0.5
            ? ` — that's ${formatMoney(Math.abs(kept))} more.`
            : "."}
      </p>

      <div className="verdict-meta">
        <span>
          {formatVolume(entry.volumeMl)} duty-free vs {formatVolume(comparison.lcboVolumeMl)} at the
          LCBO
        </span>
        {!product.manual && onShowDetail ? (
          <button type="button" className="verdict-link" onClick={onShowDetail}>
            All LCBO details
          </button>
        ) : null}
      </div>
    </section>
  );
}
