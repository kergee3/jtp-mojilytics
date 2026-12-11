// PDF からテキストの断片を取り出す（spec 3.6。2.1.0 から）。pdf.js はサイドパネルで動かし、PDF を分析するときにだけ読み込む。
// pdf.js の Worker と日本語の CMap は拡張機能のパッケージに入れてある（wxt.config.ts。リモートのコードを読み込まない）。

import type { PdfPageText } from "@/src/core/pdf-text";

/** pdf.js の Worker と CMap の置き場所（wxt.config.ts の build:publicAssets で入れる） */
const WORKER_PATH = "/pdf/pdf.worker.min.mjs";
const CMAP_PATH = "/pdf/cmaps/";

export type PdfReadFailure = "password" | "invalid";

export class PdfReadError extends Error {
  readonly kind: PdfReadFailure;
  constructor(kind: PdfReadFailure, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface PdfDocumentText {
  /** PDF の文書情報の題名（Title）。なければ空 */
  title: string;
  pages: PdfPageText[];
}

/** base64 を元のバイト列に戻す（data: URL を fetch で読むと、文字列を少しずつ変換するより速い） */
export async function decodeBase64(data: string): Promise<ArrayBuffer> {
  return (await fetch(`data:application/pdf;base64,${data}`)).arrayBuffer();
}

/**
 * PDF のページごとのテキストの断片を取り出す。onProgress には取り出し終えたページの数を渡す。
 * isCancelled が真になったら途中でやめる（null を返す）
 */
export async function readPdfText(
  data: ArrayBuffer,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PdfDocumentText | null> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL(WORKER_PATH);
  const task = pdfjs.getDocument({
    data,
    cMapUrl: chrome.runtime.getURL(CMAP_PATH),
    cMapPacked: true,
    // 文字を取り出すだけで描かないので、フォントの読み込み・画像の復号（WebAssembly）は使わない。
    // pdf.js 6 は eval を使わない（5 までの isEvalSupported はなくなった）ので、拡張機能の CSP のままで動く
    disableFontFace: true,
    useWasm: false,
    isOffscreenCanvasSupported: false,
  });
  try {
    const doc = await task.promise;
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as { Title?: unknown };
    const pages: PdfPageText[] = [];
    onProgress(0, doc.numPages);
    for (let n = 1; n <= doc.numPages; n++) {
      if (isCancelled()) return null;
      const page = await doc.getPage(n);
      // 入力の文字を正規化しない（spec 4.2。pdf.js の既定では NFKC にする文字がある）
      const content = await page.getTextContent({ disableNormalization: true });
      const items: PdfPageText["items"] = [];
      for (const it of content.items) {
        if (!("str" in it)) continue;
        items.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width,
          height: it.height,
          hasEOL: it.hasEOL,
          vertical: content.styles[it.fontName]?.vertical ?? false,
        });
      }
      pages.push({ view: page.view as PdfPageText["view"], items });
      page.cleanup();
      onProgress(n, doc.numPages);
    }
    return { title: typeof info.Title === "string" ? info.Title.trim() : "", pages };
  } catch (e) {
    if (e instanceof pdfjs.PasswordException) throw new PdfReadError("password", e.message);
    if (e instanceof pdfjs.InvalidPDFException) throw new PdfReadError("invalid", e.message);
    throw e;
  } finally {
    void task.destroy();
  }
}
