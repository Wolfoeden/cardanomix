import { Link } from "react-router";
import { formatFiat } from "../../shared/money";
import { ORDER_LABELS } from "../../shared/shop";
import { api } from "../api";
import { useAuth } from "../auth";
import { ErrorNotice, Spinner } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";

export function AccountPage() {
  useDocumentTitle("Konto");
  const auth = useAuth();
  const orders = useLoad(async () => {
    if (!auth.me) return [];
    return (await api.orders()).orders;
  }, [auth.me?.id]);
  return (
    <section className="container section narrow">
      <h1>Deine Bestellungen</h1>
      {!auth.me && auth.ready && (
        <p>
          <button type="button" className="btn btn-primary" onClick={auth.openLogin}>Mit Wallet anmelden</button>
        </p>
      )}
      {orders.loading && auth.me && <Spinner />}
      {orders.error != null && <ErrorNotice error={orders.error} onRetry={orders.reload} />}
      <ul className="order-list">
        {(orders.data ?? []).map((order) => (
          <li key={order.id}>
            <Link to={`/bestellung/${order.id}`}>{ORDER_LABELS[order.status]}</Link>
            <span>{formatFiat(order.totalEurCents, "EUR")}</span>
            <span className="muted">{order.items.map((item) => item.title).join(", ")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
