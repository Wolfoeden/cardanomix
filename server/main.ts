import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { Pool } from "pg";
import { createApp } from "./app";
import { readConfig } from "./config";
import type { AppContext } from "./context";
import { dbFromPool } from "./db";
import { DiskImageStore } from "./images";
import { createPriceSource } from "./prices";
import { securityHeaders } from "./security";
import { expireUnpaid } from "./shop/orders";
import { reconcilePayments } from "./shop/payments";

const root = path.resolve(process.env.STATIC_DIR || "dist/client");
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";

function contentType(file: string): string {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".svg")) return "image/svg+xml";
  if (file.endsWith(".webp")) return "image/webp";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".woff2")) return "font/woff2";
  if (file.endsWith(".json")) return "application/json";
  return "application/octet-stream";
}

async function toRequest(req: IncomingMessage): Promise<Request> {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value != null) headers.set(name, value);
  }
  const method = req.method ?? "GET";
  const proto = (headers.get("x-forwarded-proto") || "http").split(",")[0].trim();
  const hostHeader = headers.get("x-forwarded-host") || headers.get("host") || "localhost";
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const merged = Buffer.concat(chunks);
    const copy = new Uint8Array(merged.byteLength);
    copy.set(merged);
    body = copy;
  }
  return new Request(`${proto}://${hostHeader}${req.url}`, { method, headers, body });
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== "set-cookie") res.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length > 0) res.setHeader("set-cookie", cookies);
  const bytes = Buffer.from(await response.arrayBuffer());
  res.end(bytes);
}

function safeFile(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  if (decoded.includes("\0")) return null;
  const full = path.resolve(root, `.${decoded}`);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

function serveFile(res: ServerResponse, file: string, cache: string): void {
  const stat = statSync(file);
  res.statusCode = 200;
  res.setHeader("content-type", contentType(file));
  res.setHeader("content-length", stat.size);
  res.setHeader("cache-control", cache);
  const headers = securityHeaders(readConfig((name) => process.env[name]).analytics.src);
  headers.forEach((value, name) => res.setHeader(name, value));
  createReadStream(file).pipe(res);
}

export function buildContext(): AppContext {
  const config = readConfig((name) => process.env[name]);
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return {
    db: dbFromPool(pool),
    config,
    prices: createPriceSource({ coingeckoKey: config.coingeckoKey }),
    images: new DiskImageStore(config.uploadDir),
    fetch,
    now: () => new Date(),
  };
}

export function start(ctx: AppContext = buildContext()) {
  const app = createApp(ctx);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathName = url.pathname;
      const dynamic = pathName.startsWith("/api/") || pathName.startsWith("/media/") || pathName === "/robots.txt" || pathName === "/sitemap.xml";
      if (!dynamic && req.method === "GET") {
        const file = safeFile(pathName);
        if (file && existsSync(file) && statSync(file).isFile()) {
          const immutable = pathName.startsWith("/assets/");
          serveFile(res, file, immutable ? "public, max-age=31536000, immutable" : "public, max-age=300");
          return;
        }
        const index = path.join(root, "index.html");
        if (existsSync(index)) {
          serveFile(res, index, "no-cache");
          return;
        }
      }
      const response = await app(await toRequest(req));
      const headers = securityHeaders(ctx.config.analytics.src);
      headers.forEach((value, name) => {
        if (!response.headers.has(name)) response.headers.set(name, value);
      });
      await send(res, response);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end("Internal error");
      }
    }
  });
  const timer = setInterval(() => {
    void expireUnpaid(ctx).catch((error) => console.warn("expire", error));
    void reconcilePayments(ctx).catch((error) => console.warn("reconcile", error));
  }, 60_000);
  timer.unref?.();
  server.listen(port, host, () => {
    console.log(`CardanoMix listening on ${host}:${port}`);
  });
  return server;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isEntry) start();
