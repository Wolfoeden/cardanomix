import { z } from "zod";
import { CONFIRMATIONS_REQUIRED, QUOTE_TTL_MINUTES, type OrderStatus, type ShopOrder } from "../../shared/shop";
import type { PaymentAssetId } from "../../shared/payment-assets";
import { PAYMENT_ASSET_IDS } from "../../shared/payment-assets";
import { parseAddress } from "../cardano/address";
import { networkId } from "../config";
import { toIso, UUID_RE, type AppContext } from "../context";
import type { Queryable } from "../db";
import { badRequest, conflict, forbidden, HttpError, notFound } from "../http";
import { CHECKOUT_LIMIT, CHECKOUT_WINDOW_MS, rateLimit } from "../rate-limit";
import type { UserRow } from "../users";
import { quoteAsset } from "./quotes";

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const checkoutInput = z
  .object({
    paymentAsset: z.enum(PAYMENT_ASSET_IDS),
    items: z
      .array(
        z
          .object({
            variantId: z.string().regex(UUID_RE, "Ungültige Variante."),
            qty: z.number().int().min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    shipping: z
      .object({
        name: z.string().trim().min(2).max(80),
        line1: z.string().trim().min(2).max(120),
        line2: z.string().trim().max(120).default(""),
        postalCode: z.string().trim().min(2).max(12),
        city: z.string().trim().min(2).max(80),
        country: z.string().trim().length(2),
        email: z.string().trim().max(120).regex(emailRe, "Ungültige E-Mail."),
      })
      .strict(),
  })
  .strict();

export interface OrderRow {
  id: string;
  buyer_id: string;
  status: OrderStatus;
  payment_asset: PaymentAssetId;
  asset_amount: string | null;
  asset_unit: string | null;
  asset_decimals: number | null;
  asset_rate: string;
  goods_eur_cents: number;
  shipping_eur_cents: number;
  total_eur_cents: number;
  ship_name: string;
  ship_line1: string;
  ship_line2: string;
  ship_postal: string;
  ship_city: string;
  ship_country: string;
  ship_email: string;
  tracking_url: string | null;
  tracking_carrier: string | null;
  shop_address: string;
  payment_deadline: Date | string;
  fulfillment: ShopOrder["fulfillment"];
  created_at: Date | string;
  confirmations?: number;
  tx_hash?: string | null;
}

interface ItemRow {
  id: string;
  order_id: string;
  variant_id: string | null;
  title: string;
  size: string;
  color: string;
  qty: number;
  unit_eur_cents: number;
  pod_provider: string | null;
  pod_sku: string | null;
}

export async function orderRow(db: Queryable, id: string, lock = false): Promise<OrderRow> {
  if (!UUID_RE.test(id)) throw notFound();
  const { rows } = await db.query<OrderRow>(`select * from orders where id = $1${lock ? " for update" : ""}`, [id]);
  if (!rows[0]) throw notFound("Bestellung nicht gefunden.");
  return rows[0];
}

async function itemsOf(db: Queryable, ids: string[]): Promise<Map<string, ItemRow[]>> {
  const map = new Map<string, ItemRow[]>();
  if (ids.length === 0) return map;
  const { rows } = await db.query<ItemRow>("select * from order_items where order_id = any($1::uuid[]) order by title", [ids]);
  for (const row of rows) {
    const list = map.get(row.order_id) ?? [];
    list.push(row);
    map.set(row.order_id, list);
  }
  return map;
}

async function paymentMeta(db: Queryable, ids: string[]): Promise<Map<string, { confirmations: number; tx_hash: string | null }>> {
  const map = new Map<string, { confirmations: number; tx_hash: string | null }>();
  if (ids.length === 0) return map;
  const { rows } = await db.query<{ order_id: string; confirmations: number; tx_hash: string }>(
    "select order_id, confirmations, tx_hash from order_payments where order_id = any($1::uuid[])",
    [ids],
  );
  for (const row of rows) map.set(row.order_id, { confirmations: Number(row.confirmations), tx_hash: row.tx_hash });
  return map;
}

export async function toOrder(db: Queryable, row: OrderRow): Promise<ShopOrder> {
  const [items, payments] = await Promise.all([itemsOf(db, [row.id]), paymentMeta(db, [row.id])]);
  const payment = payments.get(row.id);
  return {
    id: row.id,
    status: row.status,
    paymentAsset: row.payment_asset,
    assetAmount: row.asset_amount,
    assetUnit: row.asset_unit,
    assetDecimals: row.asset_decimals == null ? null : Number(row.asset_decimals),
    assetRate: row.asset_rate,
    goodsEurCents: Number(row.goods_eur_cents),
    shippingEurCents: Number(row.shipping_eur_cents),
    totalEurCents: Number(row.total_eur_cents),
    shipping: {
      name: row.ship_name,
      line1: row.ship_line1,
      line2: row.ship_line2,
      postalCode: row.ship_postal,
      city: row.ship_city,
      country: row.ship_country,
      email: row.ship_email,
    },
    trackingUrl: row.tracking_url,
    trackingCarrier: row.tracking_carrier,
    shopAddress: row.shop_address,
    deadline: toIso(row.payment_deadline),
    fulfillment: row.fulfillment,
    confirmations: payment?.confirmations ?? 0,
    txHash: payment?.tx_hash ?? null,
    items: (items.get(row.id) ?? []).map((item) => ({
      id: item.id,
      variantId: item.variant_id,
      title: item.title,
      size: item.size,
      color: item.color,
      qty: Number(item.qty),
      unitEurCents: Number(item.unit_eur_cents),
      podProvider: item.pod_provider,
      podSku: item.pod_sku,
    })),
    createdAt: toIso(row.created_at),
  };
}

function requireShopAddress(ctx: AppContext): string {
  const address = ctx.config.shopAddress;
  if (!address) throw new HttpError(503, "not_configured", "Der Shop hat noch keine Empfangsadresse (SHOP_RECEIVE_ADDRESS).");
  const parsed = parseAddress(address);
  if (!parsed || parsed.networkId !== networkId(ctx.config.network)) {
    throw new HttpError(503, "not_configured", "Die Empfangsadresse passt nicht zum konfigurierten Cardano-Netz.");
  }
  return address;
}

export async function checkout(ctx: AppContext, user: UserRow, input: z.infer<typeof checkoutInput>, ip: string): Promise<ShopOrder> {
  await rateLimit(ctx, "checkout", `${user.id}:${ip}`, CHECKOUT_LIMIT, CHECKOUT_WINDOW_MS);
  const shopAddress = requireShopAddress(ctx);
  const country = input.shipping.country.toUpperCase();
  const merged = new Map<string, number>();
  for (const item of input.items) merged.set(item.variantId, (merged.get(item.variantId) ?? 0) + item.qty);

  const id = await ctx.db.transaction(async (tx) => {
    const { rows: rates } = await tx.query<{ eur_cents: number }>("select eur_cents from shipping_rates where country = $1", [country]);
    if (!rates[0]) throw badRequest("Versand derzeit nur in Länder mit hinterlegtem Tarif, zunächst die EU.");
    const lines: { variantId: string; qty: number; title: string; size: string; color: string; unit: number; podProvider: string | null; podSku: string | null }[] = [];
    for (const [variantId, qty] of merged) {
      const { rows } = await tx.query<{
        id: string;
        size: string;
        color: string;
        title: string;
        price_eur_cents: number;
        active: boolean;
        product_active: boolean;
        pod_provider: string | null;
        pod_sku: string | null;
      }>(
        `update variants v
           set stock = v.stock - $2
         from products p
         where v.id = $1 and v.product_id = p.id and v.active and p.active and v.stock >= $2
         returning v.id, v.size, v.color, p.title, p.price_eur_cents, v.active, p.active as product_active, p.pod_provider, p.pod_sku`,
        [variantId, qty],
      );
      const row = rows[0];
      if (!row) throw conflict("Eine Variante ist nicht mehr in der gewünschten Menge verfügbar.");
      lines.push({
        variantId,
        qty,
        title: row.title,
        size: row.size,
        color: row.color,
        unit: Number(row.price_eur_cents),
        podProvider: row.pod_provider,
        podSku: row.pod_sku,
      });
    }
    const goods = lines.reduce((sum, line) => sum + line.unit * line.qty, 0);
    const shipping = Number(rates[0].eur_cents);
    const total = goods + shipping;
    const quote = await quoteAsset(ctx, input.paymentAsset, total);
    if (quote.amount <= 0n) throw badRequest("Betrag zu klein für eine Zahlung.");
    const deadline = new Date(ctx.now().getTime() + QUOTE_TTL_MINUTES * 60_000);
    const { rows: created } = await tx.query<{ id: string }>(
      `insert into orders (
         buyer_id, status, payment_asset, asset_amount, asset_unit, asset_decimals, asset_rate,
         goods_eur_cents, shipping_eur_cents, total_eur_cents,
         ship_name, ship_line1, ship_line2, ship_postal, ship_city, ship_country, ship_email,
         shop_address, payment_deadline, updated_at
       ) values (
         $1, 'awaiting_payment', $2, $3, $4, $5, $6,
         $7, $8, $9,
         $10, $11, $12, $13, $14, $15, $16,
         $17, $18, $19
       ) returning id`,
      [
        user.id,
        input.paymentAsset,
        quote.amount.toString(),
        quote.unit,
        quote.decimals,
        quote.rate,
        goods,
        shipping,
        total,
        input.shipping.name,
        input.shipping.line1,
        input.shipping.line2,
        input.shipping.postalCode,
        input.shipping.city,
        country,
        input.shipping.email,
        shopAddress,
        deadline,
        ctx.now(),
      ],
    );
    for (const line of lines) {
      await tx.query(
        `insert into order_items (order_id, variant_id, title, size, color, qty, unit_eur_cents, pod_provider, pod_sku)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [created[0].id, line.variantId, line.title, line.size, line.color, line.qty, line.unit, line.podProvider, line.podSku],
      );
    }
    return created[0].id;
  });
  return toOrder(ctx.db, await orderRow(ctx.db, id));
}

export async function myOrders(ctx: AppContext, user: UserRow): Promise<ShopOrder[]> {
  const { rows } = await ctx.db.query<OrderRow>("select * from orders where buyer_id = $1 order by created_at desc limit 100", [user.id]);
  const orders: ShopOrder[] = [];
  for (const row of rows) orders.push(await toOrder(ctx.db, row));
  return orders;
}

export async function getOrderFor(ctx: AppContext, user: UserRow, id: string, admin: boolean): Promise<ShopOrder> {
  const row = await orderRow(ctx.db, id);
  if (row.buyer_id !== user.id && !admin) throw forbidden("Diese Bestellung gehört dir nicht.");
  return toOrder(ctx.db, row);
}

export async function listAllOrders(ctx: AppContext): Promise<ShopOrder[]> {
  const { rows } = await ctx.db.query<OrderRow>("select * from orders order by created_at desc limit 200");
  const orders: ShopOrder[] = [];
  for (const row of rows) orders.push(await toOrder(ctx.db, row));
  return orders;
}

export const shipInput = z
  .object({
    status: z.enum(["paid", "shipped", "completed", "cancelled"]).optional(),
    trackingUrl: z.string().trim().url().max(500).nullable().optional(),
    trackingCarrier: z.string().trim().max(80).nullable().optional(),
  })
  .strict();

export async function updateOrderAdmin(ctx: AppContext, id: string, input: z.infer<typeof shipInput>): Promise<ShopOrder> {
  const row = await orderRow(ctx.db, id);
  if (input.trackingUrl && !input.trackingUrl.startsWith("https://")) throw badRequest("Der Tracking-Link muss mit https:// beginnen.");
  let status = row.status;
  if (input.status) {
    const allowed: Record<string, OrderStatus[]> = {
      paid: ["shipped", "completed", "cancelled"],
      shipped: ["completed", "paid"],
      payment_pending: [],
      awaiting_payment: ["cancelled"],
      completed: [],
      expired: [],
      cancelled: [],
    };
    if (!allowed[row.status]?.includes(input.status)) throw conflict("Dieser Statuswechsel ist nicht möglich.");
    status = input.status;
  }
  await ctx.db.query(
    `update orders set status = $2, tracking_url = coalesce($3, tracking_url), tracking_carrier = coalesce($4, tracking_carrier), updated_at = $5 where id = $1`,
    [id, status, input.trackingUrl === undefined ? null : input.trackingUrl, input.trackingCarrier === undefined ? null : input.trackingCarrier, ctx.now()],
  );
  if (input.trackingUrl === null || input.trackingCarrier === null) {
    await ctx.db.query(
      "update orders set tracking_url = case when $2::bool then null else tracking_url end, tracking_carrier = case when $3::bool then null else tracking_carrier end where id = $1",
      [id, input.trackingUrl === null, input.trackingCarrier === null],
    );
  }
  if (status === "cancelled" && ["awaiting_payment", "paid"].includes(row.status)) {
    await restoreStock(ctx.db, id);
  }
  return toOrder(ctx.db, await orderRow(ctx.db, id));
}

async function restoreStock(db: Queryable, orderId: string): Promise<void> {
  const { rows } = await db.query<{ variant_id: string | null; qty: number }>(
    "select variant_id, qty from order_items where order_id = $1",
    [orderId],
  );
  for (const row of rows) {
    if (!row.variant_id) continue;
    await db.query("update variants set stock = stock + $2 where id = $1", [row.variant_id, Number(row.qty)]);
  }
}

export async function cancelOrder(ctx: AppContext, user: UserRow, id: string): Promise<ShopOrder> {
  await ctx.db.transaction(async (tx) => {
    const row = await orderRow(tx, id, true);
    if (row.buyer_id !== user.id) throw forbidden();
    if (row.status !== "awaiting_payment") throw conflict("Diese Bestellung kann nicht mehr abgebrochen werden.");
    const prepared = await tx.query("select 1 from order_payments where order_id = $1", [id]);
    if (prepared.rows[0]) throw conflict("Die Zahlung ist schon vorbereitet und bleibt reserviert, bis sie abläuft.");
    await tx.query("update orders set status = 'cancelled', updated_at = $2 where id = $1", [id, ctx.now()]);
    await restoreStock(tx, id);
  });
  return toOrder(ctx.db, await orderRow(ctx.db, id));
}

/** Gives stock back for unpaid orders whose deadline passed and that have no prepared transaction. */
export async function expireUnpaid(ctx: AppContext): Promise<number> {
  const { rows } = await ctx.db.query<{ id: string }>(
    `select o.id from orders o
     where o.status = 'awaiting_payment' and o.payment_deadline <= $1
       and not exists (select 1 from order_payments p where p.order_id = o.id)
     limit 50`,
    [ctx.now()],
  );
  for (const row of rows) {
    await ctx.db.transaction(async (tx) => {
      const current = await orderRow(tx, row.id, true);
      if (current.status !== "awaiting_payment" || new Date(current.payment_deadline) > ctx.now()) return;
      const prepared = await tx.query("select 1 from order_payments where order_id = $1", [row.id]);
      if (prepared.rows[0]) return;
      await tx.query("update orders set status = 'expired', updated_at = $2 where id = $1", [row.id, ctx.now()]);
      await restoreStock(tx, row.id);
    });
  }
  return rows.length;
}

export { restoreStock, CONFIRMATIONS_REQUIRED };
