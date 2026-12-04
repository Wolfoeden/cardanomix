import { useState, type FormEvent } from "react";
import { formatFiat } from "../../shared/money";
import { COLLECTIONS, ORDER_LABELS } from "../../shared/shop";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { ErrorNotice, Spinner } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";

export function AdminPage() {
  useDocumentTitle("Shop verwalten");
  const auth = useAuth();
  const products = useLoad(async () => (auth.me?.isAdmin ? (await api.adminProducts()).products : []), [auth.me?.id]);
  const orders = useLoad(async () => (auth.me?.isAdmin ? (await api.adminOrders()).orders : []), [auth.me?.id]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [collection, setCollection] = useState<(typeof COLLECTIONS)[number]>("cardano");
  const [price, setPrice] = useState("29.00");
  const [size, setSize] = useState("M");
  const [color, setColor] = useState("");
  const [stock, setStock] = useState(10);
  const [podProvider, setPodProvider] = useState("");
  const [podSku, setPodSku] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!auth.ready) return <section className="container section"><Spinner /></section>;
  if (!auth.me) {
    return (
      <section className="container section narrow">
        <h1>Shop verwalten</h1>
        <button type="button" className="btn btn-primary" onClick={auth.openLogin}>Mit Wallet anmelden</button>
      </section>
    );
  }
  if (!auth.me.isAdmin) {
    return (
      <section className="container section narrow">
        <h1>Shop verwalten</h1>
        <p>Diese Wallet steht nicht in ADMIN_STAKE_ADDRESSES.</p>
      </section>
    );
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const cents = Math.round(Number(price.replace(",", ".")) * 100);
    if (!Number.isInteger(cents) || cents <= 0) {
      setError("Preis in Euro, zum Beispiel 29.00");
      return;
    }
    try {
      await api.createProduct({
        title,
        description,
        collection,
        priceEurCents: cents,
        active: true,
        podProvider: podProvider || null,
        podSku: podSku || null,
        variants: [{ size, color, stock, sku: [color, size].filter(Boolean).join("-") || "std" }],
      });
      setTitle("");
      setDescription("");
      await products.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section className="container section">
      <h1>Shop verwalten</h1>
      <form className="stack card" onSubmit={(event) => void create(event)}>
        <h2>Neues Produkt</h2>
        <label className="field">Titel<input value={title} required onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="field">Beschreibung<textarea required value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <label className="field">
          Kollektion
          <select value={collection} onChange={(event) => setCollection(event.target.value as (typeof COLLECTIONS)[number])}>
            {COLLECTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="field">Preis EUR<input value={price} onChange={(event) => setPrice(event.target.value)} /></label>
        <label className="field">Größe<input value={size} onChange={(event) => setSize(event.target.value)} /></label>
        <label className="field">Farbe<input value={color} onChange={(event) => setColor(event.target.value)} /></label>
        <label className="field">Bestand<input type="number" min={0} value={stock} onChange={(event) => setStock(Number(event.target.value))} /></label>
        <label className="field">POD-Anbieter (optional, z. B. gelato)<input value={podProvider} onChange={(event) => setPodProvider(event.target.value)} /></label>
        <label className="field">POD-SKU<input value={podSku} onChange={(event) => setPodSku(event.target.value)} /></label>
        {error && <p className="notice notice-error">{error}</p>}
        <button className="btn btn-primary" type="submit">Veröffentlichen</button>
      </form>

      <h2>Produkte</h2>
      {products.loading && <Spinner />}
      {products.error != null && <ErrorNotice error={products.error} onRetry={products.reload} />}
      <ul className="admin-list">
        {(products.data ?? []).map((product) => (
          <li key={product.id}>
            <strong>{product.title}</strong> {product.active ? "" : "(Entwurf)"} · {formatFiat(product.priceEurCents, "EUR")}
            <ul>
              {product.variants.map((variant) => (
                <li key={variant.id}>
                  {[variant.color, variant.size].filter(Boolean).join(" / ") || variant.sku}: {variant.stock}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      const next = Number(window.prompt("Neuer Bestand", String(variant.stock)));
                      if (Number.isInteger(next) && next >= 0) void api.updateVariant(variant.id, { stock: next }).then(() => products.reload());
                    }}
                  >
                    Bestand
                  </button>
                </li>
              ))}
            </ul>
            <label className="field">
              Bild
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  void file.arrayBuffer().then((buffer) => api.uploadImage(product.id, new Uint8Array(buffer), file.type).then(() => products.reload()));
                }}
              />
            </label>
          </li>
        ))}
      </ul>

      <h2>Bestellungen</h2>
      {orders.loading && <Spinner />}
      <ul className="admin-list">
        {(orders.data ?? []).map((order) => (
          <li key={order.id}>
            <div>{ORDER_LABELS[order.status]} · {formatFiat(order.totalEurCents, "EUR")} · {order.shipping.name}, {order.shipping.city}</div>
            <form
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void api.updateOrder(order.id, {
                  status: String(form.get("status") || "") || undefined,
                  trackingUrl: String(form.get("tracking") || "") || undefined,
                  trackingCarrier: String(form.get("carrier") || "") || undefined,
                }).then(() => orders.reload());
              }}
            >
              <select name="status" defaultValue="">
                <option value="">Status lassen</option>
                <option value="shipped">Versandt</option>
                <option value="completed">Abgeschlossen</option>
                <option value="cancelled">Abgebrochen</option>
              </select>
              <input name="carrier" placeholder="Versanddienst" />
              <input name="tracking" placeholder="https://tracking…" />
              <button className="btn btn-secondary btn-sm" type="submit">Speichern</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
