import * as CSL from "@emurgo/cardano-serialization-lib-nodejs";
import { z } from "zod";
import { CONFIRMATIONS_REQUIRED, type PaymentPreview } from "../../shared/shop";
import { addressToBech32, parseAddress, sameBytes } from "../cardano/address";
import { sameAssets, tokenValue, valueAssets } from "../cardano/assets";
import { buildOrThrow, finish, txBuilder, validWitnesses } from "../cardano/build";
import { ChainError, koiosChain, type Chain } from "../cardano/chain";
import { slotAt } from "../cardano/slots";
import { networkId } from "../config";
import type { AppContext } from "../context";
import { badRequest, conflict, forbidden, HttpError } from "../http";
import type { UserRow } from "../users";
import { recordFulfillment } from "./fulfillment";
import { orderRow, restoreStock, toOrder, type OrderRow } from "./orders";
import { tokenConfig } from "./quotes";

export const paymentInput = z
  .object({
    utxos: z.array(z.string().regex(/^[0-9a-f]+$/i).max(20000)).min(1).max(40),
    changeAddress: z.string().max(300),
  })
  .strict();

export const paymentSubmitInput = z
  .object({
    txHash: z.string().regex(/^[0-9a-f]{64}$/),
    witnessSet: z.string().regex(/^[0-9a-f]+$/i).max(40000),
  })
  .strict();

interface PaymentRow {
  tx_hash: string;
  tx_hex: string;
  signed_tx_hex: string | null;
  required_keys: string | string[];
  ttl_slot: unknown;
  status: string;
  last_checked_at: Date | string | null;
  confirmations: number;
}

function keyList(value: PaymentRow["required_keys"]): string[] {
  if (Array.isArray(value)) return value.map(String);
  return JSON.parse(value) as string[];
}

function chainFor(ctx: AppContext): Chain {
  return koiosChain({ network: ctx.config.network, token: ctx.config.koiosToken, fetch: ctx.fetch });
}

async function payment(ctx: AppContext, id: string) {
  const { rows } = await ctx.db.query<PaymentRow>("select * from order_payments where order_id = $1", [id]);
  return rows[0];
}

function shopOutput(txHex: string, shopAddress: string) {
  const outputs = CSL.FixedTransaction.from_hex(txHex).body().outputs();
  const matched = [];
  for (let i = 0; i < outputs.len(); i++) {
    const output = outputs.get(i);
    if (output.address().to_bech32(undefined) === shopAddress) matched.push(output);
  }
  if (matched.length !== 1) throw badRequest("Die Zahlung muss genau eine Ausgabe an den Shop enthalten.");
  const output = matched[0];
  return { lovelace: Number(output.amount().coin().to_str()), assets: valueAssets(output.amount()) };
}

/** Rejects any shop output whose assets are not exactly the quoted unit and amount. */
export function assertExactShopPayment(txHex: string, shopAddress: string, unit: string | null, amount: bigint): void {
  const shop = shopOutput(txHex, shopAddress);
  if (!unit) {
    if (shop.assets.size !== 0) throw badRequest("ADA-Zahlung darf keine anderen Token an den Shop senden.");
    if (BigInt(shop.lovelace) !== amount) throw badRequest("Der ADA-Betrag an den Shop stimmt nicht.");
    return;
  }
  if (shop.assets.size !== 1 || shop.assets.get(unit) !== amount) {
    throw badRequest("Die Token-Menge oder die Asset-ID an den Shop stimmt nicht. Falsche Token werden nicht akzeptiert.");
  }
}

function preview(o: OrderRow, p: PaymentRow): PaymentPreview {
  const shop = shopOutput(p.tx_hex, o.shop_address);
  return {
    txHex: p.tx_hex,
    txHash: p.tx_hash,
    shopAddress: o.shop_address,
    shopLovelace: shop.lovelace,
    assetAmount: o.asset_unit ? (shop.assets.get(o.asset_unit) ?? 0n).toString() : o.asset_amount,
    assetUnit: o.asset_unit,
    networkFeeLovelace: Number(CSL.FixedTransaction.from_hex(p.tx_hex).body().fee().to_str()),
    expiresAt: new Date(o.payment_deadline).toISOString(),
  };
}

function chainHttp(error: unknown): never {
  if (error instanceof HttpError) throw error;
  if (error instanceof ChainError) throw new HttpError(502, "chain_unavailable", error.message);
  throw badRequest(error instanceof Error ? error.message : String(error));
}

