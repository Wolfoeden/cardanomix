import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as CSL from "@emurgo/cardano-serialization-lib-nodejs";
import { createTestApi, ADA } from "../helpers/api";
import { DEFAULT_FEE_ADDRESS } from "../../shared/marketplace";
import { readConfig, type TokenPaymentConfig } from "../../server/config";
import { tokenValue, valueAssets } from "../../server/cardano/assets";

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
const listing = {
  title: "Hoodie / Navy",
  description: "Schwerer Hoodie aus Bio-Baumwolle mit gesticktem Logo.",
  category: "clothing",
  type: "goods",
  priceAda: "20",
  shippingAda: "2",
  delivery: "shipping",
  condition: "Neu",
  location: "Berlin",
  terms: "Versand innerhalb Deutschlands.",
  serviceScope: "",
  deliveryDays: 3,
};

describe("Konfiguration der Zahlungsmittel", () => {
  it("schaltet Token nur mit vollständiger Asset-ID, Nachkommastellen und Kursquelle frei", () => {
    const env: Record<string, string> = {
      PAYMENT_NIGHT_UNIT: `${POLICY}.4e49474854`,
      PAYMENT_NIGHT_DECIMALS: "6",
      PAYMENT_NIGHT_PRICE: "coingecko:midnight-3",
      PAYMENT_USDR_UNIT: "kein-hex",
      PAYMENT_USDR_DECIMALS: "6",
      PAYMENT_USDR_PRICE: "usd",
    };
    const config = readConfig((name) => env[name]);
    expect(config.paymentTokens).toEqual([
      { id: "night", ticker: "NIGHT", name: "Midnight", decimals: 6, unit: NIGHT_UNIT, priceSource: { kind: "coingecko", id: "midnight-3" } },
    ]);
    expect(readConfig(() => undefined).paymentTokens).toEqual([]);
    expect(readConfig(() => undefined).openMarketplace).toBe(false);
  });
});

