// PDF のテキスト表示（docs/viewer-spec.md 4.4）。拡張機能のパネルと同じ pdf.js の取り出し（src/shared/pdf-read.ts）と
// 行のつなぎ直し（src/core/pdf-text.ts）を使い、パネルと同じ数になるようにする。
// ヘッダー・フッター・ページ番号は本文から分けて返す（ビューアーは本文の外に置く）

import { buildPdfText } from "@/src/core/pdf-text";
import { readPdfText } from "@/src/shared/pdf-read";

export { PdfReadError, PDF_MESSAGES } from "@/src/shared/pdf-read";

export interface PdfPageView {
  /** 本文の行（つなぎ直した後） */
  lines: string[];
  /** ヘッダー・フッター・ページ番号と見なした行 */
  headerFooter: string[];
}

export interface PdfView {
  /** PDF の文書情報の題名（なければ空） */
  title: string;
  pages: PdfPageView[];
  /** 本文に文字がない（画像だけの PDF など） */
  noText: boolean;
}

/** ファイルの中身が PDF か（拡張子のないファイル・拡張子の違うファイルのため。先頭の %PDF- で決める） */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => bytes[i] === b);
}

export const isPdfName = (name: string) => name.toLowerCase().endsWith(".pdf");

/** pdf.js の Worker と CMap は、ビューアーと同じ出どころの pdf/ にある（vite.config.ts） */
const assets = () => ({
  workerSrc: new URL("./pdf/pdf.worker.min.mjs", document.baseURI).href,
  cMapUrl: new URL("./pdf/cmaps/", document.baseURI).href,
});

/** PDF を読み、ページごとの本文とヘッダー・フッターにする。isCancelled が真になったら null を返す */
export async function loadPdf(
  bytes: Uint8Array,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PdfView | null> {
  // pdf.js は渡した ArrayBuffer を Worker に移す（元のバイト列は使えなくなる）。ビューアーは PDF のバイト列を後で使わないので、
  // 写さずに渡す（大きな PDF でメモリーを倍にしない）。バイト列が ArrayBuffer の一部のときだけ写す
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  const doc = await readPdfText((whole ? bytes : bytes.slice()).buffer as ArrayBuffer, assets(), onProgress, isCancelled);
  if (!doc) return null;
  const built = buildPdfText(doc.pages, { includeHeaderFooter: false });
  const pages = built.pageStarts.map((start, i) => {
    const end = i + 1 < built.pageStarts.length ? built.pageStarts[i + 1]! - 1 : built.text.length;
    return { lines: built.text.slice(start, end).split("\n").filter((l) => l.trim()), headerFooter: built.headerFooter[i] ?? [] };
  });
  return { title: doc.title, pages, noText: !built.text.trim() };
}
