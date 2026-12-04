/**
 * Mainnet asset identities checked against the Cardano Token Registry (CIP-26).
 * A payment is only built for a unit that matches the value configured at runtime,
 * and readConfig refuses a unit that does not match these records unless
 * PAYMENT_ALLOW_UNVERIFIED=1 is set outside production (tests only).
 *
 * NIGHT — Midnight utility token.
 * Subject 0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854
 * Policy 0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa
 * Asset name hex 4e49474854 ("NIGHT"), decimals 6, ticker NIGHT.
 * Source: https://github.com/cardano-foundation/cardano-token-registry/blob/master/mappings/0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854.json
 * Also listed by adastat and cardanoscan under that policy. CoinGecko id midnight-3
 * uses the same Cardano subject.
 *
 * USDr — RealFi stablecoin. The on-chain asset name hex 55534472 is "USDr".
 * The registry metadata calls the same subject USDrf / USDRF. Reed's token,
 * asset name hex 55534452 ("USDR"), is a different policy and is not accepted.
 * Policy 7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae
 * Subject 7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae55534472
 * Decimals 6.
 * Registry: https://github.com/cardano-foundation/cardano-token-registry/blob/master/mappings/7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae55534472.json
 * Cardanoscan: https://cardanoscan.io/token/7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae55534472
 */

export const VERIFIED_NIGHT = {
  policyId: "0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa",
  assetNameHex: "4e49474854",
  unit: "0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854",
  decimals: 6,
  coingeckoId: "midnight-3",
} as const;

/** RealFi USDr. On-chain asset name hex 55534472 decodes to "USDr". */
export const VERIFIED_USDR = {
  policyId: "7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae",
  assetNameHex: "55534472",
  unit: "7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae55534472",
  decimals: 6,
} as const;
