import type { PaymentAsset } from "./payment-assets";
import type { Imprint } from "./shop";
import type { Fiat } from "./constants";

export type CardanoNetwork = "mainnet" | "preprod";

export interface FiatPrice {
  priceMicro: number;
  change24h: number | null;
}

export interface PricesResponse {
  prices: Partial<Record<Fiat, FiatPrice>>;
  updatedAt: string | null;
  source: string | null;
}

export interface Me {
  id: string;
  displayName: string;
  createdAt: string;
  identity: string;
  receiveAddress: string;
  isAdmin: boolean;
}

export interface AnalyticsConfig {
  /** Plausible-style site domain. Null disables the hook. */
  domain: string | null;
  src: string | null;
}

export interface ConfigResponse {
  network: CardanoNetwork;
  networkId: 0 | 1;
  paymentAssets: PaymentAsset[];
  shopConfigured: boolean;
  imprint: Imprint;
  imprintComplete: boolean;
  analytics: AnalyticsConfig;
  quoteTtlMinutes: number;
  confirmationsRequired: number;
  publicOrigin: string;
}
