import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../../dev/pglite";

describe("Shop migration", () => {
  it("creates products, EU shipping and the payment tables", async () => {
    const pg = await PGlite.create();
    await runMigrations(pg);
    const tables = await pg.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' order by tablename",
    );
    const names = tables.rows.map((row) => row.tablename);
    expect(names).toEqual(expect.arrayContaining(["products", "variants", "orders", "order_payments", "sessions", "shipping_rates"]));
    const de = await pg.query<{ eur_cents: number }>("select eur_cents from shipping_rates where country = 'DE'");
    expect(de.rows[0].eur_cents).toBe(490);
    const index = await pg.query("select indexname from pg_indexes where indexname = 'orders_status_idx'");
    expect(index.rows).toHaveLength(1);
    await pg.close();
  });
});
