# CardanoMix

Shop for official Cardano merch and Midnight merch. The owner is the only seller. Buyers pay with ADA, NIGHT or USDR straight to the shop address. There is no card payment and no custodian.

Prices are in EUR. At checkout the server converts the total, including EU shipping, into the chosen asset and freezes the amount, the asset id and the rate for 15 minutes. The buyer signs a transaction the server built. After ten confirmations the order is paid. Shipping status and a tracking link are set in the admin area by a wallet listed in `ADMIN_STAKE_ADDRESSES`.

## Payments

| Asset | Default | Identity |
| --- | --- | --- |
| ADA | always on | native |
| NIGHT | on | policy `0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa`, name hex `4e49474854`, 6 decimals |
| USDR | off | see below |

NIGHT is the Midnight utility token. The unit and decimals come from the Cardano token registry file [mappings/0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854.json](https://github.com/cardano-foundation/cardano-token-registry/blob/master/mappings/0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854.json). The same subject is listed on [adastat](https://adastat.net/tokens/0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854) and [CardanoScan](https://cardanoscan.io/tokenPolicy/0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa). The EUR quote uses CoinGecko id `midnight-3`, which publishes that Cardano subject. A different unit in the environment is ignored, so a wrong id is not accepted as NIGHT.

USDR is disabled on purpose. The registry has two similar assets:

- Ticker **USDR**, Reed (`https://reed.finance`), subject `d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd89455534452`, asset name hex `55534452`, decimals 6. File [mappings/d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd89455534452.json](https://github.com/cardano-foundation/cardano-token-registry/blob/master/mappings/d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd89455534452.json). Public explorers showed a very small supply.
- Ticker **USDRF** / name USDrf, RealFi, subject `7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae55534472`. The asset name hex `55534472` is the string `USDr`, not `USDR`.

TODO: pick the asset you actually want, check the policy on the registry and on an explorer, then set `PAYMENT_USDR_ENABLED=1` together with `PAYMENT_USDR_UNIT`, `PAYMENT_USDR_DECIMALS=6` and `PAYMENT_USDR_PRICE=usd`. Until then USDR cannot be selected. If the configured unit does not match the verified candidate, the token stays off.

A payment output to the shop must contain exactly the frozen asset and amount. Extra tokens are not treated as payment. The server does not hold keys and does not take a platform fee.

A chain payment does not prove delivery. Paid, shipped and completed are separate states.

Print-on-demand is a hook only. Set `pod_provider` and `pod_sku` on a product (for example `gelato`). After payment the order is marked `pod_pending`. Nothing is sent to a provider.

## Run locally

Node.js 22 or newer.

```bash
npm ci
npm run dev
```

The dev server uses PGlite under `.data/pglite`. For a throwaway database and fake prices and chain:

```bash
CMX_DB=memory CMX_FAKE_PRICES=1 CMX_FAKE_CHAIN=1 npm run dev
```

`npm run check` runs the TypeScript check, the unit tests and the production build.

The whole stack against Postgres:

```bash
docker compose up --build
```

Open `http://localhost:8080`. Demo products are seeded. Checkout stays disabled until `SHOP_RECEIVE_ADDRESS` is set. The compose file defaults to preprod and a local session secret. Do not use that secret on a public host.

## Layout

- `src/pages`: catalog, cart, checkout, order, admin.
- `server/shop`: stock, quotes, non-custodial payments, image sanitizing.
- `server/main.ts`: one Node server for the API, images and the built frontend.
- `migrations`: SQL applied by `npm run migrate` or the container entrypoint.
- `DEPLOY.md`: fresh Ubuntu VPS on IONOS.

Imprint fields come from `IMPRINT_*`. They are empty until you fill them. Analytics stays off until `PLAUSIBLE_DOMAIN` is set.
