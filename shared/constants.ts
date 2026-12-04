export const FIATS = ["EUR", "USD", "CHF", "GBP"] as const;
export type Fiat = (typeof FIATS)[number];

export const FIAT_SYMBOL: Record<Fiat, string> = {
  EUR: "€",
  USD: "$",
  CHF: "CHF",
  GBP: "£",
};

export const LOVELACE_PER_ADA = 1_000_000;
