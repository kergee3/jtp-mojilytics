/// <reference types="node" />
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// 単体テストの対象は DOM・拡張機能 API に依存しないコード（src/core, src/data）なので、WXT のプラグインは使わない
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
  },
});
