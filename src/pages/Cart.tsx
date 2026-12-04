import { Link } from "react-router";
import { formatFiat } from "../../shared/money";
import { useCart } from "../cart";
import { useDocumentTitle } from "../hooks";

export function CartPage() {
  useDocumentTitle("Warenkorb");
  const cart = useCart();
  return (
    <section className="container section narrow">
      <h1>Warenkorb</h1>
      {cart.items.length === 0 && (
        <p className="muted">
          Noch leer. <Link to="/">Zum Shop</Link>
        </p>
      )}
      <ul className="cart-list">
        {cart.items.map((item) => (
          <li key={item.variantId}>
            <div>
              <Link to={`/produkt/${item.slug}`}>{item.title}</Link>
              <p className="muted">{[item.color, item.size].filter(Boolean).join(" / ") || "Standard"}</p>
            </div>
            <input type="number" min={1} max={20} value={item.qty} onChange={(event) => cart.setQty(item.variantId, Number(event.target.value))} />
            <strong>{formatFiat(item.priceEurCents * item.qty, "EUR")}</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => cart.remove(item.variantId)}>Entfernen</button>
          </li>
        ))}
      </ul>
      {cart.items.length > 0 && (
        <div className="checkout-bar">
          <strong>Waren {formatFiat(cart.goodsEurCents, "EUR")}</strong>
          <p className="muted">Versand wird an der Kasse nach dem Land berechnet.</p>
          <Link to="/kasse" className="btn btn-primary">Zur Kasse</Link>
        </div>
      )}
    </section>
  );
}
