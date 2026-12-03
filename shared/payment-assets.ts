/**
 * Zahlungsmittel im Shop. Preise werden in ADA festgelegt; bei NIGHT oder USDR rechnet der Server
 * beim Bestellen einmal zum aktuellen Kurs um und friert die Token-Menge für die Bestellung ein.
 */
export const PAYMENT_ASSET_IDS = ["ada", "night", "usdr"] as const;
export type PaymentAssetId = (typeof PAYMENT_ASSET_IDS)[number];
export type TokenAssetId = Exclude<PaymentAssetId, "ada">;

export interface PaymentAsset {
  id: PaymentAssetId;
  ticker: string;
  name: string;
  decimals: number;
  /** Cardano-Asset als Policy-ID (56 hex) + Asset-Name (hex); null für ADA. */
  unit: string | null;
}

export const ADA_ASSET: PaymentAsset = { id: "ada", ticker: "ADA", name: "Cardano", decimals: 6, unit: null };

export const TOKEN_LABELS: Record<TokenAssetId, { ticker: string; name: string }> = {
  night: { ticker: "NIGHT", name: "Midnight" },
  usdr: { ticker: "USDR", name: "USDR Stablecoin" },
};

/** Policy-ID (56 hex) direkt gefolgt vom Asset-Namen (0–64 hex). */
export const ASSET_UNIT_RE = /^[0-9a-f]{56}(?:[0-9a-f]{2}){0,32}$/;

/** Ganzzahlige Token-Menge (kleinste Einheit) mit Nachkommastellen, z. B. "12,5 NIGHT". */
export function formatAssetAmount(units: string | bigint, asset: Pick<PaymentAsset, "decimals" | "ticker">): string {
  const value = BigInt(units);
  const base = 10n ** BigInt(asset.decimals);
  const whole = value / base;
  const fraction = asset.decimals ? (value % base).toString().padStart(asset.decimals, "0").replace(/0+$/, "") : "";
  const wholeText = new Intl.NumberFormat("de-DE").format(whole);
  return `${fraction ? `${wholeText},${fraction}` : wholeText} ${asset.ticker}`;
}

/** Anzeige-Asset einer Bestellung (Ticker und Nachkommastellen) aus ihren gespeicherten Feldern. */
export function orderAsset(order: { paymentAsset: PaymentAssetId; assetDecimals: number | null }) {
  if (order.paymentAsset === "ada") return ADA_ASSET;
  return { ...TOKEN_LABELS[order.paymentAsset], decimals: order.assetDecimals ?? 0 };
}