function expectedUnit(ctx: AppContext, order: OrderRow): void {
  if (order.payment_asset === "ada") {
    if (order.asset_unit) throw badRequest("ADA-Bestellung hat eine unerwartete Asset-ID.");
    return;
  }
  const token = tokenConfig(ctx, order.payment_asset);
  if (token.unit !== order.asset_unit || token.decimals !== Number(order.asset_decimals)) {
    throw badRequest("Die hinterlegte Asset-ID stimmt nicht mit der Shop-Konfiguration überein. Zahlung abgelehnt.");
  }
}

export async function preparePayment(ctx: AppContext, user: UserRow, id: string, input: z.infer<typeof paymentInput>) {
  try {
    return await ctx.db.transaction(async (tx) => {
      const order = await orderRow(tx, id, true);
      if (order.buyer_id !== user.id) throw forbidden("Nur der Käufer kann bezahlen.");
      if (order.status !== "awaiting_payment" || new Date(order.payment_deadline) <= ctx.now()) {
        throw conflict("Diese Bestellung kann nicht mehr bezahlt werden.");
      }
      expectedUnit(ctx, order);
      const existing = await tx.query<PaymentRow>("select * from order_payments where order_id = $1", [id]);
      if (existing.rows[0]) return preview(order, existing.rows[0]);

      const expected = networkId(ctx.config.network);
      const change = parseAddress(input.changeAddress);
      const owner = parseAddress(user.receive_address);
      if (
        !change?.paymentKeyHash ||
        change.networkId !== expected ||
        !owner ||
        (owner.stakeCredential ? !sameBytes(change.stakeCredential, owner.stakeCredential) : !sameBytes(change.bytes, owner.bytes))
      ) {
        throw badRequest("Wechselgeldadresse gehört nicht zur angemeldeten Wallet oder zum Netzwerk.");
      }

      const chain = chainFor(ctx);
      const params = await chain.protocolParams(true);
      const utxos = CSL.TransactionUnspentOutputs.new();
      const keys = new Map<string, string>();
      const seen = new Set<string>();
      const sources = new Map<string, Awaited<ReturnType<typeof chain.addressUtxos>>>();
      const tokenUnit = order.asset_unit;
      const tokenAmount = BigInt(order.asset_amount ?? "0");
      let tokenAvailable = 0n;

      for (const hex of input.utxos) {
        const utxo = CSL.TransactionUnspentOutput.from_hex(hex);
        const source = utxo.output();
        const address = parseAddress(source.address().to_bech32(undefined));
        if (
          !address?.paymentKeyHash ||
          address.networkId !== expected ||
          (owner.stakeCredential
            ? !sameBytes(address.stakeCredential, owner.stakeCredential)
            : !sameBytes(address.bytes, owner.bytes))
        ) {
          throw badRequest("Wallet-UTxO gehört nicht zum angemeldeten Käufer.");
        }
        const walletAssets = valueAssets(source.amount());
        if (walletAssets.size && !tokenUnit) continue;
        const bech32 = addressToBech32(address.bytes);
        if (!sources.has(bech32)) sources.set(bech32, await chain.addressUtxos(bech32));
        const hash = utxo.input().transaction_id().to_hex();
        const index = utxo.input().index();
        const key = `${hash}#${index}`;
        if (seen.has(key)) throw badRequest("Doppelter Wallet-UTxO.");
        seen.add(key);
        const onchain = sources.get(bech32)!.find((item) => item.txHash === hash && item.index === index);
        if (
          !onchain ||
          onchain.lovelace !== Number(source.amount().coin().to_str()) ||
          !sameAssets(
            walletAssets,
            new Map(Object.entries(onchain.assets ?? {}).map(([unit, quantity]) => [unit, BigInt(quantity)])),
          ) ||
          (walletAssets.size === 0 && onchain.hasAssets)
        ) {
          throw badRequest("Wallet-Guthaben hat sich geändert. Bitte erneut verbinden.");
        }
        keys.set(key, Buffer.from(address.paymentKeyHash).toString("hex"));
        if (tokenUnit) tokenAvailable += walletAssets.get(tokenUnit) ?? 0n;
        utxos.add(utxo);
      }

      if (!utxos.len()) {
        throw badRequest(tokenUnit ? "Keine verfügbaren UTxOs in der Wallet gefunden." : "Keine verfügbaren ADA-UTxOs ohne Tokens gefunden.");
      }
      if (tokenUnit && tokenAvailable < tokenAmount) throw badRequest("Nicht genug Token in der Wallet für diese Bestellung.");

      const ttl = slotAt(ctx.config.network, new Date(order.payment_deadline));
      const built = buildOrThrow(() => {
        const builder = txBuilder(params);
        const dataCost = CSL.DataCost.new_coins_per_byte(CSL.BigNum.from_str(String(params.coinsPerUtxoByte)));
        const minAda = (out: CSL.TransactionOutput) => BigInt(CSL.min_ada_for_output(out, dataCost).to_str());
        const shop = CSL.Address.from_bech32(order.shop_address);
        if (tokenUnit) {
          const draft = CSL.TransactionOutput.new(shop, tokenValue(0n, tokenUnit, tokenAmount));
          builder.add_output(CSL.TransactionOutput.new(shop, tokenValue(minAda(draft), tokenUnit, tokenAmount)));
        } else {
          const amount = tokenAmount;
          const output = CSL.TransactionOutput.new(shop, CSL.Value.new(CSL.BigNum.from_str(amount.toString())));
          if (amount < minAda(output)) {
            throw badRequest("Der ADA-Betrag unterschreitet das aktuelle Cardano-Mindest-ADA. Der Preis wird nicht erhöht.");
          }
          builder.add_output(output);
        }
        builder.add_inputs_from(
          utxos,
          tokenUnit ? CSL.CoinSelectionStrategyCIP2.LargestFirstMultiAsset : CSL.CoinSelectionStrategyCIP2.LargestFirst,
        );
        builder.set_ttl_bignum(CSL.BigNum.from_str(String(ttl)));
        builder.add_change_if_needed(CSL.Address.from_bytes(change.bytes));
        const result = finish(builder.build_tx());
        assertExactShopPayment(result.txHex, order.shop_address, tokenUnit, tokenAmount);
        return result;
      });

      const body = CSL.FixedTransaction.from_hex(built.txHex).body();
      const required: string[] = [];
      for (let i = 0; i < body.inputs().len(); i++) {
        const inputRef = body.inputs().get(i);
        const key = keys.get(`${inputRef.transaction_id().to_hex()}#${inputRef.index()}`);
        if (!key) throw badRequest("Unbekannter Transaktionseingang.");
        if (!required.includes(key)) required.push(key);
      }
      await tx.query(
        "insert into order_payments (order_id, tx_hash, tx_hex, required_keys, ttl_slot, status) values ($1, $2, $3, $4, $5, 'prepared')",
        [id, built.txHash, built.txHex, JSON.stringify(required), ttl],
      );
      return preview(order, {
        tx_hash: built.txHash,
        tx_hex: built.txHex,
        required_keys: JSON.stringify(required),
        ttl_slot: ttl,
        signed_tx_hex: null,
        status: "prepared",
        last_checked_at: null,
        confirmations: 0,
      });
    });
  } catch (error) {
    return chainHttp(error);
  }
}

