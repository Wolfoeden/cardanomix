import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, ViteDevServer } from "vite";
import type { AppContext } from "../server/context.ts";

/**
 * Runs the API inside the Vite dev server with PGlite instead of Postgres.
 * CMX_DB=memory keeps the database in memory.
 * CMX_FAKE_PRICES=1 and CMX_FAKE_CHAIN=1 stand in for CoinGecko and the chain.
 */
export function devApiPlugin(): Plugin {
  let contextPromise: Promise<AppContext> | null = null;
  let ledger: import("./fake-ledger").FakeLedger | null = null;

  async function createContext(server: ViteDevServer): Promise<AppContext> {
    const { createPgliteDb } = (await server.ssrLoadModule("/dev/pglite.ts")) as typeof import("./pglite");
    const { fakePriceSource } = (await server.ssrLoadModule("/dev/fakes.ts")) as typeof import("./fakes");
    const { FakeLedger } = (await server.ssrLoadModule("/dev/fake-ledger.ts")) as typeof import("./fake-ledger");
    const { readConfig } = (await server.ssrLoadModule("/server/config.ts")) as typeof import("../server/config");
    const { createPriceSource } = (await server.ssrLoadModule("/server/prices.ts")) as typeof import("../server/prices");
    const { MemoryImageStore } = (await server.ssrLoadModule("/server/images.ts")) as typeof import("../server/images");

    const { db } = await createPgliteDb(process.env.CMX_DB === "memory" ? undefined : ".data/pglite");
    const config = readConfig((name) => process.env[name]);
    config.sessionSecret ??= "lokaler-entwicklungs-schluessel-nicht-produktiv";
    if (process.env.CMX_FAKE_CHAIN) ledger = new FakeLedger(config.network);
    if (ledger) ledger.confirmationCount = 10;
    return {
      db,
      config,
      prices: process.env.CMX_FAKE_PRICES ? fakePriceSource() : createPriceSource({ coingeckoKey: config.coingeckoKey }),
      images: new MemoryImageStore(),
      fetch: ledger ? ledger.fetch : fetch,
      now: () => new Date(),
    };
  }

  async function toRequest(req: IncomingMessage): Promise<Request> {
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
      else if (value != null) headers.set(name, value);
    }
    const method = req.method ?? "GET";
    let body: Uint8Array<ArrayBuffer> | undefined;
    if (method !== "GET" && method !== "HEAD") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      body = new Uint8Array(Buffer.concat(chunks));
    }
    return new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, { method, headers, body });
  }

  async function send(res: ServerResponse, response: Response): Promise<void> {
    res.statusCode = response.status;
    response.headers.forEach((value, name) => {
      if (name !== "set-cookie") res.setHeader(name, value);
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length > 0) res.setHeader("set-cookie", cookies);
    res.end(Buffer.from(await response.arrayBuffer()));
  }

  return {
    name: "cardanomix-dev-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const path = url.pathname;
        const handled = path.startsWith("/api/") || path.startsWith("/media/") || path === "/robots.txt" || path === "/sitemap.xml" || path.startsWith("/__dev/");
        if (!handled) return next();
        try {
          contextPromise ??= createContext(server);
          const ctx = await contextPromise;
          if (path === "/__dev/ledger/fund" && ledger && req.method === "POST") {
            const input = (await (await toRequest(req)).json()) as { address: string; lovelace: number; unit?: string; quantity?: string };
            const txHash = input.unit
              ? ledger.fundToken(input.address, input.lovelace, input.unit, BigInt(input.quantity ?? "0"))
              : ledger.fund(input.address, input.lovelace);
            await send(res, Response.json({ txHash }));
            return;
          }
          if (path === "/__dev/ledger/utxos" && ledger) {
            const address = url.searchParams.get("address") ?? "";
            const utxos = ledger.utxosAt(address);
            await send(
              res,
              Response.json({
                utxos: utxos.map((utxo) => utxo.outputHex),
                lovelace: utxos.reduce((sum, utxo) => sum + utxo.lovelace, 0),
                tokens: Object.fromEntries(
                  [...new Set(utxos.flatMap((utxo) => [...utxo.assets.keys()]))].map((unit) => [unit, ledger!.tokenBalance(address, unit).toString()]),
                ),
              }),
            );
            return;
          }
          const { createApp } = (await server.ssrLoadModule("/server/app.ts")) as typeof import("../server/app");
          await send(res, await createApp(ctx)(await toRequest(req)));
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
