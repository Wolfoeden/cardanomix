import * as CSL from "@emurgo/cardano-serialization-lib-nodejs";
import type { ProtocolParams } from "./chain";

export class TxBuildError extends Error {}

const big = (value: number | string | bigint) => CSL.BigNum.from_str(String(value));

export function txBuilder(params: ProtocolParams): CSL.TransactionBuilder {
  const config = CSL.TransactionBuilderConfigBuilder.new()
    .fee_algo(CSL.LinearFee.new(big(params.minFeeA), big(params.minFeeB)))
    .coins_per_utxo_byte(big(params.coinsPerUtxoByte))
    .pool_deposit(big(params.poolDeposit))
    .key_deposit(big(params.keyDeposit))
    .max_value_size(params.maxValueSize)
    .max_tx_size(params.maxTxSize)
    .ex_unit_prices(
      CSL.ExUnitPrices.new(CSL.UnitInterval.new(big(577), big(10_000)), CSL.UnitInterval.new(big(721), big(10_000_000))),
    )
    .prefer_pure_change(true)
    .build();
  return CSL.TransactionBuilder.new(config);
}

function buildError(error: unknown): TxBuildError {
  const text = typeof error === "string" ? error : error instanceof Error ? error.message : String(error);
  if (/insufficient|not enough|UTxO Balance/i.test(text)) {
    return new TxBuildError("Nicht genug ADA für Betrag und Netzwerkgebühr.");
  }
  return new TxBuildError(`Transaktion konnte nicht gebaut werden: ${text}`);
}

export interface BuiltTx {
  txHex: string;
  txHash: string;
  fee: number;
}

export function finish(tx: CSL.Transaction): BuiltTx {
  const txHex = tx.to_hex();
  return {
    txHex,
    txHash: CSL.FixedTransaction.from_hex(txHex).transaction_hash().to_hex(),
    fee: Number(tx.body().fee().to_str()),
  };
}

export function buildOrThrow(fn: () => BuiltTx): BuiltTx {
  try {
    return fn();
  } catch (error) {
    if (error instanceof TxBuildError) throw error;
    throw buildError(error);
  }
}

/** Prüft Wallet-Signaturen gegen den Tx-Hash und gibt die gültigen Zeugen samt Schlüssel-Hash zurück. */
export function validWitnesses(fixed: CSL.FixedTransaction, witnessSetHex: string): { witness: CSL.Vkeywitness; keyHash: string }[] {
  let witnessSet: CSL.TransactionWitnessSet;
  try {
    witnessSet = CSL.TransactionWitnessSet.from_hex(witnessSetHex);
  } catch {
    throw new TxBuildError("Die Wallet hat keine gültige Signatur geliefert.");
  }
  const hash = fixed.transaction_hash().to_bytes();
  const vkeys = witnessSet.vkeys();
  const result: { witness: CSL.Vkeywitness; keyHash: string }[] = [];
  for (let i = 0; i < (vkeys?.len() ?? 0); i++) {
    const witness = vkeys!.get(i);
    const publicKey = witness.vkey().public_key();
    if (publicKey.verify(hash, witness.signature())) result.push({ witness, keyHash: publicKey.hash().to_hex() });
  }
  return result;
}
