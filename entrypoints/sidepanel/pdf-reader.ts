// サイドパネルでの PDF のテキストの取り出し（spec 3.6。2.1.0 から）。取り出しの本体は src/shared/pdf-read.ts（ビューアーと共有）。
// pdf.js の Worker と日本語の CMap は、拡張機能のパッケージの pdf/ にある（wxt.config.ts の build:publicAssets で入れる）

import { readPdfText as read, type PdfDocumentText } from "@/src/shared/pdf-read";

export { PdfReadError, PDF_MESSAGES } from "@/src/shared/pdf-read";

/** PDF のページごとのテキストの断片を取り出す（src/shared/pdf-read.ts の readPdfText） */
export function readPdfText(
  data: ArrayBuffer,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PdfDocumentText | null> {
  return read(data, { workerSrc: chrome.runtime.getURL("/pdf/pdf.worker.min.mjs"), cMapUrl: chrome.runtime.getURL("/pdf/cmaps/") }, onProgress, isCancelled);
}
