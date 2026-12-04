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
 * USDR — not enabled by default. Two different registry entries use a similar name:
 * - Ticker USDR, Reed (https://reed.finance), subject
 *   d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd89455534452,
 *   asset name 55534452, decimals 6. Registry file mappings/d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd89455534452.json.
 *   Adastat showed a very small supply (about 1,010) and a handful of holders.
 * - Ticker USDRF / name USDrf, RealFi, subject
 *   7d9e4a0ee1a3f5d5ff8159ea91a83310cf2795ee7a87170c7aea05ae55534472
 *   (asset name hex 55534472 is "USDr", not "USDR").
 * The shop does not guess which one the owner sells against. Set PAYMENT_USDR_*
 * only after checking the policy in the registry and on an explorer.
 */

export const VERIFIED_NIGHT = {
  policyId: "0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa",
  assetNameHex: "4e49474854",
  unit: "0691b2fecca1ac4f53cb6dfb00b7013e561d1f34403b957cbb5af1fa4e49474854",
  decimals: 6,
  coingeckoId: "midnight-3",
} as const;

/** Registry candidate for ticker USDR. Present for documentation; not enabled unless configured. */
export const USDR_REGISTRY_CANDIDATE = {
  policyId: "d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd894",
  assetNameHex: "55534452",
  unit: "d464646b32c99f59061c2cb116fddee29d9af34f16fffce9cdccd89455534452",
  decimals: 6,
  note: "Reed USDR in the Cardano token registry. Disabled until PAYMENT_USDR_ENABLED=1.",
} as const;
