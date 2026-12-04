import type { CardanoNetwork } from "../shared/types";
import { ASSET_UNIT_RE, TOKEN_LABELS, type PaymentAsset, type TokenAssetId } from "../shared/payment-assets";
import { USDR_REGISTRY_CANDIDATE, VERIFIED_NIGHT } from "../shared/verified-assets";
import type { Imprint } from "../shared/shop";

/** Token als Zahlungsmittel; nur aktiv, wenn Asset-ID und Kursquelle konfiguriert sind. */
export interface TokenPaymentConfig extends PaymentAsset {
  id: TokenAssetId;
  unit: string;
  /** CoinGecko-ID für den USD-Kurs oder "usd" für einen festen 1:1-USD-Kurs (nur Stablecoins). */
  priceSource: { kind: "coingecko"; id: string } | { kind: "usd" };
}

export interface AppConfig {
  sessionSecret: string | null;
  network: CardanoNetwork;
  adminIdentities: Set<string>;
  /** Bech32-Adresse, an die Käufer direkt zahlen. Leer: Checkout ist gesperrt. */
  shopAddress: string | null;
  publicOrigin: string;
  coingeckoKey?: string;
  koiosToken?: string;
  paymentTokens: TokenPaymentConfig[];
  imprint: Imprint;
  analytics: { domain: string | null; src: string | null };
  uploadDir: string;
}

const VERIFIED: Record<TokenAssetId, { unit: string; decimals: number; defaultPrice: string; defaultEnabled: boolean }> = {
  night: {
    unit: VERIFIED_NIGHT.unit,
    decimals: VERIFIED_NIGHT.decimals,
    defaultPrice: `coingecko:${VERIFIED_NIGHT.coingeckoId}`,
    defaultEnabled: true,
  },
  usdr: {
    unit: USDR_REGISTRY_CANDIDATE.unit,
    decimals: USDR_REGISTRY_CANDIDATE.decimals,
    defaultPrice: "usd",
    defaultEnabled: false,
  },
};

/**
 * NIGHT is on by default with the registry unit. USDR stays off until
 * PAYMENT_USDR_ENABLED=1. A unit that does not match the verified registry
 * record disables that token, unless PAYMENT_ALLOW_UNVERIFIED=1 and this is
 * not production (used by tests with stand-in assets).
 */
function readPaymentTokens(getEnv: (name: string) => string | undefined): TokenPaymentConfig[] {
  const production = getEnv("NODE_ENV") === "production";
  const allowUnverified = getEnv("PAYMENT_ALLOW_UNVERIFIED") === "1" && !production;
  const tokens: TokenPaymentConfig[] = [];
  for (const id of Object.keys(TOKEN_LABELS) as TokenAssetId[]) {
    const known = VERIFIED[id];
    const prefix = `PAYMENT_${id.toUpperCase()}`;
    const enabledFlag = getEnv(`${prefix}_ENABLED`)?.trim();
    const enabled = enabledFlag == null || enabledFlag === "" ? known.defaultEnabled : enabledFlag === "1";
    if (!enabled) continue;
    const rawUnit = getEnv(`${prefix}_UNIT`)?.trim().toLowerCase().replace(".", "") || known.unit;
    const decimalsRaw = getEnv(`${prefix}_DECIMALS`)?.trim();
    const decimals = decimalsRaw == null || decimalsRaw === "" ? known.decimals : Number(decimalsRaw);
    const price = getEnv(`${prefix}_PRICE`)?.trim() || known.defaultPrice;
    if (!ASSET_UNIT_RE.test(rawUnit) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) continue;
    if (!allowUnverified && (rawUnit !== known.unit || decimals !== known.decimals)) continue;
    const priceSource = price === "usd"
      ? ({ kind: "usd" } as const)
      : /^coingecko:[a-z0-9-]+$/.test(price)
        ? ({ kind: "coingecko", id: price.slice("coingecko:".length) } as const)
        : null;
    if (!priceSource) continue;
    if (!allowUnverified && id === "night" && priceSource.kind === "coingecko" && priceSource.id !== VERIFIED_NIGHT.coingeckoId) {
      continue;
    }
    tokens.push({ id, ...TOKEN_LABELS[id], decimals, unit: rawUnit, priceSource });
  }
  return tokens;
}

function imprintFrom(getEnv: (name: string) => string | undefined): Imprint {
  const read = (name: string) => getEnv(name)?.trim() ?? "";
  return {
    name: read("IMPRINT_NAME"),
    street: read("IMPRINT_STREET"),
    postalCode: read("IMPRINT_POSTAL_CODE"),
    city: read("IMPRINT_CITY"),
    country: read("IMPRINT_COUNTRY") || "Deutschland",
    email: read("IMPRINT_EMAIL"),
    phone: read("IMPRINT_PHONE"),
    register: read("IMPRINT_REGISTER"),
  };
}

export function readConfig(getEnv: (name: string) => string | undefined): AppConfig {
  const secret = getEnv("SESSION_SECRET")?.trim();
  const network = getEnv("CARDANO_NETWORK")?.trim() === "preprod" ? "preprod" : "mainnet";
  const admins = (getEnv("ADMIN_STAKE_ADDRESSES") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const domain = getEnv("PLAUSIBLE_DOMAIN")?.trim() || null;
  const src = getEnv("PLAUSIBLE_SRC")?.trim() || (domain ? "https://plausible.io/js/script.js" : null);
  return {
    sessionSecret: secret && secret.length >= 32 ? secret : null,
    network,
    adminIdentities: new Set(admins),
    shopAddress: getEnv("SHOP_RECEIVE_ADDRESS")?.trim() || null,
    publicOrigin: (getEnv("PUBLIC_ORIGIN")?.trim() || "http://localhost:8080").replace(/\/$/, ""),
    coingeckoKey: getEnv("COINGECKO_API_KEY")?.trim() || undefined,
    koiosToken: getEnv("KOIOS_API_TOKEN")?.trim() || undefined,
    paymentTokens: readPaymentTokens(getEnv),
    imprint: imprintFrom(getEnv),
    analytics: { domain, src: domain ? src : null },
    uploadDir: getEnv("UPLOAD_DIR")?.trim() || "data/uploads",
  };
}

export const networkId = (network: CardanoNetwork): 0 | 1 => (network === "mainnet" ? 1 : 0);

export function imprintComplete(imprint: Imprint): boolean {
  return Boolean(imprint.name && imprint.street && imprint.city && imprint.email);
}
