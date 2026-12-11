import { defineConfig } from "wxt";
import preact from "@preact/preset-vite";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { licensesPage, type LicenseText } from "./scripts/licenses-page";

/** kuromoji.js の辞書（gzip 済みの 12 ファイル）。パッケージの dict/ に入れ、解析 Worker が fetch で読む（spec 9.8） */
const DICT_DIR = resolve("node_modules/@patdx/kuromoji/dict");

/**
 * PDF のテキストの取り出し（spec 3.6。2.1.0 から）。pdf.js の Worker と、日本語の CMap（Adobe-Japan1 と JIS・Shift_JIS・EUC-JP の
 * 文字コード）をパッケージの pdf/ に入れる。中国語・韓国語の CMap は入れない（約 0.4MB 減る）
 */
const PDFJS_DIR = resolve("node_modules/pdfjs-dist");
const JAPANESE_CMAP = /^(?:Adobe-Japan1-|UniJIS|78|83pv|90|Add-|Ext-|EUC-|RKSJ-|NWP-|WP-Symbol|Hankaku|Hiragana|Katakana|Roman|H\.|V\.)[^/]*\.bcmap$/;

/** 解析器とモデルの版（設定画面の「このデータについて」に表示する）。node_modules の package.json から読む */
const ANALYZER_VERSIONS = Object.fromEntries(
  ["@patdx/kuromoji", "wink-nlp", "wink-eng-lite-web-model", "pdfjs-dist"].map((name) => [
    name,
    (JSON.parse(readFileSync(resolve("node_modules", name, "package.json"), "utf8")) as { version: string }).version,
  ]),
);

const read = (file: string) => readFileSync(resolve(file), "utf8");

/**
 * 拡張機能に含めているソフトウェアのライセンスの全文（licenses.html に載せる）。
 * WXT はパッケージに LICENSE が入っていないので、この拡張機能の MIT License の本文に WXT の著作権表示を入れる
 */
function licenseTexts(): LicenseText[] {
  const mit = read("LICENSE").replace(/^Copyright \(c\).*$/m, "Copyright (c) Aaron Klinker");
  return [
    { name: "@patdx/kuromoji（kuromoji.js）— Apache License 2.0", text: read("node_modules/@patdx/kuromoji/LICENSE-2.0.txt") },
    { name: "winkNLP（wink-nlp）— MIT License", text: read("node_modules/wink-nlp/LICENSE") },
    { name: "wink-eng-lite-web-model — MIT License", text: read("node_modules/wink-eng-lite-web-model/LICENSE") },
    { name: "PDF.js（pdfjs-dist）— Apache License 2.0", text: read("node_modules/pdfjs-dist/LICENSE") },
    // CMap の LICENSE は PostScript のコメント（%%Copyright:）の形なので、印を除いて本文にする
    {
      name: "Adobe CMap（cmap-resources。pdfjs-dist に含まれるもの）— BSD 3-Clause License",
      text: read("node_modules/pdfjs-dist/cmaps/LICENSE").replace(/^%%Copyright: ?/gm, "").replace(/^-+$/gm, "").trim(),
    },
    { name: "Preact — MIT License", text: read("node_modules/preact/LICENSE") },
    { name: "WXT — MIT License", text: mit },
  ];
}

export default defineConfig({
  hooks: {
    "build:publicAssets": (_wxt, files) => {
      // ライセンス表記のページを拡張機能のパッケージに入れる（設定画面の「このデータについて」から開く）。
      // .txt のままでは文字コードが指定されず日本語が化けるので、charset を指定した HTML にする
      files.push({ contents: licensesPage(read("THIRD_PARTY_NOTICES.md"), read("LICENSE"), licenseTexts()), relativeDest: "licenses.html" });
      // 単語の解析の辞書（spec 9.8）
      for (const name of readdirSync(DICT_DIR)) {
        if (name.endsWith(".dat.gz")) files.push({ absoluteSrc: join(DICT_DIR, name), relativeDest: `dict/${name}` });
      }
      // PDF のテキストの取り出し（spec 3.6）。pdf.js の Worker と日本語の CMap
      files.push({ absoluteSrc: join(PDFJS_DIR, "build/pdf.worker.min.mjs"), relativeDest: "pdf/pdf.worker.min.mjs" });
      for (const name of readdirSync(join(PDFJS_DIR, "cmaps"))) {
        if (JAPANESE_CMAP.test(name)) files.push({ absoluteSrc: join(PDFJS_DIR, "cmaps", name), relativeDest: `pdf/cmaps/${name}` });
      }
    },
  },
  vite: () => ({
    plugins: [preact()],
    define: { __ANALYZER_VERSIONS__: JSON.stringify(ANALYZER_VERSIONS) },
  }),
  manifest: ({ mode }) => ({
    // Chrome のサイドパネルの見出しとストアのアイテム名に出る（1.3.0 で「mojilytics」から、2.0.0 で単語の分析を加えて変更。spec 18.1）
    name: "mojilytics - 文字・単語の分析",
    description: "ページや PDF の文字種・漢字分類と、日本語・英語の単語の出現頻度を分析します。異体字のコピー、フレーズ・共起語・ワードクラウドにも対応",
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
