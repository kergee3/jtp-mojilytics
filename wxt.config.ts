import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";

export default defineConfig({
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
