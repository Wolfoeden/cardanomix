import { ADA_ASSET, type PaymentAsset, type PaymentAssetId } from "../../shared/payment-assets";
import type { QuoteLine } from "../../shared/shop";
import type { TokenPaymentConfig } from "../config";
import type { AppContext } from "../context";
import { badRequest, HttpError } from "../http";

export function paymentAssets(ctx: AppContext): PaymentAsset[] {
  return [ADA_ASSET, ...ctx.config.paymentTokens.map(({ priceSource: _, ...asset }) => asset)];
}

export function tokenConfig(ctx: AppContext, id: PaymentAssetId): TokenPaymentConfig {
  const token = ctx.config.paymentTokens.find((candidate) => candidate.id === id);
  if (!token) throw badRequest("Dieses Zahlungsmittel ist im Shop nicht aktiviert.");
  return token;
}

const usd = (micro: number) => (micro / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 });

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

/** EUR cents to lovelace, rounded up. adaEurMicro is micro-EUR per ADA. */
export function eurCentsToLovelace(eurCents: bigint, adaEurMicro: bigint): bigint {
  if (eurCents <= 0n || adaEurMicro <= 0n) throw badRequest("Betrag oder Kurs ist ungültig.");
  return ceilDiv(eurCents * 10_000_000_000n, adaEurMicro);
}

/** EUR cents to a 1:1 USD stablecoin, using the ADA EUR/USD cross, rounded up. */
export function eurCentsToUsdPeg(eurCents: bigint, adaEurMicro: bigint, adaUsdMicro: bigint, decimals: number): bigint {
  if (eurCents <= 0n || adaEurMicro <= 0n || adaUsdMicro <= 0n) throw badRequest("Betrag oder Kurs ist ungültig.");
  return ceilDiv(eurCents * adaUsdMicro * 10n ** BigInt(decimals), 100n * adaEurMicro);
}

/** EUR cents to a token priced in USD, rounded up. */
export function eurCentsToToken(
  eurCents: bigint,
  adaEurMicro: bigint,
  adaUsdMicro: bigint,
  tokenUsdMicro: bigint,
  decimals: number,
): bigint {
  if (eurCents <= 0n || adaEurMicro <= 0n || adaUsdMicro <= 0n || tokenUsdMicro <= 0n) {
    throw badRequest("Betrag oder Kurs ist ungültig.");
  }
  return ceilDiv(eurCents * adaUsdMicro * 10_000n * 10n ** BigInt(decimals), adaEurMicro * tokenUsdMicro);
}

export interface FrozenQuote {
  amount: bigint;
  rate: string;
  unit: string | null;
  decimals: number;
}

export async function quoteAsset(ctx: AppContext, asset: PaymentAssetId, eurCents: number): Promise<FrozenQuote> {
  const cents = BigInt(eurCents);
  const adaEur = await ctx.prices.marketPriceMicro("EUR");
  if (!adaEur) {
    throw new HttpError(503, "price_unavailable", "Für EUR liegt gerade kein ADA-Kurs vor. Bitte später erneut versuchen.");
  }
  if (asset === "ada") {
    const amount = eurCentsToLovelace(cents, BigInt(adaEur));
    return {
      amount,
      unit: null,
      decimals: 6,
      rate: `1 ADA = ${usd(adaEur)} EUR`,
    };
  }
  const token = tokenConfig(ctx, asset);
  const adaUsd = await ctx.prices.marketPriceMicro("USD");
  if (!adaUsd) {
    throw new HttpError(503, "price_unavailable", "Für die Umrechnung fehlt der ADA/USD-Kurs.");
  }
  if (token.priceSource.kind === "usd") {
    const amount = eurCentsToUsdPeg(cents, BigInt(adaEur), BigInt(adaUsd), token.decimals);
    return {
      amount,
      unit: token.unit,
      decimals: token.decimals,
      rate: `1 ADA = ${usd(adaEur)} EUR; 1 ADA = ${usd(adaUsd)} USD; 1 ${token.ticker} = 1 USD (fest)`,
    };
  }
  const tokenUsd = await ctx.prices.tokenUsdMicro(token.priceSource.id);
  if (!tokenUsd) {
    throw new HttpError(
      503,
      "price_unavailable",
      `Für ${token.ticker} liegt gerade kein aktueller Kurs vor. Bitte mit ADA bezahlen oder später erneut versuchen.`,
    );
  }
  const amount = eurCentsToToken(cents, BigInt(adaEur), BigInt(adaUsd), BigInt(tokenUsd), token.decimals);
  return {
    amount,
    unit: token.unit,
    decimals: token.decimals,
    rate: `1 ADA = ${usd(adaEur)} EUR; 1 ADA = ${usd(adaUsd)} USD; 1 ${token.ticker} = ${usd(tokenUsd)} USD`,
  };
}

export async function listQuotes(ctx: AppContext, eurCents: number): Promise<QuoteLine[]> {
  const lines: QuoteLine[] = [];
  for (const asset of paymentAssets(ctx)) {
    try {
      const quote = await quoteAsset(ctx, asset.id, eurCents);
      lines.push({
        asset: asset.id,
        amount: quote.amount.toString(),
        decimals: quote.decimals,
        ticker: asset.ticker,
        name: asset.name,
        rate: quote.rate,
        unavailable: null,
      });
    } catch (error) {
      lines.push({
        asset: asset.id,
        amount: null,
        decimals: asset.decimals,
        ticker: asset.ticker,
        name: asset.name,
        rate: null,
        unavailable: error instanceof Error ? error.message : "Kurs nicht verfügbar.",
      });
    }
  }
  return lines;
}
