import { MemoryImageStore } from "../../server/images";
import { createApp } from "../../server/app";
import type { AppConfig } from "../../server/config";
import type { AppContext } from "../../server/context";
import { createPgliteDb } from "../../dev/pglite";
import { fakePriceSource } from "../../dev/fakes";
import { FakeLedger } from "../../dev/fake-ledger";
import { createTestWallet, utf8ToHex, type TestWallet } from "./wallet";

export const ORIGIN = "https://shop.example.test";
export const ADA = 1_000_000;

const shopWallet = createTestWallet("shop-receive");

export async function createTestApi(overrides: Partial<AppConfig> = {}) {
  const { db, pg } = await createPgliteDb();
  let now = new Date("2026-10-01T12:00:00Z");
  const ledger = new FakeLedger("mainnet", () => now);
  ledger.confirmationCount = 10;
  const ctx: AppContext = {
    db,
    config: {
      sessionSecret: "test-secret-test-secret-test-secret-123",
      network: "mainnet",
      adminIdentities: new Set(),
      shopAddress: shopWallet.baseAddress,
      publicOrigin: ORIGIN,
      paymentTokens: [],
      imprint: {
        name: "",
        street: "",
        postalCode: "",
        city: "",
        country: "Deutschland",
        email: "",
        phone: "",
        register: "",
      },
      analytics: { domain: null, src: null },
      uploadDir: "data/uploads",
      ...overrides,
    },
    prices: fakePriceSource(),
    images: new MemoryImageStore(),
    fetch: ledger.fetch,
    now: () => now,
  };
  const handle = createApp(ctx);

  async function call<T = any>(
    method: string,
    path: string,
    options: { body?: unknown; cookie?: string; origin?: string | null; ip?: string; raw?: { type: string; bytes: Uint8Array } } = {},
  ): Promise<{ status: number; body: T; setCookie: string | null }> {
    const headers = new Headers({ host: new URL(ORIGIN).host });
    if (options.cookie) headers.set("cookie", options.cookie);
    if (options.ip) headers.set("x-forwarded-for", options.ip);
    if (method !== "GET" && options.origin !== null) headers.set("origin", options.origin ?? ORIGIN);
    let body: Uint8Array<ArrayBuffer> | string | undefined;
    if (options.raw) {
      headers.set("content-type", options.raw.type);
      const copy = new Uint8Array(options.raw.bytes.byteLength);
      copy.set(options.raw.bytes);
      body = copy;
    } else if (options.body !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(options.body);
    }
    const response = await handle(new Request(`${ORIGIN}${path}`, { method, headers, body }));
    const text = await response.text();
    let parsed: T = null as T;
    if (text) {
      try {
        parsed = JSON.parse(text) as T;
      } catch {
        parsed = text as T;
      }
    }
    return { status: response.status, body: parsed, setCookie: response.headers.get("set-cookie") };
  }

  async function login(seed: string, wallet: TestWallet = createTestWallet(seed)) {
    const challenge = await call<{ nonce: string; message: string }>("GET", "/api/auth/challenge", { ip: seed });
    const signed = wallet.signData(wallet.rewardAddressHex, utf8ToHex(challenge.body.message));
    const result = await call("POST", "/api/auth/login", {
      ip: seed,
      body: { nonce: challenge.body.nonce, ...signed, receiveAddress: wallet.baseAddressHex },
    });
    if (result.status !== 200) throw new Error(`Login fehlgeschlagen: ${JSON.stringify(result.body)}`);
    const cookie = result.setCookie!.split(";")[0];
    return { cookie, user: result.body.user, wallet };
  }

  return {
    ctx,
    pg,
    ledger,
    shopWallet,
    call,
    login,
    setNow: (date: Date) => {
      now = date;
    },
    getNow: () => now,
    advance: (minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
    },
  };
}
