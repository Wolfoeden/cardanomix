import { randomUUID } from "node:crypto";
import { z } from "zod";
import { COLLECTIONS, type Product, type ShippingRate, type Variant } from "../../shared/shop";
import type { AppContext } from "../context";
import type { Queryable } from "../db";
import { badRequest, conflict, notFound } from "../http";
import { assertImageKey, sanitizeImage } from "../images";
import { UPLOAD_LIMIT, UPLOAD_WINDOW_MS, rateLimit } from "../rate-limit";
import type { UserRow } from "../users";

const slugRe = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const variantInput = z
  .object({
    sku: z.string().trim().min(1).max(40).optional(),
    size: z.string().trim().max(40).default(""),
    color: z.string().trim().max(40).default(""),
    stock: z.number().int().min(0).max(1_000_000),
    active: z.boolean().optional(),
  })
  .strict();

export const productInput = z
  .object({
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().min(1).max(4000),
    collection: z.enum(COLLECTIONS),
    priceEurCents: z.number().int().positive().max(100_000_000),
    active: z.boolean().optional(),
    podProvider: z.string().trim().max(40).nullable().optional(),
    podSku: z.string().trim().max(80).nullable().optional(),
    variants: z.array(variantInput).min(1).max(40).optional(),
  })
  .strict();

export const variantPatch = variantInput.partial().strict();

interface ProductRow {
  id: string;
  slug: string;
  collection: Product["collection"];
  title: string;
  description: string;
  price_eur_cents: number;
  active: boolean;
  pod_provider: string | null;
  pod_sku: string | null;
}

interface VariantRow {
  id: string;
  product_id: string;
  sku: string;
  size: string;
  color: string;
  stock: number;
  active: boolean;
}

interface ImageRow {
  id: string;
  product_id: string;
  storage_key: string;
  thumb_key: string;
  position: number;
}

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return base || "produkt";
}

async function loadImages(db: Queryable, ids: string[]): Promise<Map<string, ImageRow[]>> {
  const map = new Map<string, ImageRow[]>();
  if (ids.length === 0) return map;
  const { rows } = await db.query<ImageRow>(
    "select * from product_images where product_id = any($1::uuid[]) order by position, created_at",
    [ids],
  );
  for (const row of rows) {
    const list = map.get(row.product_id) ?? [];
    list.push(row);
    map.set(row.product_id, list);
  }
  return map;
}

async function loadVariants(db: Queryable, ids: string[]): Promise<Map<string, VariantRow[]>> {
  const map = new Map<string, VariantRow[]>();
  if (ids.length === 0) return map;
  const { rows } = await db.query<VariantRow>(
    "select * from variants where product_id = any($1::uuid[]) order by size, color, sku",
    [ids],
  );
  for (const row of rows) {
    const list = map.get(row.product_id) ?? [];
    list.push(row);
    map.set(row.product_id, list);
  }
  return map;
}

function toVariant(row: VariantRow): Variant {
  return {
    id: row.id,
    sku: row.sku,
    size: row.size,
    color: row.color,
    stock: Number(row.stock),
    active: row.active,
  };
}

function toProduct(row: ProductRow, variants: VariantRow[], images: ImageRow[], includeHidden: boolean): Product {
  return {
    id: row.id,
    slug: row.slug,
    collection: row.collection,
    title: row.title,
    description: row.description,
    priceEurCents: Number(row.price_eur_cents),
    active: row.active,
    podProvider: row.pod_provider,
    podSku: row.pod_sku,
    images: images.map((image) => ({
      id: image.id,
      url: `/media/${image.storage_key}`,
      thumbUrl: `/media/${image.thumb_key}`,
    })),
    variants: variants.filter((variant) => includeHidden || variant.active).map(toVariant),
  };
}