export async function submitPayment(ctx: AppContext, user: UserRow, id: string, input: z.infer<typeof paymentSubmitInput>) {
  const hash = await ctx.db.transaction(async (tx) => {
    const order = await orderRow(tx, id, true);
    if (order.buyer_id !== user.id) throw forbidden();
    const { rows } = await tx.query<PaymentRow>("select * from order_payments where order_id = $1", [id]);
    const row = rows[0];
    if (!row || row.tx_hash !== input.txHash) throw badRequest("Die Signatur passt nicht zur vorbereiteten Zahlung.");
    if (order.status === "payment_pending" || ["paid", "shipped", "completed"].includes(order.status)) return row.tx_hash;
    if (order.status !== "awaiting_payment" || new Date(order.payment_deadline) <= ctx.now()) {
      throw conflict("Zahlungsfrist abgelaufen.");
    }
    expectedUnit(ctx, order);
    assertExactShopPayment(row.tx_hex, order.shop_address, order.asset_unit, BigInt(order.asset_amount ?? "0"));
    const fixed = CSL.FixedTransaction.from_hex(row.tx_hex);
    let witnesses: ReturnType<typeof validWitnesses>;
    try {
      witnesses = validWitnesses(fixed, input.witnessSet);
    } catch {
      throw badRequest("Ungültige Wallet-Signatur.");
    }
    const required = keyList(row.required_keys);
    if (!required.every((key) => witnesses.some((witness) => witness.keyHash === key))) {
      throw badRequest("Es fehlen gültige Signaturen der Käufer-Wallet.");
    }
    for (const witness of witnesses) if (required.includes(witness.keyHash)) fixed.add_vkey_witness(witness.witness);
    await tx.query("update order_payments set signed_tx_hex = $2, status = 'submitted' where order_id = $1", [id, fixed.to_hex()]);
    await tx.query("update orders set status = 'payment_pending', updated_at = $2 where id = $1", [id, ctx.now()]);
    return row.tx_hash;
  });
  await syncPayment(ctx, id, true);
  return { txHash: hash };
}

