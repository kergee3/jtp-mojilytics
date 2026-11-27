import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";

export default defineConfig({
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: {
    name: "jtp-mojilytics",
    description: "ページ内の文字種・漢字分類を分析し、Adobe-Japan1 異体字を選んでコピーできます",
    minimum_chrome_version: "120",
    permissions: ["sidePanel", "activeTab", "scripting", "storage", "clipboardWrite", "offscreen"],
    optional_host_permissions: ["<all_urls>"],
    action: {
      default_title: "mojilytics を開く",
    },
  },
});
