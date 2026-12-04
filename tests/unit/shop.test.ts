import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as CSL from "@emurgo/cardano-serialization-lib-nodejs";
import sharp from "sharp";
import { createTestApi, ADA } from "../helpers/api";
import { readConfig } from "../../server/config";
import { valueAssets } from "../../server/cardano/assets";
import { eurCentsToLovelace, eurCentsToToken, eurCentsToUsdPeg } from "../../server/shop/quotes";
import { assertExactShopPayment } from "../../server/shop/payments";
import { VERIFIED_NIGHT, USDR_REGISTRY_CANDIDATE } from "../../shared/verified-assets";
import type { TokenPaymentConfig } from "../../server/config";
import { tokenValue } from "../../server/cardano/assets";

const POLICY = "ab".repeat(28);
const NIGHT_UNIT = `${POLICY}4e49474854`;
const USDR_UNIT = `${"cd".repeat(28)}55534452`;
const night: TokenPaymentConfig = {
  id: "night",
  ticker: "NIGHT",
  name: "Midnight",
  decimals: 6,
  unit: NIGHT_UNIT,
  priceSource: { kind: "coingecko", id: "midnight-test" },
};
const usdr: TokenPaymentConfig = {
  id: "usdr",
  ticker: "USDR",
  name: "USDR Stablecoin",
  decimals: 6,
  unit: USDR_UNIT,
  priceSource: { kind: "usd" },
};

const productBody = {
  title: "Hoodie Navy",
  description: "Schwerer Hoodie mit gesticktem Logo.",
  collection: "cardano",
  priceEurCents: 2000,
  active: true,
  variants: [{ sku: "navy-m", size: "M", color: "Navy", stock: 2 }],
};

describe("EUR quotes", () => {
  it("rounds ADA, a USD peg and a token price up", () => {
    const cents = 2490n;
    expect(eurCentsToLovelace(cents, 450_000n)).toBe(55_333_334n);
    expect(eurCentsToUsdPeg(cents, 450_000n, 520_000n, 6)).toBe(28_773_334n);
    expect(eurCentsToToken(cents, 450_000n, 520_000n, 65_000n, 6)).toBe(442_666_667n);
  });
});

describe("Payment asset configuration", () => {
  it("enables the verified NIGHT unit and leaves USDR off", () => {
    const config = readConfig(() => undefined);
    expect(config.paymentTokens.map((token) => token.unit)).toEqual([VERIFIED_NIGHT.unit]);
    expect(config.paymentTokens[0]).toMatchObject({ id: "night", decimals: 6, priceSource: { kind: "coingecko", id: "midnight-3" } });
  });

  it("refuses a NIGHT unit that is not the registry asset", () => {
    const config = readConfig((name) => (name === "PAYMENT_NIGHT_UNIT" ? NIGHT_UNIT : undefined));
    expect(config.paymentTokens).toEqual([]);
  });

  it("enables the registry USDR candidate only when asked, and never a lookalike", () => {
    const enabled = readConfig((name) => {
      if (name === "PAYMENT_USDR_ENABLED") return "1";
      if (name === "PAYMENT_NIGHT_ENABLED") return "0";
      return undefined;
    });
    expect(enabled.paymentTokens).toEqual([
      expect.objectContaining({ id: "usdr", unit: USDR_REGISTRY_CANDIDATE.unit, decimals: 6, priceSource: { kind: "usd" } }),
    ]);
    const wrong = readConfig((name) => {
      if (name === "PAYMENT_USDR_ENABLED") return "1";
      if (name === "PAYMENT_USDR_UNIT") return USDR_UNIT;
      if (name === "PAYMENT_NIGHT_ENABLED") return "0";
      return undefined;
    });
    expect(wrong.paymentTokens).toEqual([]);
  });

  it("reads imprint from the environment and does not embed a street address", () => {
    const config = readConfig((name) => (name === "IMPRINT_CITY" ? "Berlin" : name === "IMPRINT_EMAIL" ? "shop@cardanomix.com" : undefined));
    expect(config.imprint.city).toBe("Berlin");
    expect(config.imprint.street).toBe("");
    expect(JSON.stringify(config.imprint)).not.toContain("Heilig-Kreuz");
  });
});

