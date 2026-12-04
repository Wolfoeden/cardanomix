import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const existing = await pool.query("select count(*)::int as n from products");
if (existing.rows[0].n > 0) {
  await pool.end();
  process.exit(0);
}

const products = [
  {
    slug: "cardano-hoodie",
    collection: "cardano",
    title: "Cardano Hoodie",
    description: "Schwerer Hoodie mit Cardano-Stick. Beispielprodukt für die lokale Installation.",
    price: 7900,
    variants: [
      ["black-s", "S", "Black", 8],
      ["black-m", "M", "Black", 8],
      ["black-l", "L", "Black", 4],
    ],
  },
  {
    slug: "midnight-cap",
    collection: "midnight",
    title: "Midnight Cap",
    description: "Kappe aus der Midnight-Kollektion. Beispielprodukt, kein Print-on-Demand-Auftrag.",
    price: 3200,
    pod: "gelato",
    sku: "CAP-NIGHT",
    variants: [["one", "", "Black", 12]],
  },
];

for (const product of products) {
  const inserted = await pool.query(
    `insert into products (slug, collection, title, description, price_eur_cents, active, pod_provider, pod_sku)
     values ($1, $2, $3, $4, $5, true, $6, $7) returning id`,
    [product.slug, product.collection, product.title, product.description, product.price, product.pod ?? null, product.sku ?? null],
  );
  for (const [sku, size, color, stock] of product.variants) {
    await pool.query(
      "insert into variants (product_id, sku, size, color, stock) values ($1, $2, $3, $4, $5)",
      [inserted.rows[0].id, sku, size, color, stock],
    );
  }
}
console.log("seeded demo products");
await pool.end();
