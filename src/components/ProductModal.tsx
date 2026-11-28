import { useCallback, useEffect, useRef, useState } from "react";
import { fetchProductDetail, LcboError, type ProductDetail } from "../lib/lcbo";
import { formatMoney, formatVolume } from "../lib/compare";

interface Props {
  sku: string;
  name: string;
  onClose: () => void;
}

const COUNTRIES: Record<string, string> = {
  FR: "France",
  IT: "Italy",
  ES: "Spain",
  PT: "Portugal",
  DE: "Germany",
  GB: "United Kingdom",
  IE: "Ireland",
  US: "United States",
  CA: "Canada",
  MX: "Mexico",
  AU: "Australia",
  NZ: "New Zealand",
  AR: "Argentina",
  CL: "Chile",
  ZA: "South Africa",
  JP: "Japan",
  SC: "Scotland",
};

const country = (code: string | null) => (code ? COUNTRIES[code.toUpperCase()] ?? code : null);

function stockLabel(status: string | null): string | null {
  if (!status) return null;
  if (status === "IN_STOCK") return "In stock";
  if (status === "OUT_OF_STOCK") return "Out of stock";
  return status.replace(/_/g, " ").toLowerCase();
}

const perLitre = (price: number, volumeMl: number | null) =>
  volumeMl && volumeMl > 0 ? (price / volumeMl) * 1000 : null;

export function ProductModal({ sku, name, onClose }: Props) {
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    setError(null);
    fetchProductDetail(sku, controller.signal)
      .then((data) => setDetail(data))
      .catch((err: unknown) => {
        if ((err as Error)?.name === "AbortError") return;
        setError(err instanceof LcboError ? err.message : "Could not load the LCBO record.");
      });
    return () => controller.abort();
  }, [sku, attempt]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const stop = useCallback((event: React.MouseEvent) => event.stopPropagation(), []);

  const litre = detail ? perLitre(detail.price, detail.volumeMl) : null;
  const regularLitre =
    detail && detail.regularPrice && detail.regularPrice !== detail.price
      ? perLitre(detail.regularPrice, detail.volumeMl)
      : null;
  const discounted = Boolean(detail && detail.regularPrice && detail.regularPrice > detail.price);

  const facts: { label: string; value: string }[] = detail
    ? [
        { label: "SKU", value: detail.sku },
        { label: "Price", value: formatMoney(detail.price) },
        discounted && detail.regularPrice
          ? { label: "Regular", value: formatMoney(detail.regularPrice) }
          : null,
        discounted && detail.discountAmount
          ? { label: "You save", value: formatMoney(detail.discountAmount) }
          : null,
        litre ? { label: "Per litre", value: formatMoney(litre) } : null,
        litre ? { label: "Per 750 mL", value: formatMoney((litre * 750) / 1000) } : null,
        regularLitre ? { label: "Regular per litre", value: formatMoney(regularLitre) } : null,
        detail.volumeMl ? { label: "Volume", value: formatVolume(detail.volumeMl) } : null,
        country(detail.country) ? { label: "Country", value: country(detail.country) as string } : null,
        detail.weightKg ? { label: "Listed weight", value: `${detail.weightKg} kg` } : null,
        { label: "Currency", value: detail.currency },
      ].filter((fact): fact is { label: string; value: string } => fact !== null)
    : [];

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        onClick={stop}
      >
        <div className="sheet-bar">
          <span className="sheet-brand">lcbo.com</span>
          <button type="button" className="sheet-close" onClick={onClose} ref={closeRef} aria-label="Close">
            ✕
          </button>
        </div>

        {error ? (
          <div className="sheet-state">
            <p>{error}</p>
            <button type="button" className="button" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        ) : !detail ? (
          <div className="sheet-state">
            <p className="sheet-loading">Loading the LCBO record for {name}…</p>
            <div className="sk-lines sheet-skeleton" aria-hidden="true">
              <span className="sk-line w70" />
              <span className="sk-line w40" />
              <span className="sk-line w20" />
            </div>
          </div>
        ) : (
          <div className="sheet-body">
            <div className="sheet-head">
              {detail.imageUrl ? (
                <img className="sheet-media" src={detail.imageUrl} alt="" loading="lazy" />
              ) : (
                <div className="sheet-media sheet-media-empty" aria-hidden="true" />
              )}
              <div className="sheet-headmain">
                <h2 id="sheet-title">{detail.name}</h2>
                <p className="sheet-price">
                  {formatMoney(detail.price)}
                  {discounted && detail.regularPrice ? (
                    <s className="sheet-was">{formatMoney(detail.regularPrice)}</s>
                  ) : null}
                </p>
                <p className="sheet-sub">
                  {detail.packageLabel ?? "Package size not listed"}
                  {litre ? ` · ${formatMoney(litre)} per litre` : ""}
                </p>
                {stockLabel(detail.stockStatus) ? (
                  <p className="sheet-pill">{stockLabel(detail.stockStatus)}</p>
                ) : null}
              </div>
            </div>

            <dl className="sheet-facts">
              {facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>

            {detail.categories.length ? (
              <section className="sheet-section">
                <h3>Filed under</h3>
                <p className="sheet-chips">
                  {detail.categories.map((cat) => (
                    <span className="sheet-chip" key={cat}>
                      {cat}
                    </span>
                  ))}
                </p>
              </section>
            ) : null}

            <section className="sheet-section">
              <h3>The LCBO's note</h3>
              <p className="sheet-prose">{detail.description ?? "No description on the listing."}</p>
            </section>

            {detail.tierPrices.length ? (
              <section className="sheet-section">
                <h3>Case pricing</h3>
                <ul className="sheet-list">
                  {detail.tierPrices.map((tier) => (
                    <li key={`${tier.quantity}-${tier.price}`}>
                      {tier.quantity} or more: {formatMoney(tier.price)} each
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {detail.related.length ? (
              <section className="sheet-section">
                <h3>Also listed</h3>
                <ul className="sheet-list">
                  {detail.related.slice(0, 6).map((rel) => (
                    <li key={rel.sku}>{rel.name}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            {detail.gallery.length ? (
              <section className="sheet-section">
                <h3>Images</h3>
                <div className="sheet-gallery">
                  {detail.gallery.slice(0, 4).map((url) => (
                    <img key={url} src={url.replace(/\.thumb\.\d+\.\d+\./, ".thumb.256.256.")} alt="" loading="lazy" />
                  ))}
                </div>
              </section>
            ) : null}

            <p className="sheet-foot">
              Live from www.lcbo.com/graphql · {detail.urlKey ?? `sku ${detail.sku}`}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
