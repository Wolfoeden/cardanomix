import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { formatAssetAmount } from "../../shared/payment-assets";
import { formatFiat } from "../../shared/money";
import type { PaymentAssetId } from "../../shared/payment-assets";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { useCart } from "../cart";
import { ErrorNotice, Spinner } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";

export function CheckoutPage() {
  useDocumentTitle("Kasse");
  const cart = useCart();
  const auth = useAuth();
  const navigate = useNavigate();
  const rates = useLoad(() => api.shipping().then((body) => body.rates), []);
  const [country, setCountry] = useState("DE");
  const [asset, setAsset] = useState<PaymentAssetId>("ada");
  const [form, setForm] = useState({ name: "", line1: "", line2: "", postalCode: "", city: "", email: "" });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const shipping = rates.data?.find((rate) => rate.country === country);
  const total = cart.goodsEurCents + (shipping?.eurCents ?? 0);
  const quotes = useLoad(() => (total > 0 ? api.quotes(total).then((body) => body.quotes) : Promise.resolve([])), [total]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await auth.requireLogin();
      const { order } = await api.checkout({
        paymentAsset: asset,
        items: cart.items.map((item) => ({ variantId: item.variantId, qty: item.qty })),
        shipping: { ...form, country },
      });
      cart.clear();
      navigate(`/bestellung/${order.id}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (cart.items.length === 0) {
    return (
      <section className="container section narrow">
        <h1>Kasse</h1>
        <p className="muted">Der Warenkorb ist leer.</p>
      </section>
    );
  }

  return (
    <section className="container section narrow">
      <h1>Kasse</h1>
      <p>Waren {formatFiat(cart.goodsEurCents, "EUR")}{shipping ? ` · Versand ${formatFiat(shipping.eurCents, "EUR")}` : ""} · Summe {formatFiat(total, "EUR")}</p>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <label className="field">Name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label className="field">Straße<input required value={form.line1} onChange={(event) => setForm({ ...form, line1: event.target.value })} /></label>
        <label className="field">Adresszusatz<input value={form.line2} onChange={(event) => setForm({ ...form, line2: event.target.value })} /></label>
        <label className="field">PLZ<input required value={form.postalCode} onChange={(event) => setForm({ ...form, postalCode: event.target.value })} /></label>
        <label className="field">Ort<input required value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} /></label>
        <label className="field">
          Land
          <select value={country} onChange={(event) => setCountry(event.target.value)}>
            {(rates.data ?? []).map((rate) => (
              <option key={rate.country} value={rate.country}>{rate.name}</option>
            ))}
          </select>
        </label>
        <label className="field">E-Mail<input type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <fieldset>
          <legend>Zahlung</legend>
          {(quotes.data ?? []).map((quote) => (
            <label key={quote.asset} className="pay-option">
              <input type="radio" name="asset" checked={asset === quote.asset} disabled={!quote.amount} onChange={() => setAsset(quote.asset)} />
              <span>
                {quote.ticker}
                {quote.amount ? ` · ${formatAssetAmount(quote.amount, quote)}` : ` · ${quote.unavailable ?? "nicht verfügbar"}`}
              </span>
            </label>
          ))}
          {quotes.loading && <Spinner label="Kurs…" />}
        </fieldset>
        {error != null && <ErrorNotice error={error} />}
        <button className="btn btn-primary" type="submit" disabled={busy || !shipping}>
          {busy ? "Wird angelegt…" : "Bestellung anlegen"}
        </button>
        {error instanceof Error && <p className="muted">{errorMessage(error)}</p>}
      </form>
    </section>
  );
}
