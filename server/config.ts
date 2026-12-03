import type { CardanoNetwork } from "../shared/types";
import { ASSET_UNIT_RE, TOKEN_LABELS, type PaymentAsset, type TokenAssetId } from "../shared/payment-assets";

/** Token als Zahlungsmittel; nur aktiv, wenn Asset-ID und Kursquelle konfiguriert sind. */
export interface TokenPaymentConfig extends PaymentAsset {
  id: TokenAssetId;
  unit: string;
  /** CoinGecko-ID für den USD-Kurs oder "usd" für einen festen 1:1-USD-Kurs (nur Stablecoins). */
  priceSource: { kind: "coingecko"; id: string } | { kind: "usd" };
}

export interface AppConfig {
  sessionSecret: string | null;
  /** Geheimnis, aus dem die Schlichter-Schlüssel der Treuhand abgeleitet werden. Ohne es keine neuen Trades. */
  arbiterSecret: string | null;
  network: CardanoNetwork;
  adminIdentities: Set<string>;
  /** Wallets (stake1…), die Produkte im Shop einstellen dürfen; Admins dürfen es immer. */
  sellerIdentities: Set<string>;
  /** true: jede angemeldete Wallet darf inserieren (offener Marktplatz). Standard: nur der Shop. */
  openMarketplace: boolean;
  coingeckoKey?: string;
  koiosToken?: string;
  feeAddress?: string;
  supabaseUrl?: string;
  supabaseSecret?: string;
  /** Zusätzlich zu ADA aktivierte Token (NIGHT, USDR). */
  paymentTokens?: TokenPaymentConfig[];
}

/**
 * PAYMENT_<ID>_UNIT = Policy-ID + Asset-Name in hex, PAYMENT_<ID>_DECIMALS = Nachkommastellen,
 * PAYMENT_<ID>_PRICE = coingecko:<id> oder usd. Unvollständige Angaben schalten das Token nicht frei.
 */
function readPaymentTokens(getEnv: (name: string) => string | undefined): TokenPaymentConfig[] {
  const tokens: TokenPaymentConfig[] = [];
  for (const id of Object.keys(TOKEN_LABELS) as TokenAssetId[]) {
    const prefix = `PAYMENT_${id.toUpperCase()}`;
    const unit = getEnv(`${prefix}_UNIT`)?.trim().toLowerCase().replace(".", "");
    const decimals = Number(getEnv(`${prefix}_DECIMALS`)?.trim() ?? "");
    const price = getEnv(`${prefix}_PRICE`)?.trim() ?? "";
    if (!unit || !ASSET_UNIT_RE.test(unit) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) continue;
    const priceSource = price === "usd"
      ? ({ kind: "usd" } as const)
      : /^coingecko:[a-z0-9-]+$/.test(price)
        ? ({ kind: "coingecko", id: price.slice("coingecko:".length) } as const)
        : null;
    if (!priceSource) continue;
    tokens.push({ id, ...TOKEN_LABELS[id], decimals, unit, priceSource });
  }
  return tokens;
}

export function readConfig(getEnv: (name: string) => string | undefined): AppConfig {
  const secret = getEnv("SESSION_SECRET")?.trim();
  const arbiter = getEnv("ESCROW_ARBITER_SECRET")?.trim();
  const network = getEnv("CARDANO_NETWORK")?.trim() === "preprod" ? "preprod" : "mainnet";
  const list = (name: string) =>
    (getEnv(name) ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
  const admins = list("ADMIN_STAKE_ADDRESSES");
  return {
    sessionSecret: secret && secret.length >= 32 ? secret : null,
    arbiterSecret: arbiter && arbiter.length >= 32 ? arbiter : null,
    network,
    adminIdentities: new Set(admins),
    sellerIdentities: new Set(list("SHOP_SELLER_STAKE_ADDRESSES")),
    openMarketplace: getEnv("OPEN_MARKETPLACE")?.trim() === "1",
    coingeckoKey: getEnv("COINGECKO_API_KEY")?.trim() || undefined,
    koiosToken: getEnv("KOIOS_API_TOKEN")?.trim() || undefined,
    feeAddress: getEnv("PLATFORM_FEE_ADDRESS")?.trim() || undefined,
    supabaseUrl: getEnv("SUPABASE_URL")?.trim() || undefined,
    supabaseSecret: getEnv("SUPABASE_SECRET_KEY")?.trim() || undefined,
    paymentTokens: readPaymentTokens(getEnv),
  };
}

export const networkId = (network: CardanoNetwork): 0 | 1 => (network === "mainnet" ? 1 : 0);