async function indexedTip(ctx: AppContext) {
  const base = ctx.config.network === "mainnet" ? "https://api.koios.rest/api/v1" : "https://preprod.koios.rest/api/v1";
  const response = await ctx.fetch(`${base}/tip`, {
    headers: ctx.config.koiosToken ? { authorization: `Bearer ${ctx.config.koiosToken}` } : {},
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ChainError("Blockchain-Status nicht erreichbar.");
  const rows = (await response.json()) as { abs_slot: number; block_time: number }[];
  const tip = rows[0];
  if (!tip || !Number.isSafeInteger(tip.abs_slot) || Math.abs(ctx.now().getTime() / 1000 - tip.block_time) > 120) {
    throw new ChainError("Blockchain-Index ist noch nicht aktuell.");
  }
  return tip.abs_slot;
}

async function applyConfirmations(ctx: AppContext, id: string, confirmations: number) {
  await ctx.db.transaction(async (tx) => {
    const order = await orderRow(tx, id, true);
    await tx.query(
      "update order_payments set confirmations = $2::int, status = case when $2::int >= $3::int then 'confirmed' else status end where order_id = $1",
      [id, confirmations, CONFIRMATIONS_REQUIRED],
    );
    if (confirmations >= CONFIRMATIONS_REQUIRED && ["awaiting_payment", "payment_pending"].includes(order.status)) {
      await tx.query("update orders set status = 'paid', updated_at = $2 where id = $1", [id, ctx.now()]);
      await recordFulfillment(tx, id, ctx.now());
    } else if (confirmations < CONFIRMATIONS_REQUIRED && order.status === "paid") {
      await tx.query("update orders set status = 'payment_pending', updated_at = $2 where id = $1", [id, ctx.now()]);
      await tx.query("update order_payments set status = 'submitted' where order_id = $1", [id]);
    }
  });
}

export async function syncPayment(ctx: AppContext, id: string, force = false) {
  const row = await payment(ctx, id);
  if (!row || !["prepared", "submitted", "confirmed"].includes(row.status)) return;
  if (!force && row.last_checked_at && ctx.now().getTime() - new Date(row.last_checked_at).getTime() < 15000) return;
  const chain = chainFor(ctx);
  try {
    const confirmations = await chain.confirmations(row.tx_hash);
    await ctx.db.query("update order_payments set last_checked_at = $2 where order_id = $1", [id, ctx.now()]);
    if (confirmations != null) {
      await applyConfirmations(ctx, id, confirmations);
      return;
    }
    if (row.signed_tx_hex && slotAt(ctx.config.network, ctx.now()) <= Number(row.ttl_slot)) {
      const returned = await chain.submit(Buffer.from(row.signed_tx_hex, "hex"));
      if (returned !== row.tx_hash) throw new ChainError("Unerwarteter Transaktionshash. Die Reservierung bleibt bestehen.");
      const afterSubmit = await chain.confirmations(row.tx_hash);
      if (afterSubmit != null) await applyConfirmations(ctx, id, afterSubmit);
      return;
    }
    if ((await indexedTip(ctx)) > Number(row.ttl_slot) + 300) {
      await ctx.db.transaction(async (tx) => {
        const order = await orderRow(tx, id, true);
        if (!["awaiting_payment", "payment_pending"].includes(order.status)) return;
        await tx.query("update order_payments set status = 'expired', confirmations = 0 where order_id = $1", [id]);
        await tx.query("update orders set status = 'expired', updated_at = $2 where id = $1", [id, ctx.now()]);
        await restoreStock(tx, id);
      });
    }
  } catch (error) {
    if (force) chainHttp(error);
    else console.warn("Payment reconciliation deferred", id);
  }
}

export async function checkOrder(ctx: AppContext, user: UserRow, id: string, admin: boolean) {
  const row = await orderRow(ctx.db, id);
  if (row.buyer_id !== user.id && !admin) throw forbidden();
  await syncPayment(ctx, id, true);
  return toOrder(ctx.db, await orderRow(ctx.db, id));
}

export async function reconcilePayments(ctx: AppContext) {
  const { rows } = await ctx.db.query<{ order_id: string }>(
    `select p.order_id from order_payments p
     join orders o on o.id = p.order_id
     where p.status in ('prepared', 'submitted') or (p.status = 'confirmed' and o.status = 'paid')
     order by p.last_checked_at nulls first
     limit 30`,
  );
  for (const row of rows) await syncPayment(ctx, row.order_id);
  return rows.length;
}
