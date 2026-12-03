import { ADA_ASSET, type PaymentAsset, type PaymentAssetId } from "../../shared/payment-assets";
import type { TokenPaymentConfig } from "../config";
import type { AppContext } from "../context";
import { badRequest, HttpError } from "../http";

export interface TokenQuote {
  amount: bigint;
  /** Lesbare Herleitung, wird mit der Bestellung gespeichert. */
  rate: string;
}

export function paymentAssets(ctx: AppContext): PaymentAsset[] {
  return [ADA_ASSET, ...(ctx.config.paymentTokens ?? []).map(({ priceSource: _, ...asset }) => asset)];
}

export function tokenConfig(ctx: AppContext, id: PaymentAssetId): TokenPaymentConfig {
  const token = (ctx.config.paymentTokens ?? []).find((candidate) => candidate.id === id);
  if (!token) throw badRequest("Dieses Zahlungsmittel ist im Shop nicht aktiviert.");
  return token;
}

const usd = (micro: number) => (micro / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 });

/**
 * Rechnet einen ADA-Betrag zum aktuellen USD-Kurs in die kleinste Token-Einheit um (aufgerundet).
 * Ohne frischen Kurs gibt es kein Angebot: lieber keine Token-Zahlung als ein falscher Preis.
 */
export async function tokenQuote(ctx: AppContext, token: TokenPaymentConfig, lovelace: bigint): Promise<TokenQuote> {
  const adaUsd = await ctx.prices.marketPriceMicro("USD");
  const tokenUsd = token.priceSource.kind === "usd" ? 1_000_000 : await ctx.prices.tokenUsdMicro(token.priceSource.id);
  if (!adaUsd || !tokenUsd)
    throw new HttpError(503, "price_unavailable", `Für ${token.ticker} liegt gerade kein aktueller Kurs vor. Bitte mit ADA bezahlen oder später erneut versuchen.`);
  const numerator = lovelace * BigInt(adaUsd) * 10n ** BigInt(token.decimals);
  const denominator = 1_000_000n * BigInt(tokenUsd);
  const amount = (numerator + denominator - 1n) / denominator;
  if (amount <= 0n) throw badRequest("Betrag zu klein für eine Token-Zahlung.");
  return {
    amount,
    rate: `1 ADA = ${usd(adaUsd)} USD; 1 ${token.ticker} = ${usd(tokenUsd)} USD${token.priceSource.kind === "usd" ? " (fest)" : ""}`,
  };
}
