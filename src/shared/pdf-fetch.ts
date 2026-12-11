// PDF のファイルを URL から読む（spec 3.6。2.1.0 から）。Content Script（Web 上の PDF）とサイドパネル（file:// の PDF）が使う。
// Content Script は表示中のページと同じ出どころから読むので、CORS に当たらず Cookie も付く。
// file:// の PDF は、Content Script からは読めない（ページの出どころが file:// の、ほかと共有しない出どころになり、同じファイルでも
// fetch・XMLHttpRequest が失敗する）。拡張機能のページ（サイドパネル）からは、「ファイルの URL へのアクセスを許可する」がオンなら読める

import { MAX_PDF_BYTES, type ContentToPanel } from "./messages";

export type PdfFetchError = Extract<ContentToPanel, { type: "pdfError" }>;

export interface FetchedPdf {
  buffer: ArrayBuffer;
  /** 読み込みにかかった時間（ms） */
  fetchMs: number;
}

/** PDF を読む。大きさの上限を超えたとき・読めなかったときはエラーのメッセージを返す */
export async function fetchPdf(url: string): Promise<FetchedPdf | PdfFetchError> {
  const t0 = performance.now();
  let buffer: ArrayBuffer;
  try {
    const res = await fetch(url, { credentials: "include" });
    // file:// の応答には状態コードがない（0）ので、ok では判定しない
    if (!url.startsWith("file:") && !res.ok) return { type: "pdfError", reason: "http", status: res.status };
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > MAX_PDF_BYTES) {
      void res.body?.cancel();
      return { type: "pdfError", reason: "tooLarge", bytes: length };
    }
    buffer = await res.arrayBuffer();
  } catch (e) {
    return { type: "pdfError", reason: "network", message: e instanceof Error ? e.message : String(e) };
  }
  if (buffer.byteLength > MAX_PDF_BYTES) return { type: "pdfError", reason: "tooLarge", bytes: buffer.byteLength };
  return { buffer, fetchMs: Math.round(performance.now() - t0) };
}
