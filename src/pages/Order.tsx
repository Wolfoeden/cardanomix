import { useState } from "react";
import { useParams } from "react-router";
import { formatAssetAmount, orderAsset } from "../../shared/payment-assets";
import { formatFiat } from "../../shared/money";
import { ORDER_LABELS } from "../../shared/shop";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import { ErrorNotice, Spinner, formatDateTime } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";
import { activeWalletApi } from "../wallet";

export function OrderPage() {
  const { id = "" } = useParams();
  useDocumentTitle("Bestellung");
  const auth = useAuth();
  const order = useLoad(async () => {
    await auth.requireLogin();
    return (await api.order(id)).order;
  }, [id, auth.me?.id]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const data = order.data;

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const wallet = await activeWalletApi();
      const [utxos, changeAddress] = await Promise.all([wallet.getUtxos(), wallet.getChangeAddress()]);
      if (!utxos?.length) throw new Error("Die Wallet hat keine UTxOs gemeldet.");
      const preview = await api.paymentTx(id, { utxos, changeAddress });
      const witnessSet = await wallet.signTx(preview.txHex, true);
      await api.submitPayment(id, { txHash: preview.txHash, witnessSet });
      await order.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setBusy(true);
    try {
      await api.checkOrder(id);
      await order.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="container section narrow">
      <h1>Bestellung</h1>
      {(order.loading || !auth.ready) && <Spinner />}
      {order.error != null && <ErrorNotice error={order.error} onRetry={order.reload} />}
      {data && (
        <div className="stack">
          <p className="status-line">{ORDER_LABELS[data.status]}</p>
          <ul>
            {data.items.map((item) => (
              <li key={item.id}>
                {item.qty}× {item.title} {[item.color, item.size].filter(Boolean).join(" / ")} · {formatFiat(item.unitEurCents * item.qty, "EUR")}
              </li>
            ))}
          </ul>
          <p>
            Summe {formatFiat(data.totalEurCents, "EUR")}
            {data.assetAmount && (
              <>
                {" "}
                · {formatAssetAmount(data.assetAmount, { decimals: data.assetDecimals ?? orderAsset(data).decimals, ticker: orderAsset(data).ticker })}
              </>
            )}
          </p>
          <p className="muted">{data.assetRate}</p>
          <address>
            {data.shipping.name}<br />
            {data.shipping.line1}<br />
            {data.shipping.line2 && <>{data.shipping.line2}<br /></>}
            {data.shipping.postalCode} {data.shipping.city}<br />
            {data.shipping.country}
          </address>
          {data.trackingUrl && (
            <p>
              Sendung{data.trackingCarrier ? ` (${data.trackingCarrier})` : ""}:{" "}
              <a href={data.trackingUrl} target="_blank" rel="noreferrer">Tracking öffnen</a>
            </p>
          )}
          {data.txHash && <p className="muted">Tx {data.txHash} · {data.confirmations} Bestätigungen</p>}
          <p className="muted">Zahlbar bis {formatDateTime(data.deadline)}. Empfänger {data.shopAddress}</p>
          {data.fulfillment === "pod_pending" && <p className="notice">Print-on-Demand ist vorgemerkt und wartet auf den Anbieter.</p>}
          {data.status === "awaiting_payment" && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void pay()}>
              {busy ? "Wallet…" : "Mit Wallet bezahlen"}
            </button>
          )}
          {["awaiting_payment", "payment_pending"].includes(data.status) && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void refresh()}>Status prüfen</button>
          )}
          {error != null && <p className="notice notice-error">{errorMessage(error)}</p>}
        </div>
      )}
    </section>
  );
}
