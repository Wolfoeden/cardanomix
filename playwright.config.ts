import { defineConfig, devices } from "@playwright/test";
import { createTestWallet } from "./tests/helpers/wallet.ts";

const PORT = 5174;
const E2E_NIGHT_UNIT = `${"ab".repeat(28)}4e49474854`;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "retain-on-failure",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/api/config`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      CMX_DB: "memory",
      CMX_FAKE_PRICES: "1",
      CMX_FAKE_CHAIN: "1",
      CMX_FAKE_STORAGE: "1",
      ADMIN_STAKE_ADDRESSES: createTestWallet("e2e-admin").rewardAddress,
      SHOP_SELLER_STAKE_ADDRESSES: createTestWallet("market-e2e-seller").rewardAddress,
      // Test-Token als NIGHT; Kurs kommt aus den festen Testkursen (0,065 USD).
      PAYMENT_NIGHT_UNIT: E2E_NIGHT_UNIT,
      PAYMENT_NIGHT_DECIMALS: "6",
      PAYMENT_NIGHT_PRICE: "coingecko:midnight-test",
    },
  },
});
