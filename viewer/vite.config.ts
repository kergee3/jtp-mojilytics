// ファイルビューアー（docs/viewer-spec.md）のビルド。拡張機能（WXT）とは別にビルドし、拡張機能のパッケージには入れない。
// GitHub Pages のリポジトリのパス（/jtp-mojilytics/）の下に置くので、URL は相対にする（base: "./"）
import { defineConfig, type Plugin } from "vite";
import preact from "@preact/preset-vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cmapLicenseText, jbig2LicenseText, openjpegLicenseText, pdfjsAssets, pdfjsLicenseText, pdfjsWasmAssets } from "../scripts/pdfjs-assets.ts";
import { licensesPage } from "../scripts/licenses-page.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));

/**
 * pdf.js の Worker と日本語の CMap、図を描くときの画像の復号（WebAssembly）を、ビューアーと同じ出どころの pdf/ に置く
 * （外部の CDN を使わない。viewer-spec 4.4）。ビルドでは出力に加え、開発用のサーバー（viewer:dev）では node_modules から返す
 */
function pdfjsFiles(): Plugin {
  const assets = [...pdfjsAssets(), ...pdfjsWasmAssets()];
  return {
    name: "mojilytics-pdfjs-assets",
    configureServer(server) {
      const byPath = new Map(assets.map((a) => [`/${a.dest}`, a.src]));
      server.middlewares.use((req, res, next) => {
        const src = byPath.get((req.url ?? "").split("?")[0]!);
        if (!src) return next();
        res.setHeader("content-type", src.endsWith(".mjs") ? "text/javascript" : src.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
        res.end(readFileSync(src));
      });
    },
    generateBundle() {
      for (const { src, dest } of assets) this.emitFile({ type: "asset", fileName: dest, source: readFileSync(src) });
    },
  };
}

const read = (file: string) => readFileSync(`${repo}${file}`, "utf8");

/**
 * ライセンス表記のページ（licenses.html）。viewer/NOTICES.md と、含めているソフトウェアのライセンスの全文、
 * このビューアーのライセンス（リポジトリの MIT License）を 1 ページにする（拡張機能の licenses.html と同じ部品）
 */
function licensesHtml(): string {
  return licensesPage(
    read("viewer/NOTICES.md"),
    read("LICENSE"),
    [
      { name: "PDF.js（pdfjs-dist）— Apache License 2.0", text: pdfjsLicenseText() },
      { name: "Adobe CMap（cmap-resources。pdfjs-dist に含まれるもの）— BSD 3-Clause License", text: cmapLicenseText() },
      { name: "OpenJPEG（pdfjs-dist の openjpeg.wasm）— BSD 2-Clause License", text: openjpegLicenseText() },
      { name: "PDFium の JBIG2 の復号（pdfjs-dist の jbig2.wasm）— BSD 3-Clause License・Apache License 2.0", text: jbig2LicenseText() },
      { name: "marked — MIT License（Markdown.pl の BSD License を含む）", text: read("node_modules/marked/LICENSE") },
      { name: "DOMPurify — Apache License 2.0（Mozilla Public License 2.0 との選択）", text: read("node_modules/dompurify/LICENSE") },
      { name: "fflate — MIT License", text: read("node_modules/fflate/LICENSE") },
      { name: "Preact — MIT License", text: read("node_modules/preact/LICENSE") },
    ],
    { title: "mojilytics ビューアーのライセンス表記", notices: "ビューアーに含めているソフトウェア", license: "このビューアーのライセンス（MIT License）" },
  );
}

function licensesFile(): Plugin {
  return {
    name: "mojilytics-viewer-licenses",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? "").split("?")[0] !== "/licenses.html") return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(licensesHtml());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "licenses.html", source: licensesHtml() });
    },
  };
}

export default defineConfig({
  root,
  base: "./",
  plugins: [preact(), pdfjsFiles(), licensesFile()],
  // アイコンは拡張機能と同じもの（public/icon/）を使う
  publicDir: `${repo}public`,
  resolve: { alias: { "@": repo } },
  build: { outDir: `${repo}.output/viewer`, emptyOutDir: true },
});
