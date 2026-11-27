import { defineConfig } from "@playwright/test";

// 事前に `wxt build --mode e2e` で .output/chrome-mv3-e2e を作る（npm run test:e2e が両方を実行する）
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  workers: 1,
  reporter: "list",
});
