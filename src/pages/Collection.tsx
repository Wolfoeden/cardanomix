import { Link } from "react-router";
import { formatFiat } from "../../shared/money";
import { COLLECTION_LABELS, type Collection } from "../../shared/shop";
import { api } from "../api";
import { ErrorNotice, Spinner } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";

export function CollectionPage({ collection }: { collection: Collection }) {
  useDocumentTitle(COLLECTION_LABELS[collection]);
  const products = useLoad(() => api.products(collection).then((body) => body.products), [collection]);
  return (
    <section className="container section">
      <p className="eyebrow">Kollektion</p>
      <h1>{COLLECTION_LABELS[collection]}</h1>
      <p className="muted">Offizielle Merch-Stücke. Preis in Euro, Zahlung in ADA, USDR oder NIGHT.</p>
      {products.loading && <Spinner />}
      {products.error != null && <ErrorNotice error={products.error} onRetry={products.reload} />}
      <div className="product-grid">
        {(products.data ?? []).map((product) => (
          <Link key={product.id} to={`/produkt/${product.slug}`} className="product-card">
            {product.images[0] ? <img src={product.images[0].thumbUrl} alt="" /> : <div className="product-placeholder" />}
            <strong>{product.title}</strong>
            <span>{formatFiat(product.priceEurCents, "EUR")}</span>
          </Link>
        ))}
      </div>
      {products.data && products.data.length === 0 && <p className="muted">In dieser Kollektion ist noch nichts veröffentlicht.</p>}
    </section>
  );
}
