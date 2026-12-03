import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  LISTING_LABELS,
  type Listing,
} from "../../shared/marketplace";
import { fiatCentsFor, formatAda, formatFiat } from "../../shared/money";
import { ErrorNotice, Spinner, EmptyState } from "../components/Ui";
import { useConfig, useDocumentTitle, useLoad, usePrices } from "../hooks";
import { marketApi } from "../marketplace-api";

/** Reiter der Shop-Übersicht; der Wert ist der Angebotstyp in der URL. */
const SHOP_TABS = [
  ["", "Alle"],
  ["goods", "Merch"],
  ["digital", "Digital"],
  ["service", "Dienstleistungen"],
] as const;

const PAGE_SIZE = 25;

function EuroHint({ lovelace }: { lovelace: number }) {
  const eur = usePrices()?.prices.EUR;
  if (!eur) return null;
  return <span className="listing-fiat">≈ {formatFiat(fiatCentsFor(lovelace, eur.priceMicro), "EUR")}</span>;
}

export function ListingCard({ listing }: { listing: Listing }) {
  const href = `/marktplatz/angebot/${listing.id}`;
  const image = listing.images[0];
  return (
    <article className="listing-card">
      <Link to={href} className="listing-photo" tabIndex={-1} aria-hidden="true">
        {image ? (
          <img src={image.thumbnailUrl} alt="" loading="lazy" width="640" height="800" />
        ) : (
          <span className="listing-placeholder">{listing.title.slice(0, 1).toUpperCase()}</span>
        )}
      </Link>
      <div className="listing-card-body">
        <div className="listing-card-title">
          <h2>
            <Link to={href}>{listing.title}</Link>
          </h2>
          {listing.status !== "active" && <span className="listing-flag">{LISTING_LABELS[listing.status]}</span>}
        </div>
        <p className="listing-price">
          <span>{formatAda(listing.priceLovelace)}</span>
          <EuroHint lovelace={listing.priceLovelace} />
        </p>
      </div>
    </article>
  );
}

export function MarketplacePage() {
  const [params, setParams] = useSearchParams();
  const type = params.get("type") ?? "";
  useDocumentTitle(type === "service" ? "Dienstleistungen" : "Shop");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const { data, error, loading, reload } = useLoad(() => marketApi.listings(params), [params.toString()]);
  const offset = Number(params.get("offset") ?? 0) || 0;
  const tickers = (useConfig()?.paymentAssets ?? [{ ticker: "ADA" }]).map((asset) => asset.ticker);
  const filtered = Boolean(params.get("q") || params.get("category") || params.get("min") || params.get("max"));

  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.delete("offset");
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };

  return (
    <div className="container section shop">
      <nav className="shop-tabs" aria-label="Sortiment">
        {SHOP_TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={type === value}
            onClick={() => change("type", value)}
          >
            {label}
          </button>
        ))}
      </nav>

      <details className="shop-filters" open={filtered || undefined}>
        <summary>Suchen &amp; filtern</summary>
        <form
          className="shop-filter-row"
          onSubmit={(e) => {
            e.preventDefault();
            change("q", query.trim());
          }}
        >
          <label className="field shop-search">
            <span>Suche</span>
            <input
              type="search"
              placeholder="Produkt oder Leistung"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={120}
            />
          </label>
          <label className="field">
            <span>Kategorie</span>
            <select value={params.get("category") ?? ""} onChange={(e) => change("category", e.target.value)}>
              <option value="">Alle</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>ADA ab</span>
            <input
              inputMode="decimal"
              value={params.get("min") ?? ""}
              onChange={(e) => change("min", e.target.value)}
              placeholder="0"
            />
          </label>
          <label className="field">
            <span>ADA bis</span>
            <input
              inputMode="decimal"
              value={params.get("max") ?? ""}
              onChange={(e) => change("max", e.target.value)}
              placeholder="∞"
            />
          </label>
          <label className="field">
            <span>Sortierung</span>
            <select value={params.get("sort") ?? "newest"} onChange={(e) => change("sort", e.target.value)}>
              <option value="newest">Neueste</option>
              <option value="price_asc">Preis aufsteigend</option>
              <option value="price_desc">Preis absteigend</option>
            </select>
          </label>
          <button className="btn btn-primary" type="submit">
            Suchen
          </button>
        </form>
      </details>

      {error ? (
        <ErrorNotice error={error} onRetry={() => void reload()} />
      ) : loading && !data ? (
        <Spinner />
      ) : !data?.listings.length ? (
        <EmptyState title={filtered ? "Nichts gefunden" : "Hier kommt bald etwas"}>
          <p className="muted">
            {filtered ? "Ändere die Suche oder setze die Filter zurück." : "Neue Produkte und Leistungen folgen in Kürze."}
          </p>
        </EmptyState>
      ) : (
        <div className="listing-grid">
          {data.listings.map((listing) => (
            <ListingCard key={listing.id} listing={listing} />
          ))}
        </div>
      )}

      {(offset > 0 || data?.listings.length === PAGE_SIZE) && (
        <div className="shop-pager">
          <button
            className="btn btn-ghost"
            disabled={!offset}
            onClick={() => change("offset", String(Math.max(0, offset - PAGE_SIZE)))}
          >
            ← Zurück
          </button>
          <button
            className="btn btn-ghost"
            disabled={data?.listings.length !== PAGE_SIZE}
            onClick={() => change("offset", String(offset + PAGE_SIZE))}
          >
            Weiter →
          </button>
        </div>
      )}

      <section className="shop-notes" aria-label="Bezahlung">
        <div>
          <h3>Bezahlt mit {tickers.length > 1 ? `${tickers.slice(0, -1).join(", ")} oder ${tickers.at(-1)}` : tickers[0]}</h3>
          <p>Du bezahlst direkt aus deiner Cardano-Wallet. Kein Konto, keine Kartendaten.</p>
        </div>
        <div>
          <h3>Nachvollziehbar</h3>
          <p>Kaufpreis und 1 ADA Plattformgebühr gehen in einer Transaktion an feste, sichtbare Adressen. Du prüfst alles vor dem Signieren.</p>
        </div>
        <div>
          <h3>Persönlich</h3>
          <p>Fragen zu Größe, Versand oder Leistung klärst du im Chat, bevor du bezahlst.</p>
        </div>
      </section>
    </div>
  );
}