export async function listProducts(ctx: AppContext, collection?: string, includeHidden = false): Promise<Product[]> {
  const params: unknown[] = [];
  const where = ["true"];
  if (!includeHidden) where.push("active");
  if (collection) {
    if (!COLLECTIONS.includes(collection as Product["collection"])) throw badRequest("Unbekannte Kollektion.");
    params.push(collection);
    where.push(`collection = $${params.length}`);
  }
  const { rows } = await ctx.db.query<ProductRow>(
    `select * from products where ${where.join(" and ")} order by created_at desc`,
    params,
  );
  const ids = rows.map((row) => row.id);
  const [variants, images] = await Promise.all([loadVariants(ctx.db, ids), loadImages(ctx.db, ids)]);
  return rows.map((row) => toProduct(row, variants.get(row.id) ?? [], images.get(row.id) ?? [], includeHidden));
}

export async function getProductBySlug(ctx: AppContext, slug: string, includeHidden = false): Promise<Product> {
  const { rows } = await ctx.db.query<ProductRow>("select * from products where slug = $1", [slug]);
  const row = rows[0];
  if (!row || (!includeHidden && !row.active)) throw notFound("Produkt nicht gefunden.");
  const [variants, images] = await Promise.all([loadVariants(ctx.db, [row.id]), loadImages(ctx.db, [row.id])]);
  return toProduct(row, variants.get(row.id) ?? [], images.get(row.id) ?? [], includeHidden);
}

async function uniqueSlug(db: Queryable, title: string): Promise<string> {
  const base = slugify(title);
  for (let i = 0; i < 5; i++) {
    const slug = i === 0 ? base : `${base}-${randomUUID().slice(0, 6)}`;
    if (!slugRe.test(slug)) continue;
    const { rows } = await db.query("select 1 from products where slug = $1", [slug]);
    if (!rows[0]) return slug;
  }
  return `${base}-${randomUUID().slice(0, 8)}`;
}

