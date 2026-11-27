import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";
import { resolve } from "node:path";

export default defineConfig({
  hooks: {
    // ライセンス表記を拡張機能のパッケージに入れる（設定画面の「このデータについて」から開く）
    "build:publicAssets": (_wxt, files) => {
      files.push({ absoluteSrc: resolve("THIRD_PARTY_NOTICES.md"), relativeDest: "THIRD_PARTY_NOTICES.txt" });
      files.push({ absoluteSrc: resolve("LICENSE"), relativeDest: "LICENSE.txt" });
    },
  },
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: ({ mode }) => ({
    name: "jtp-mojilytics",
    description: "ページ内の文字種・漢字分類を分析し、Adobe-Japan1 異体字を選んでコピーできます",
    minimum_chrome_version: "120",
    permissions: ["sidePanel", "activeTab", "scripting", "storage", "clipboardWrite", "offscreen"],
    optional_host_permissions: ["<all_urls>"],
    // E2E テスト用のビルド（wxt build --mode e2e）だけ、アイコンのクリックなしで注入できるよう全サイトの権限を付ける
    ...(mode === "e2e" ? { host_permissions: ["<all_urls>"] } : {}),
    // ページ内の異体字ポップアップ（spec 8.2）。Content Script が iframe でページに重ねる
    web_accessible_resources: [{ resources: ["variant-popup.html"], matches: ["<all_urls>"] }],
    action: {
      default_title: "mojilytics を開く",
    },
  }),
});
