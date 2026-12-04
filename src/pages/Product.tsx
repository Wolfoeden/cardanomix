import { useState } from "react";
import { Link, useParams } from "react-router";
import { formatFiat } from "../../shared/money";
import { COLLECTION_LABELS } from "../../shared/shop";
import { api } from "../api";
import { useCart } from "../cart";
import { ErrorNotice, Spinner } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";

export function ProductPage() {
  const { slug = "" } = useParams();
  const cart = useCart();
  const product = useLoad(() => api.product(slug).then((body) => body.product), [slug]);
  const data = product.data;
  useDocumentTitle(data?.title ?? "Produkt");
  const [variantId, setVariantId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const variant = data?.variants.find((item) => item.id === (variantId ?? data.variants[0]?.id));
  return (
    <section className="container section">
      {product.loading && <Spinner />}
      {product.error != null && <ErrorNotice error={product.error} onRetry={product.reload} />}
      {data && (
        <div className="product-detail">
          <div>
            {data.images[0] ? <img className="product-hero" src={data.images[0].url} alt="" /> : <div className="product-placeholder large" />}
          </div>
          <div>
            <p className="eyebrow">
              <Link to={`/${data.collection}`}>{COLLECTION_LABELS[data.collection]}</Link>
            </p>
            <h1>{data.title}</h1>
            <p className="price">{formatFiat(data.priceEurCents, "EUR")}</p>
            <p>{data.description}</p>
            {data.podProvider && <p className="muted">Produktion über {data.podProvider}. Der Anbieter wird nach der Zahlung angestoßen, sobald er angebunden ist.</p>}
            <div className="variant-list">
              {data.variants.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={item.id === variant?.id ? "variant on" : "variant"}
                  disabled={item.stock <= 0}
                  onClick={() => setVariantId(item.id)}
                >
                  {[item.color, item.size].filter(Boolean).join(" / ") || item.sku}
                  <span>{item.stock > 0 ? `${item.stock} auf Lager` : "ausverkauft"}</span>
                </button>
              ))}
            </div>
            <div className="hero-actions">
              <label>
                Menge
                <input type="number" min={1} max={variant ? Math.min(20, variant.stock) : 1} value={qty} onChange={(event) => setQty(Number(event.target.value))} />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!variant || variant.stock < 1}
                onClick={() => {
                  if (!variant) return;
                  cart.add({
                    variantId: variant.id,
                    qty,
                    title: data.title,
                    size: variant.size,
                    color: variant.color,
                    priceEurCents: data.priceEurCents,
                    slug: data.slug,
                    image: data.images[0]?.thumbUrl ?? null,
                  });
                  setAdded(true);
                }}
              >
                In den Warenkorb
              </button>
              {added && <Link to="/warenkorb">Zum Warenkorb</Link>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
