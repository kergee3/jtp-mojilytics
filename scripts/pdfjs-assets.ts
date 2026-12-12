// pdf.js の Worker と日本語の CMap の一覧。拡張機能（wxt.config.ts）とファイルビューアー（viewer/vite.config.ts）のビルドで、
// 自分のファイルとして置く（リモートのコードを読み込まない。ビューアーも外部の CDN を使わない）。
// CMap は Adobe-Japan1 と JIS・Shift_JIS・EUC-JP の文字コードのものだけ。中国語・韓国語のものは入れない（約 0.4MB 減る）

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const PDFJS_DIR = resolve("node_modules/pdfjs-dist");
const JAPANESE_CMAP = /^(?:Adobe-Japan1-|UniJIS|78|83pv|90|Add-|Ext-|EUC-|RKSJ-|NWP-|WP-Symbol|Hankaku|Hiragana|Katakana|Roman|H\.|V\.)[^/]*\.bcmap$/;

/** 置くファイル。dest は置き場所の pdf/ からの相対パス（pdf/pdf.worker.min.mjs・pdf/cmaps/<名前>） */
export function pdfjsAssets(): { src: string; dest: string }[] {
  return [
    { src: join(PDFJS_DIR, "build/pdf.worker.min.mjs"), dest: "pdf/pdf.worker.min.mjs" },
    ...readdirSync(join(PDFJS_DIR, "cmaps"))
      .filter((name) => JAPANESE_CMAP.test(name))
      .map((name) => ({ src: join(PDFJS_DIR, "cmaps", name), dest: `pdf/cmaps/${name}` })),
  ];
}

/**
 * 画像の復号に使う WebAssembly（JPEG 2000 は OpenJPEG、JBIG2 は PDFium のもの）。ビューアーが図を描くときだけ使うので、ビューアーにだけ置く
 * （拡張機能は PDF の文字を取り出すだけで、画像を描かない）。dest は pdf/wasm/<名前>
 */
export function pdfjsWasmAssets(): { src: string; dest: string }[] {
  return ["openjpeg.wasm", "jbig2.wasm"].map((name) => ({ src: join(PDFJS_DIR, "wasm", name), dest: `pdf/wasm/${name}` }));
}

/** OpenJPEG（openjpeg.wasm）のライセンスの全文: OpenJPEG の BSD 2-Clause License と、pdf.js の組み込み部分の BSD 2-Clause License */
export const openjpegLicenseText = () =>
  [readFileSync(join(PDFJS_DIR, "wasm/LICENSE_OPENJPEG"), "utf8").trim(), readFileSync(join(PDFJS_DIR, "wasm/LICENSE_PDFJS_OPENJPEG"), "utf8").trim()].join("\n\n");

/** PDFium の JBIG2 の復号（jbig2.wasm）のライセンスの全文: PDFium の BSD 3-Clause License・Apache License 2.0 と、pdf.js の組み込み部分の Apache License 2.0 */
export const jbig2LicenseText = () =>
  [readFileSync(join(PDFJS_DIR, "wasm/LICENSE_JBIG2"), "utf8").trim(), readFileSync(join(PDFJS_DIR, "wasm/LICENSE_PDFJS_JBIG2"), "utf8").trim()].join("\n\n");

/** pdf.js（pdfjs-dist）のライセンスの全文 */
export const pdfjsLicenseText = () => readFileSync(join(PDFJS_DIR, "LICENSE"), "utf8");

/** CMap のライセンスの全文。LICENSE は PostScript のコメント（%%Copyright:）の形なので、印を除いて本文にする */
export const cmapLicenseText = () =>
  readFileSync(join(PDFJS_DIR, "cmaps/LICENSE"), "utf8")
    .replace(/^%%Copyright: ?/gm, "")
    .replace(/^-+$/gm, "")
    .trim();
