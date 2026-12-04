import type { PaymentAssetId } from "./payment-assets";

export const COLLECTIONS = ["cardano", "midnight"] as const;
export type Collection = (typeof COLLECTIONS)[number];

export const COLLECTION_LABELS: Record<Collection, string> = {
  cardano: "Cardano",
  midnight: "Midnight",
};

export const ORDER_STATUSES = [
  "awaiting_payment",
  "payment_pending",
  "paid",
  "shipped",
  "completed",
  "expired",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: "Zahlung offen",
  payment_pending: "Zahlung wird geprüft",
  paid: "Bezahlt",
  shipped: "Versandt",
  completed: "Abgeschlossen",
  expired: "Abgelaufen",
  cancelled: "Abgebrochen",
};

/** How many confirmations mark an order paid. */
export const CONFIRMATIONS_REQUIRED = 10;
/** Quote and payment window. The transaction TTL uses the same deadline. */
export const QUOTE_TTL_MINUTES = 15;

export interface Imprint {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  register: string;
}

export interface ProductImage {
  id: string;
  url: string;
  thumbUrl: string;
}

export interface Variant {
  id: string;
  sku: string;
  size: string;
  color: string;
  stock: number;
  active: boolean;
}

export interface Product {
  id: string;
  slug: string;
  collection: Collection;
  title: string;
  description: string;
  priceEurCents: number;
  active: boolean;
  podProvider: string | null;
  podSku: string | null;
  images: ProductImage[];
  variants: Variant[];
}

export interface ShippingRate {
  country: string;
  name: string;
  eurCents: number;
}

export interface ShippingAddress {
  name: string;
  line1: string;
  line2: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
}

export interface OrderItem {
  id: string;
  variantId: string | null;
  title: string;
  size: string;
  color: string;
  qty: number;
  unitEurCents: number;
  podProvider: string | null;
  podSku: string | null;
}

export interface ShopOrder {
  id: string;
  status: OrderStatus;
  paymentAsset: PaymentAssetId;
  assetAmount: string | null;
  assetUnit: string | null;
  assetDecimals: number | null;
  assetRate: string;
  goodsEurCents: number;
  shippingEurCents: number;
  totalEurCents: number;
  shipping: ShippingAddress;
  trackingUrl: string | null;
  trackingCarrier: string | null;
  shopAddress: string;
  deadline: string;
  fulfillment: "none" | "manual" | "pod_pending";
  confirmations: number;
  txHash: string | null;
  items: OrderItem[];
  createdAt: string;
}

export interface PaymentPreview {
  txHex: string;
  txHash: string;
  shopAddress: string;
  shopLovelace: number;
  assetAmount: string | null;
  assetUnit: string | null;
  networkFeeLovelace: number;
  expiresAt: string;
}

export interface QuoteLine {
  asset: PaymentAssetId;
  amount: string | null;
  decimals: number;
  ticker: string;
  name: string;
  rate: string | null;
  unavailable: string | null;
}
