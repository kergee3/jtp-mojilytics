// ファイルビューアー（docs/viewer-spec.md）のビルド。拡張機能（WXT）とは別にビルドし、拡張機能のパッケージには入れない。
// GitHub Pages のリポジトリのパス（/jtp-mojilytics/）の下に置くので、URL は相対にする（base: "./"）
import { defineConfig, type Plugin } from "vite";
import preact from "@preact/preset-vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pdfjsAssets } from "../scripts/pdfjs-assets";

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));

/**
 * pdf.js の Worker と日本語の CMap を、ビューアーと同じ出どころの pdf/ に置く（外部の CDN を使わない。viewer-spec 4.4）。
 * ビルドでは出力に加え、開発用のサーバー（viewer:dev）では node_modules から返す
 */
function pdfjsFiles(): Plugin {
  const assets = pdfjsAssets();
  return {
    name: "mojilytics-pdfjs-assets",
    configureServer(server) {
      const byPath = new Map(assets.map((a) => [`/${a.dest}`, a.src]));
      server.middlewares.use((req, res, next) => {
        const src = byPath.get((req.url ?? "").split("?")[0]!);
        if (!src) return next();
        res.setHeader("content-type", src.endsWith(".mjs") ? "text/javascript" : "application/octet-stream");
        res.end(readFileSync(src));
      });
    },
    generateBundle() {
      for (const { src, dest } of assets) this.emitFile({ type: "asset", fileName: dest, source: readFileSync(src) });
    },
  };
}

export default defineConfig({
  root,
  base: "./",
  plugins: [preact(), pdfjsFiles()],
  // アイコンは拡張機能と同じもの（public/icon/）を使う
  publicDir: `${repo}public`,
  resolve: { alias: { "@": repo } },
  build: { outDir: `${repo}.output/viewer`, emptyOutDir: true },
});
