import { z } from "zod";
import { CONFIRMATIONS_REQUIRED, QUOTE_TTL_MINUTES } from "../shared/shop";
import { imprintComplete, networkId } from "./config";
import type { AppContext } from "./context";
import {
  createChallenge,
  login,
  loginSchema,
  openSession,
  revokeAllSessions,
  revokeSession,
  viewerFromRequest,
} from "./auth";
import { assertSameOrigin, badRequest, errorResponse, forbidden, HttpError, json, readJson, unauthorized } from "./http";
import { assertImageKey } from "./images";
import { clientIp } from "./rate-limit";
import { clearedSessionCookie, requestIsSecure, sessionCookie } from "./session";
import {
  addImage,
  addVariant,
  createProduct,
  getProductBySlug,
  listProducts,
  listShipping,
  productInput,
  shippingPatch,
  updateProduct,
  updateVariant,
  upsertShipping,
  variantInput,
  variantPatch,
} from "./shop/catalog";
import { cancelOrder, checkout, checkoutInput, expireUnpaid, getOrderFor, listAllOrders, myOrders, shipInput, updateOrderAdmin } from "./shop/orders";
import { checkOrder, paymentInput, paymentSubmitInput, preparePayment, submitPayment } from "./shop/payments";
import { listQuotes, paymentAssets } from "./shop/quotes";
import { isAdmin, toMe, type UserRow } from "./users";

type Params = Record<string, string>;

interface RouteArgs {
  request: Request;
  url: URL;
  params: Params;
  ctx: AppContext;
  viewer: () => Promise<UserRow | null>;
  requireViewer: () => Promise<UserRow>;
  sessionId: () => Promise<string | null>;
}

type Handler = (args: RouteArgs) => Promise<Response>;

interface Route {
  method: string;
  segments: string[];
  handler: Handler;
}

const routes: Route[] = [];

function route(method: string, path: string, handler: Handler) {
  routes.push({ method, segments: path.split("/").filter(Boolean), handler });
}

function matchPath(expected: string[], actual: string[]): Params | null {
  if (expected.length !== actual.length) return null;
  const params: Params = {};
  for (let i = 0; i < actual.length; i++) {
    const part = expected[i];
    if (part.startsWith(":")) {
      try {
        params[part.slice(1)] = decodeURIComponent(actual[i]);
      } catch {
        return null;
      }
    } else if (part !== actual[i]) return null;
  }
  return params;
}

function secureCookie(request: Request, token: string): string {
  return sessionCookie(token, requestIsSecure(request));
}

route("GET", "/api/health", async ({ ctx }) => {
  let database = false;
  try {
    await ctx.db.query("select 1 as ok");
    database = true;
  } catch {
    database = false;
  }
  return json(
    {
      ok: database,
      database,
      login: Boolean(ctx.config.sessionSecret),
      shopAddress: Boolean(ctx.config.shopAddress),
      network: ctx.config.network,
      payments: paymentAssets(ctx).map((asset) => asset.id),
    },
    { status: database ? 200 : 503 },
  );
});

route("GET", "/api/config", async ({ ctx }) =>
  json({
    network: ctx.config.network,
    networkId: networkId(ctx.config.network),
    paymentAssets: paymentAssets(ctx),
    shopConfigured: Boolean(ctx.config.shopAddress),
    imprint: ctx.config.imprint,
    imprintComplete: imprintComplete(ctx.config.imprint),
    analytics: ctx.config.analytics,
    quoteTtlMinutes: QUOTE_TTL_MINUTES,
    confirmationsRequired: CONFIRMATIONS_REQUIRED,
    publicOrigin: ctx.config.publicOrigin,
  }),
);

route("GET", "/api/prices", async ({ ctx }) => json(await ctx.prices.get()));

route("GET", "/api/shipping", async ({ ctx }) => json({ rates: await listShipping(ctx) }));

route("GET", "/api/quotes", async ({ ctx, url }) => {
  const eurCents = Number(url.searchParams.get("eurCents"));
  if (!Number.isInteger(eurCents) || eurCents <= 0 || eurCents > 100_000_000) throw badRequest("Ungültiger EUR-Betrag.");
  return json({ quotes: await listQuotes(ctx, eurCents) });
});

route("GET", "/api/products", async ({ ctx, url }) => {
  const collection = url.searchParams.get("collection") || undefined;
  return json({ products: await listProducts(ctx, collection) });
});

route("GET", "/api/products/:slug", async ({ ctx, params }) => json({ product: await getProductBySlug(ctx, params.slug) }));

route("GET", "/api/auth/challenge", async ({ ctx, request, url }) => {
  const host = request.headers.get("x-forwarded-host") || url.host;
  return json(await createChallenge(ctx, host, clientIp(request)));
});

route("POST", "/api/auth/login", async ({ ctx, request }) => {
  assertSameOrigin(request);
  const user = await login(ctx, await readJson(request, loginSchema));
  const token = await openSession(ctx, user.id);
  return json({ user: toMe(user, isAdmin(ctx, user.identity)) }, { headers: { "set-cookie": secureCookie(request, token) } });
});

route("POST", "/api/auth/logout", async ({ ctx, request, sessionId }) => {
  assertSameOrigin(request);
  const id = await sessionId();
  if (id) await revokeSession(ctx, id);
  return json({ ok: true }, { headers: { "set-cookie": clearedSessionCookie(requestIsSecure(request)) } });
});

