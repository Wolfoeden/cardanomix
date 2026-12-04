import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString });
await pool.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz default now())");
const files = (await readdir("migrations")).filter((name) => name.endsWith(".sql")).sort();
for (const name of files) {
  const done = await pool.query("select 1 from schema_migrations where name = $1", [name]);
  if (done.rowCount) continue;
  const sql = await readFile(`migrations/${name}`, "utf8");
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(sql);
    await client.query("insert into schema_migrations (name) values ($1)", [name]);
    await client.query("commit");
    console.log(`applied ${name}`);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
await pool.end();
