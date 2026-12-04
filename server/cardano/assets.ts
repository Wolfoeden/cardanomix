import * as CSL from "@emurgo/cardano-serialization-lib-nodejs";

/** Native Tokens eines Werts als Map "Policy-ID + Asset-Name (hex)" → Menge. */
export function valueAssets(value: CSL.Value): Map<string, bigint> {
  const result = new Map<string, bigint>();
  const multiasset = value.multiasset();
  if (!multiasset) return result;
  const policies = multiasset.keys();
  for (let i = 0; i < policies.len(); i++) {
    const policy = policies.get(i);
    const assets = multiasset.get(policy)!;
    const names = assets.keys();
    for (let j = 0; j < names.len(); j++) {
      const name = names.get(j);
      const unit = policy.to_hex() + Buffer.from(name.name()).toString("hex");
      const quantity = BigInt(assets.get(name)!.to_str());
      if (quantity > 0n) result.set(unit, (result.get(unit) ?? 0n) + quantity);
    }
  }
  return result;
}

/** Wert mit genau einem Token und der angegebenen ADA-Menge. */
export function tokenValue(lovelace: bigint, unit: string, quantity: bigint): CSL.Value {
  const policy = CSL.ScriptHash.from_hex(unit.slice(0, 56));
  const name = CSL.AssetName.new(Buffer.from(unit.slice(56), "hex"));
  const assets = CSL.Assets.new();
  assets.insert(name, CSL.BigNum.from_str(quantity.toString()));
  const multiasset = CSL.MultiAsset.new();
  multiasset.insert(policy, assets);
  const value = CSL.Value.new(CSL.BigNum.from_str(lovelace.toString()));
  value.set_multiasset(multiasset);
  return value;
}

export function sameAssets(a: Map<string, bigint>, b: Map<string, bigint>): boolean {
  if (a.size !== b.size) return false;
  for (const [unit, quantity] of a) if (b.get(unit) !== quantity) return false;
  return true;
}
