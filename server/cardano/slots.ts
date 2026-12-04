import type { CardanoNetwork } from "../../shared/types";

/** Slot-Zeitachse ab Shelley (1 Slot = 1 Sekunde). */
const SLOT_CONFIG: Record<CardanoNetwork, { zeroTime: number; zeroSlot: number }> = {
  mainnet: { zeroTime: 1_596_059_091_000, zeroSlot: 4_492_800 },
  preprod: { zeroTime: 1_655_769_600_000, zeroSlot: 86_400 },
};

export function slotAt(network: CardanoNetwork, date: Date): number {
  const config = SLOT_CONFIG[network];
  return Math.floor((date.getTime() - config.zeroTime) / 1000) + config.zeroSlot;
}
