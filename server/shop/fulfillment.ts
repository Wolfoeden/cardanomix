import type { Queryable } from "../db";

/**
 * Print-on-demand hook. A future Gelato or Printful adapter would implement
 * `dispatchPaidOrder` and perform the provider call. The built-in path only
 * records that a paid order is waiting; it never contacts a provider.
 */
export async function recordFulfillment(db: Queryable, orderId: string, now: Date): Promise<void> {
  const { rows } = await db.query<{ pod: boolean }>(
    `select exists(
       select 1 from order_items where order_id = $1 and pod_provider is not null and pod_provider <> ''
     ) as pod`,
    [orderId],
  );
  const fulfillment = rows[0]?.pod ? "pod_pending" : "manual";
  await db.query("update orders set fulfillment = $2, updated_at = $3 where id = $1", [orderId, fulfillment, now]);
}