export async function createProduct(ctx: AppContext, input: z.infer<typeof productInput>): Promise<Product> {
  const variants = input.variants ?? [{ sku: "std", size: "", color: "", stock: 0 }];
  const id = await ctx.db.transaction(async (tx) => {
    const slug = await uniqueSlug(tx, input.title);
    const { rows } = await tx.query<{ id: string }>(
      `insert into products (slug, collection, title, description, price_eur_cents, active, pod_provider, pod_sku)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [
        slug,
        input.collection,
        input.title,
        input.description,
        input.priceEurCents,
        input.active ?? false,
        input.podProvider || null,
        input.podSku || null,
      ],
    );
    const productId = rows[0].id;
    let n = 1;
    for (const variant of variants) {
      const sku = variant.sku || `v${n}`;
      n += 1;
      await tx.query(
        `insert into variants (product_id, sku, size, color, stock, active) values ($1, $2, $3, $4, $5, $6)`,
        [productId, sku, variant.size, variant.color, variant.stock, variant.active ?? true],
      );
    }
    return productId;
  });
  const { rows } = await ctx.db.query<ProductRow>("select * from products where id = $1", [id]);
  return (await getProductBySlug(ctx, rows[0].slug, true));
}

export async function updateProduct(ctx: AppContext, id: string, input: z.infer<typeof productInput>): Promise<Product> {
  const { rows } = await ctx.db.query<ProductRow>(
    `update products set title = $2, description = $3, collection = $4, price_eur_cents = $5,
       active = coalesce($6, active), pod_provider = $7, pod_sku = $8, updated_at = $9
     where id = $1 returning slug`,
    [
      id,
      input.title,
      input.description,
      input.collection,
      input.priceEurCents,
      input.active ?? null,
      input.podProvider || null,
      input.podSku || null,
      ctx.now(),
    ],
  );
  if (!rows[0]) throw notFound("Produkt nicht gefunden.");
  return getProductBySlug(ctx, rows[0].slug, true);
}

export async function addVariant(ctx: AppContext, productId: string, input: z.infer<typeof variantInput>): Promise<Product> {
  const sku = input.sku || `v-${randomUUID().slice(0, 8)}`;
  try {
    const { rows } = await ctx.db.query(
      `insert into variants (product_id, sku, size, color, stock, active)
       select id, $2, $3, $4, $5, $6 from products where id = $1 returning product_id`,
      [productId, sku, input.size, input.color, input.stock, input.active ?? true],
    );
    if (!rows[0]) throw notFound("Produkt nicht gefunden.");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "23505") {
      throw conflict("Diese SKU gibt es in dem Produkt schon.");
    }
    throw error;
  }
  const { rows } = await ctx.db.query<ProductRow>("select slug from products where id = $1", [productId]);
  return getProductBySlug(ctx, rows[0].slug, true);
}

export async function updateVariant(ctx: AppContext, variantId: string, input: z.infer<typeof variantPatch>): Promise<Product> {
  const { rows } = await ctx.db.query<{ product_id: string }>("select product_id from variants where id = $1", [variantId]);
  if (!rows[0]) throw notFound("Variante nicht gefunden.");
  const sets: string[] = [];
  const params: unknown[] = [variantId];
  const set = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };
  if (input.sku != null) set("sku", input.sku);
  if (input.size != null) set("size", input.size);
  if (input.color != null) set("color", input.color);
  if (input.stock != null) set("stock", input.stock);
  if (input.active != null) set("active", input.active);
  if (sets.length === 0) throw badRequest("Nichts zu ändern.");
  await ctx.db.query(`update variants set ${sets.join(", ")} where id = $1`, params);
  const product = await ctx.db.query<ProductRow>("select slug from products where id = $1", [rows[0].product_id]);
  return getProductBySlug(ctx, product.rows[0].slug, true);
}

export async function addImage(ctx: AppContext, user: UserRow, productId: string, bytes: Uint8Array, ip: string): Promise<Product> {
  await rateLimit(ctx, "upload", `${user.id}:${ip}`, UPLOAD_LIMIT, UPLOAD_WINDOW_MS);
  const { rows } = await ctx.db.query<{ id: string; slug: string }>("select id, slug from products where id = $1", [productId]);
  if (!rows[0]) throw notFound("Produkt nicht gefunden.");
  const count = await ctx.db.query<{ n: string }>("select count(*)::text as n from product_images where product_id = $1", [productId]);
  if (Number(count.rows[0]?.n ?? 0) >= 8) throw badRequest("Höchstens acht Bilder pro Produkt.");
  const { large, thumb } = await sanitizeImage(bytes);
  const imageId = randomUUID();
  const storageKey = `products/${productId}/${imageId}.webp`;
  const thumbKey = `products/${productId}/${imageId}-thumb.webp`;
  assertImageKey(storageKey);
  assertImageKey(thumbKey);
  await ctx.images.put(storageKey, large);
  await ctx.images.put(thumbKey, thumb);
  const position = Number(count.rows[0]?.n ?? 0);
  await ctx.db.query(
    "insert into product_images (id, product_id, storage_key, thumb_key, position) values ($1, $2, $3, $4, $5)",
    [imageId, productId, storageKey, thumbKey, position],
  );
  return getProductBySlug(ctx, rows[0].slug, true);
}

export async function listShipping(ctx: AppContext): Promise<ShippingRate[]> {
  const { rows } = await ctx.db.query<{ country: string; name: string; eur_cents: number }>(
    "select country, name, eur_cents from shipping_rates order by name",
  );
  return rows.map((row) => ({ country: row.country, name: row.name, eurCents: Number(row.eur_cents) }));
}

export const shippingPatch = z
  .object({
    country: z.string().trim().length(2),
    name: z.string().trim().min(2).max(80),
    eurCents: z.number().int().min(0).max(100_000_000),
  })
  .strict();

export async function upsertShipping(ctx: AppContext, input: z.infer<typeof shippingPatch>): Promise<ShippingRate[]> {
  const country = input.country.toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw badRequest("Ländercode muss aus zwei Buchstaben bestehen.");
  await ctx.db.query(
    `insert into shipping_rates (country, name, eur_cents, eu)
     values ($1, $2, $3, true)
     on conflict (country) do update set name = excluded.name, eur_cents = excluded.eur_cents`,
    [country, input.name, input.eurCents],
  );
  return listShipping(ctx);
}