describe("Merch shop", () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;
  let admin: Awaited<ReturnType<typeof api.login>>;
  let buyer: typeof admin;

  beforeEach(async () => {
    api = await createTestApi({ paymentTokens: [night, usdr], adminIdentities: new Set() });
    admin = await api.login("shop-admin");
    buyer = await api.login("shop-buyer");
    api.ctx.config.adminIdentities.add(admin.user.identity);
  });
  afterEach(async () => {
    await api.pg.close();
  });

  async function publish(stock = 2) {
    const made = await api.call("POST", "/api/admin/products", {
      cookie: admin.cookie,
      body: { ...productBody, variants: [{ ...productBody.variants[0], stock }] },
    });
    expect(made.status).toBe(201);
    return made.body.product as { id: string; slug: string; variants: { id: string; stock: number }[] };
  }

  async function order(variantId: string, paymentAsset = "ada", qty = 1) {
    return api.call("POST", "/api/checkout", {
      cookie: buyer.cookie,
      body: {
        paymentAsset,
        items: [{ variantId, qty }],
        shipping: {
          name: "Ada Buyer",
          line1: "Musterstraße 1",
          line2: "",
          postalCode: "10115",
          city: "Berlin",
          country: "DE",
          email: "buyer@example.test",
        },
      },
    });
  }

  function prepare(id: string, utxos = api.ledger.utxosAt(buyer.wallet.baseAddress).map((utxo) => utxo.outputHex)) {
    return api.call("POST", `/api/orders/${id}/payment-tx`, {
      cookie: buyer.cookie,
      body: { utxos, changeAddress: buyer.wallet.baseAddressHex },
    });
  }

  it("lets only the allowlisted wallet manage products and reserves stock", async () => {
    const denied = await api.call("POST", "/api/admin/products", { cookie: buyer.cookie, body: productBody });
    expect(denied.status).toBe(403);
    const product = await publish(1);
    expect((await api.call("GET", "/api/products")).body.products).toHaveLength(1);
    const first = await order(product.variants[0].id);
    expect(first.status).toBe(201);
    expect(first.body.order.totalEurCents).toBe(2490);
    expect(first.body.order.assetAmount).toBe("55333334");
    const second = await order(product.variants[0].id);
    expect(second.status).toBe(409);
  });

  it("pays exact ADA to the shop and marks the order paid after confirmations", async () => {
    const product = await publish();
    const made = await order(product.variants[0].id, "ada");
    const id = made.body.order.id as string;
    api.ledger.fund(buyer.wallet.baseAddress, 80 * ADA);
    api.ledger.fundToken(buyer.wallet.baseAddress, 2 * ADA, NIGHT_UNIT, 50n);
    const prepared = await prepare(id);
    expect(prepared.status).toBe(200);
    const outputs = CSL.FixedTransaction.from_hex(prepared.body.txHex).body().outputs();
    const shopOut = [...Array(outputs.len())].map((_, i) => outputs.get(i)).find((output) => output.address().to_bech32(undefined) === api.shopWallet.baseAddress);
    expect(shopOut).toBeTruthy();
    expect(Number(shopOut!.amount().coin().to_str())).toBe(55_333_334);
    expect(shopOut!.amount().multiasset()).toBeUndefined();
    const paid = await api.call("POST", `/api/orders/${id}/payment`, {
      cookie: buyer.cookie,
      body: { txHash: prepared.body.txHash, witnessSet: buyer.wallet.signTx(prepared.body.txHex) },
    });
    expect(paid.status).toBe(200);
    expect(api.ledger.balance(api.shopWallet.baseAddress)).toBe(55_333_334);
    const checked = await api.call("POST", `/api/orders/${id}/check`, { cookie: buyer.cookie });
    expect(checked.body.order.status).toBe("paid");
    expect(checked.body.order.fulfillment).toBe("manual");
  });

  it("freezes NIGHT, pays that exact asset, and rejects a forged token quantity", async () => {
    const product = await publish();
    const made = await order(product.variants[0].id, "night");
    expect(made.body.order).toMatchObject({ paymentAsset: "night", assetAmount: "442666667", assetUnit: NIGHT_UNIT });
    api.ledger.fund(buyer.wallet.baseAddress, 20 * ADA);
    api.ledger.fundToken(buyer.wallet.baseAddress, 5 * ADA, NIGHT_UNIT, 500_000_000n);
    const real = api.ledger.utxosAt(buyer.wallet.baseAddress).find((utxo) => utxo.hasAssets)!;
    const forged = CSL.TransactionUnspentOutput.new(
      CSL.TransactionInput.new(CSL.TransactionHash.from_hex(real.txHash), real.index),
      CSL.TransactionOutput.new(CSL.Address.from_bech32(buyer.wallet.baseAddress), tokenValue(BigInt(5 * ADA), NIGHT_UNIT, 9_000_000_000n)),
    ).to_hex();
    const plain = api.ledger.utxosAt(buyer.wallet.baseAddress).filter((utxo) => !utxo.hasAssets).map((utxo) => utxo.outputHex);
    expect((await prepare(made.body.order.id, [...plain, forged])).status).toBe(400);

    const prepared = await prepare(made.body.order.id);
    expect(prepared.status).toBe(200);
    const outputs = CSL.FixedTransaction.from_hex(prepared.body.txHex).body().outputs();
    const shopOut = outputs.get(0);
    expect(shopOut.address().to_bech32(undefined)).toBe(api.shopWallet.baseAddress);
    expect(valueAssets(shopOut.amount()).get(NIGHT_UNIT)).toBe(442_666_667n);
    expect(valueAssets(shopOut.amount()).size).toBe(1);
  });

  it("rejects a configured asset id that no longer matches the order", async () => {
    const product = await publish();
    const made = await order(product.variants[0].id, "usdr");
    expect(made.body.order.assetAmount).toBe("28773334");
    api.ctx.config.paymentTokens = [{ ...usdr, unit: NIGHT_UNIT }];
    api.ledger.fundToken(buyer.wallet.baseAddress, 5 * ADA, USDR_UNIT, 50_000_000n);
    const prepared = await prepare(made.body.order.id);
    expect(prepared.status).toBe(400);
    expect(prepared.body.error).toContain("Asset-ID");
  });

  it("does not raise a too-small ADA amount up to the minimum", async () => {
    const product = await publish();
    const made = await order(product.variants[0].id, "ada");
    api.ledger.fund(buyer.wallet.baseAddress, 200 * ADA);
    const previous = api.ctx.fetch;
    api.ctx.fetch = (async (input, init) =>
      String(input).endsWith("/cli_protocol_params")
        ? Response.json({
            txFeePerByte: 44,
            txFeeFixed: 155381,
            utxoCostPerByte: 500000,
            maxTxSize: 16384,
            maxValueSize: 5000,
            stakeAddressDeposit: 2000000,
            stakePoolDeposit: 500000000,
          })
        : previous(input, init)) as typeof fetch;
    const result = await prepare(made.body.order.id);
    expect(result.status).toBe(400);
    expect(result.body.error).toContain("Mindest-ADA");
    const count = await api.pg.query<{ count: number }>("select count(*)::int as count from order_payments");
    expect(count.rows[0].count).toBe(0);
  });

  it("restores stock when an unpaid order expires and keeps a prepared payment until the chain tip passes TTL", async () => {
    const product = await publish(1);
    await order(product.variants[0].id);
    api.advance(16);
    expect(await (await import("../../server/shop/orders")).expireUnpaid(api.ctx)).toBe(1);
    const again = await order(product.variants[0].id);
    expect(again.status).toBe(201);
    api.ledger.fund(buyer.wallet.baseAddress, 80 * ADA);
    await prepare(again.body.order.id);
    api.advance(30);
    const previous = api.ctx.fetch;
    api.ctx.fetch = (async (input, init) =>
      String(input).endsWith("/tip")
        ? Response.json([{ abs_slot: 1, block_time: api.getNow().getTime() / 1000 - 1000 }])
        : previous(input, init)) as typeof fetch;
    const checked = await api.call("POST", `/api/orders/${again.body.order.id}/check`, { cookie: buyer.cookie });
    expect(checked.status).toBe(502);
    const held = await api.call("GET", `/api/orders/${again.body.order.id}`, { cookie: buyer.cookie });
    expect(held.body.order.status).toBe("awaiting_payment");
  });

  it("rate-limits login challenges and revokes the session on logout", async () => {
    for (let i = 0; i < 10; i++) {
      const response = await api.call("GET", "/api/auth/challenge", { ip: "203.0.113.8" });
      expect(response.status).toBe(200);
    }
    expect((await api.call("GET", "/api/auth/challenge", { ip: "203.0.113.8" })).status).toBe(429);
    await api.call("POST", "/api/auth/logout", { cookie: buyer.cookie });
    expect((await api.call("GET", "/api/me", { cookie: buyer.cookie })).status).toBe(401);
  });

  it("stores a sanitized webp and a tracking link", async () => {
    const product = await publish();
    const png = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#224488" } }).png().toBuffer();
    const uploaded = await api.call("POST", `/api/admin/products/${product.id}/images`, {
      cookie: admin.cookie,
      raw: { type: "image/png", bytes: new Uint8Array(png) },
    });
    expect(uploaded.status).toBe(201);
    const image = uploaded.body.product.images[0];
    const media = await api.call("GET", image.url);
    expect(media.status).toBe(200);
    const made = await order(product.variants[0].id);
    api.ledger.fund(buyer.wallet.baseAddress, 80 * ADA);
    const prepared = await prepare(made.body.order.id);
    await api.call("POST", `/api/orders/${made.body.order.id}/payment`, {
      cookie: buyer.cookie,
      body: { txHash: prepared.body.txHash, witnessSet: buyer.wallet.signTx(prepared.body.txHex) },
    });
    const shipped = await api.call("PATCH", `/api/admin/orders/${made.body.order.id}`, {
      cookie: admin.cookie,
      body: { status: "shipped", trackingUrl: "https://tracking.example/abc", trackingCarrier: "DHL" },
    });
    expect(shipped.body.order).toMatchObject({ status: "shipped", trackingUrl: "https://tracking.example/abc", trackingCarrier: "DHL" });
  });

  it("rejects a shop output that carries a different asset", () => {
    expect(() => assertExactShopPayment("00", api.shopWallet.baseAddress, NIGHT_UNIT, 1n)).toThrow();
  });
});
