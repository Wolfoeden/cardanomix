import { Link } from "react-router";
import { COLLECTION_LABELS } from "../../shared/shop";
import { useDocumentTitle, useLoad } from "../hooks";
import { api } from "../api";
import { ErrorNotice, Spinner } from "../components/Ui";
import { formatFiat } from "../../shared/money";

export function HomePage() {
  useDocumentTitle("");
  const products = useLoad(() => api.products().then((body) => body.products), []);
  return (
    <>
      <section className="hero">
        <div className="container">
          <p className="eyebrow">CardanoMix</p>
          <h1>Official Cardano &amp; Midnight merch.</h1>
          <p className="lede">Pay with ADA, USDR or NIGHT. The payment goes straight to the shop wallet. No card, no custody.</p>
          <div className="hero-actions">
            <Link to="/cardano" className="btn btn-primary">Cardano</Link>
            <Link to="/midnight" className="btn btn-secondary">Midnight</Link>
          </div>
        </div>
      </section>
      <section className="container section">
        <h2>Beide Kollektionen</h2>
        {products.loading && <Spinner />}
        {products.error != null && <ErrorNotice error={products.error} onRetry={products.reload} />}
        <div className="product-grid">
          {(products.data ?? []).map((product) => (
            <Link key={product.id} to={`/produkt/${product.slug}`} className="product-card">
              {product.images[0] ? <img src={product.images[0].thumbUrl} alt="" /> : <div className="product-placeholder" />}
              <span className="eyebrow">{COLLECTION_LABELS[product.collection]}</span>
              <strong>{product.title}</strong>
              <span>{formatFiat(product.priceEurCents, "EUR")}</span>
            </Link>
          ))}
        </div>
        {products.data && products.data.length === 0 && <p className="muted">Der Shop ist noch leer. Der Betreiber legt Produkte im Admin an.</p>}
      </section>
    </>
  );
}