describe("Shop-Modus und Token-Zahlung", () => {
  let api: Awaited<ReturnType<typeof createTestApi>>,
    seller: Awaited<ReturnType<typeof api.login>>,
    buyer: typeof seller;
  beforeEach(async () => {
    api = await createTestApi({ openMarketplace: false, paymentTokens: [night, usdr] });
    seller = await api.login("token-seller");
    buyer = await api.login("token-buyer");
    api.ctx.config.sellerIdentities.add(seller.wallet.rewardAddress);
  });
  afterEach(async () => {
    await api.pg.close();
  });

  async function publish() {
    const made = await api.call("POST", "/api/listings", { cookie: seller.cookie, body: listing });
    expect(made.status).toBe(201);
    const id = made.body.listing.id;
    expect((await api.call("PATCH", `/api/listings/${id}`, { cookie: seller.cookie, body: { status: "active" } })).status).toBe(200);
    return id as string;
  }
  async function order(id: string, paymentAsset: string) {
    return api.call("POST", `/api/listings/${id}/orders`, {
      cookie: buyer.cookie,
      body: { deliveryDetails: "Test Buyer, Teststraße 1, 12345 Berlin", paymentAsset },
    });
  }
  const prepare = (id: string, utxos = api.ledger.utxosAt(buyer.wallet.baseAddress).map((u) => u.outputHex)) =>
    api.call("POST", `/api/orders/${id}/payment-tx`, {
      cookie: buyer.cookie,
      body: { utxos, changeAddress: buyer.wallet.baseAddressHex },
    });

  it("lässt nur Shop-Wallets Produkte einstellen", async () => {
    const denied = await api.call("POST", "/api/listings", { cookie: buyer.cookie, body: listing });
    expect(denied.status).toBe(403);
    expect((await api.call("GET", "/api/me", { cookie: buyer.cookie })).body.user.canSell).toBe(false);
    expect((await api.call("GET", "/api/me", { cookie: seller.cookie })).body.user.canSell).toBe(true);
    await publish();
  });

  it("friert die NIGHT-Menge beim Bestellen ein und zahlt Token plus Mindest-ADA an den Shop", async () => {
    const config = await api.call("GET", "/api/config");
    expect(config.body.paymentAssets.map((a: { id: string }) => a.id)).toEqual(["ada", "night", "usdr"]);
    const quotes = await api.call("GET", "/api/payment-quotes?lovelace=22000000");
    // 22 ADA × 0,52 USD ÷ 0,065 USD = 176 NIGHT; USDR fest 1 USD → 11,44 USDR
    expect(quotes.body.quotes.map((q: { amount: string }) => q.amount)).toEqual(["22000000", "176000000", "11440000"]);

    const made = await order(await publish(), "night");
    expect(made.status).toBe(201);
    const o = made.body.order;
    expect(o).toMatchObject({ paymentAsset: "night", assetAmount: "176000000", assetUnit: NIGHT_UNIT, assetDecimals: 6 });
    expect(o.assetRate).toContain("1 NIGHT = 0.065 USD");

    api.ledger.fund(buyer.wallet.baseAddress, 30 * ADA);
    api.ledger.fundToken(buyer.wallet.baseAddress, 2 * ADA, NIGHT_UNIT, 200_000_000n);
    const p = (await prepare(o.id)).body;
    expect(p.sellerAssetAmount).toBe("176000000");
    expect(p.assetUnit).toBe(NIGHT_UNIT);
    const outputs = CSL.FixedTransaction.from_hex(p.txHex).body().outputs();
    const sellerOut = outputs.get(0);
    expect(sellerOut.address().to_bech32(undefined)).toBe(seller.wallet.baseAddress);
    expect(valueAssets(sellerOut.amount()).get(NIGHT_UNIT)).toBe(176_000_000n);
    expect(Number(sellerOut.amount().coin().to_str())).toBe(p.sellerLovelace);
    expect(p.sellerLovelace).toBeLessThan(2 * ADA);
    expect(Number(outputs.get(1).amount().coin().to_str())).toBe(ADA);
    expect(outputs.get(1).address().to_bech32(undefined)).toBe(DEFAULT_FEE_ADDRESS);

    const paid = await api.call("POST", `/api/orders/${o.id}/payment`, {
      cookie: buyer.cookie,
      body: { txHash: p.txHash, witnessSet: buyer.wallet.signTx(p.txHex) },
    });
    expect(paid.status).toBe(200);
    expect(api.ledger.tokenBalance(seller.wallet.baseAddress, NIGHT_UNIT)).toBe(176_000_000n);
    expect(api.ledger.tokenBalance(buyer.wallet.baseAddress, NIGHT_UNIT)).toBe(24_000_000n);
    expect(api.ledger.balance(DEFAULT_FEE_ADDRESS)).toBe(ADA);
    await api.call("POST", `/api/orders/${o.id}/check`, { cookie: buyer.cookie });
    expect((await api.call("GET", `/api/orders/${o.id}`, { cookie: buyer.cookie })).body.order.status).toBe("paid");
  });

  it("rechnet USDR fest zum USD-Kurs von ADA um", async () => {
    const made = await order(await publish(), "usdr");
    expect(made.body.order.assetAmount).toBe("11440000");
  });

  it("lehnt zu wenig Token, gefälschte Token-UTxOs und nicht aktivierte Token ab", async () => {
    const id = await publish();
    const o = (await order(id, "night")).body.order;
    api.ledger.fund(buyer.wallet.baseAddress, 30 * ADA);
    api.ledger.fundToken(buyer.wallet.baseAddress, 2 * ADA, NIGHT_UNIT, 100_000_000n);
    const short = await prepare(o.id);
    expect(short.status).toBe(400);
    expect(short.body.error).toContain("Nicht genug Token");

    // Wallet behauptet mehr NIGHT, als auf der Chain liegen.
    const real = api.ledger.utxosAt(buyer.wallet.baseAddress).find((u) => u.hasAssets)!;
    const forged = CSL.TransactionUnspentOutput.new(
      CSL.TransactionInput.new(CSL.TransactionHash.from_hex(real.txHash), real.index),
      CSL.TransactionOutput.new(
        CSL.Address.from_bech32(buyer.wallet.baseAddress),
        tokenValue(BigInt(2 * ADA), NIGHT_UNIT, 500_000_000n),
      ),
    ).to_hex();
    const others = api.ledger.utxosAt(buyer.wallet.baseAddress).filter((u) => !u.hasAssets).map((u) => u.outputHex);
    expect((await prepare(o.id, [...others, forged])).status).toBe(400);

    api.ctx.config.paymentTokens = [night];
    await api.call("POST", `/api/orders/${o.id}/action`, { cookie: buyer.cookie, body: { action: "cancel" } });
    expect((await order(id, "usdr")).status).toBe(400);
  });

  it("bezahlt ADA-Bestellungen weiter ohne Token-UTxOs anzurühren", async () => {
    const o = (await order(await publish(), "ada")).body.order;
    expect(o).toMatchObject({ paymentAsset: "ada", assetAmount: null });
    api.ledger.fund(buyer.wallet.baseAddress, 30 * ADA);
    api.ledger.fundToken(buyer.wallet.baseAddress, 2 * ADA, NIGHT_UNIT, 100_000_000n);
    const p = (await prepare(o.id)).body;
    expect(p.sellerLovelace).toBe(22 * ADA);
    expect(p.sellerAssetAmount).toBeNull();
    const body = CSL.FixedTransaction.from_hex(p.txHex).body();
    for (let i = 0; i < body.outputs().len(); i++) expect(body.outputs().get(i).amount().multiasset()).toBeUndefined();
  });

  it("verweigert Token-Bestellungen ohne aktuellen Kurs", async () => {
    api.ctx.prices.tokenUsdMicro = async () => null;
    const made = await order(await publish(), "night");
    expect(made.status).toBe(503);
    const quotes = await api.call("GET", "/api/payment-quotes?lovelace=22000000");
    expect(quotes.body.quotes[1].amount).toBeNull();
  });
});