route("POST", "/api/auth/logout-all", async ({ ctx, request, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await revokeAllSessions(ctx, user.id);
  return json({ ok: true }, { headers: { "set-cookie": clearedSessionCookie(requestIsSecure(request)) } });
});

route("GET", "/api/me", async ({ ctx, requireViewer }) => {
  const user = await requireViewer();
  return json({ user: toMe(user, isAdmin(ctx, user.identity)) });
});

route("POST", "/api/checkout", async ({ ctx, request, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  const order = await checkout(ctx, user, await readJson(request, checkoutInput), clientIp(request));
  return json({ order }, { status: 201 });
});

route("GET", "/api/orders", async ({ ctx, requireViewer }) => json({ orders: await myOrders(ctx, await requireViewer()) }));

route("GET", "/api/orders/:id", async ({ ctx, params, requireViewer }) => {
  const user = await requireViewer();
  return json({ order: await getOrderFor(ctx, user, params.id, isAdmin(ctx, user.identity)) });
});

route("POST", "/api/orders/:id/cancel", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  return json({ order: await cancelOrder(ctx, await requireViewer(), params.id) });
});

route("POST", "/api/orders/:id/payment-tx", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const preview = await preparePayment(ctx, await requireViewer(), params.id, await readJson(request, paymentInput));
  return json(preview);
});

route("POST", "/api/orders/:id/payment", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  return json(await submitPayment(ctx, await requireViewer(), params.id, await readJson(request, paymentSubmitInput)));
});

route("POST", "/api/orders/:id/check", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  return json({ order: await checkOrder(ctx, user, params.id, isAdmin(ctx, user.identity)) });
});

async function requireAdmin(ctx: AppContext, user: UserRow): Promise<void> {
  if (!isAdmin(ctx, user.identity)) throw forbidden("Nur die Shop-Wallet darf den Shop verwalten.");
}

route("GET", "/api/admin/products", async ({ ctx, requireViewer }) => {
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ products: await listProducts(ctx, undefined, true) });
});

route("POST", "/api/admin/products", async ({ ctx, request, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ product: await createProduct(ctx, await readJson(request, productInput)) }, { status: 201 });
});

route("PUT", "/api/admin/products/:id", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ product: await updateProduct(ctx, params.id, await readJson(request, productInput)) });
});

route("POST", "/api/admin/products/:id/variants", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ product: await addVariant(ctx, params.id, await readJson(request, variantInput)) }, { status: 201 });
});

route("PATCH", "/api/admin/variants/:id", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ product: await updateVariant(ctx, params.id, await readJson(request, variantPatch)) });
});

route("POST", "/api/admin/products/:id/images", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw badRequest("Erwarte ein Bild.");
  const bytes = new Uint8Array(await request.arrayBuffer());
  return json({ product: await addImage(ctx, user, params.id, bytes, clientIp(request)) }, { status: 201 });
});

route("GET", "/api/admin/orders", async ({ ctx, requireViewer }) => {
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ orders: await listAllOrders(ctx) });
});

route("PATCH", "/api/admin/orders/:id", async ({ ctx, request, params, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ order: await updateOrderAdmin(ctx, params.id, await readJson(request, shipInput)) });
});

route("PUT", "/api/admin/shipping", async ({ ctx, request, requireViewer }) => {
  assertSameOrigin(request);
  const user = await requireViewer();
  await requireAdmin(ctx, user);
  return json({ rates: await upsertShipping(ctx, await readJson(request, shippingPatch)) });
});

route("GET", "/robots.txt", async ({ ctx }) => {
  const body = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /kasse\nDisallow: /konto\nSitemap: ${ctx.config.publicOrigin}/sitemap.xml\n`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
});

route("GET", "/sitemap.xml", async ({ ctx }) => {
  await expireUnpaid(ctx);
  const products = await listProducts(ctx);
  const origin = ctx.config.publicOrigin;
  const urls = ["/", "/cardano", "/midnight", "/rechtliches", ...products.map((product) => `/produkt/${product.slug}`)];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((path) => `  <url><loc>${origin}${path}</loc></url>`)
    .join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=600" } });
});

export function createApp(ctx: AppContext): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/media/")) {
        const key = decodeURIComponent(url.pathname.slice("/media/".length));
        assertImageKey(key);
        const bytes = await ctx.images.get(key);
        if (!bytes) return new Response("Not found", { status: 404 });
        return new Response(Buffer.from(bytes), {
          headers: { "content-type": "image/webp", "cache-control": "public, max-age=86400" },
        });
      }
      const segments = url.pathname.split("/").filter(Boolean);
      let viewerPromise: Promise<{ user: UserRow; sessionId: string } | null> | null = null;
      const load = () => (viewerPromise ??= viewerFromRequest(ctx, request));
      for (const entry of routes) {
        if (entry.method !== request.method) continue;
        const params = matchPath(entry.segments, segments);
        if (!params) continue;
        return await entry.handler({
          request,
          url,
          params,
          ctx,
          viewer: async () => (await load())?.user ?? null,
          requireViewer: async () => {
            const found = await load();
            if (!found) throw unauthorized();
            return found.user;
          },
          sessionId: async () => (await load())?.sessionId ?? null,
        });
      }
      return json({ error: "Nicht gefunden.", code: "not_found" }, { status: 404 });
    } catch (error) {
      if (error instanceof HttpError) return errorResponse(error);
      if (error instanceof z.ZodError) return errorResponse(badRequest("Ungültige Eingabe."));
      console.error(error);
      return json({ error: "Unerwarteter Fehler.", code: "internal" }, { status: 500 });
    }
  };
}
