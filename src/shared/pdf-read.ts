// PDF からテキストの断片を取り出す（spec 3.6。2.1.0 から）。拡張機能のサイドパネル（sidepanel/pdf-reader.ts）と、
// ファイルビューアー（viewer/loaders/pdf.ts）が使う。pdf.js は PDF を読むときにだけ読み込む。
// pdf.js の Worker と日本語の CMap は、どちらも自分のファイルとして置く（scripts/pdfjs-assets.ts。リモートのコードを読み込まない）。

import type { PdfPageText } from "@/src/core/pdf-text";

/** pdf.js の Worker と CMap の URL */
export interface PdfjsAssetUrls {
  /** pdf.worker.min.mjs の URL */
  workerSrc: string;
  /** CMap のフォルダーの URL（/ で終わる） */
  cMapUrl: string;
}

/** PDF を分析できなかったときの説明（spec 3.6。ビューアーも同じ文言を出す） */
export const PDF_MESSAGES = {
  password: "パスワード付きの PDF は分析できません。",
  invalid: "PDF を読み込めませんでした（ファイルが壊れているか、PDF ではありません）。",
  noText: "この PDF には文字のデータがありません（画像だけの PDF など）。",
};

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

/**
 * PDF のページごとのテキストの断片を取り出す。onProgress には取り出し終えたページの数を渡す。
 * isCancelled が真になったら途中でやめる（null を返す）
 */
export async function readPdfText(
  data: ArrayBuffer,
  assets: PdfjsAssetUrls,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PdfDocumentText | null> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = assets.workerSrc;
  const task = pdfjs.getDocument({
    data,
    cMapUrl: assets.cMapUrl,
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
          font: it.fontName,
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
