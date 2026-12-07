import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";
import { readFileSync } from "node:fs";
import { licensesPage } from "./scripts/licenses-page";

export default defineConfig({
  hooks: {
    // ライセンス表記のページを拡張機能のパッケージに入れる（設定画面の「このデータについて」から開く）。
    // .txt のままでは文字コードが指定されず日本語が化けるので、charset を指定した HTML にする
    "build:publicAssets": (_wxt, files) => {
      const read = (file: string) => readFileSync(file, "utf8");
      files.push({ contents: licensesPage(read("THIRD_PARTY_NOTICES.md"), read("LICENSE")), relativeDest: "licenses.html" });
    },
  },
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: ({ mode }) => ({
    // Chrome のサイドパネルの見出しとストアのアイテム名に出る（2026-12-07 に「mojilytics」から変更。spec 9 章）
    name: "mojilytics - 文字種・漢字分類の分析",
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
