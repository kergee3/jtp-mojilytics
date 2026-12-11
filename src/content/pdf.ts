// PDF のタブ（Chrome の PDF ビューアー）で、表示している PDF を読み直してサイドパネルへ送る（spec 3.6。2.1.0 から）。
// ビューアーの中の文字は拡張機能から読めないので、PDF のファイルそのものを渡し、パネルの pdf.js でテキストを取り出す。
// 表示中の URL と同じ出どころからの読み込みなので CORS に当たらず、Cookie も付く（ログインが要るサイトの PDF も読める）。

import type { ContentToPanel } from "@/src/shared/messages";
import { fetchPdf } from "@/src/shared/pdf-fetch";

/**
 * このタブの文書が PDF か。Chrome の PDF ビューアーは <embed> で表示し、その中身は DOM から見えないので、
 * 文書の Content-Type で判定する
 */
export function isPdfDocument(doc: Document = document): boolean {
  return doc.contentType === "application/pdf";
}

type PdfMessage = Extract<ContentToPanel, { type: "pdf" | "pdfLocal" | "pdfError" }>;

/**
 * 表示中の PDF を読み込み、base64 にしたメッセージを作る。大きすぎるとき・読めなかったときはエラーのメッセージ。
 * パソコンの中の PDF（file://）は Content Script から読めないので、パネルに読んでもらう（pdfLocal。src/shared/pdf-fetch.ts）
 */
export async function readPdf(url: string = location.href): Promise<PdfMessage> {
  if (url.startsWith("file:")) return { type: "pdfLocal", url };
  const t0 = performance.now();
  const fetched = await fetchPdf(url);
  if (!("buffer" in fetched)) return fetched;
  const data = await toBase64(fetched.buffer);
  return { type: "pdf", url, bytes: fetched.buffer.byteLength, data, fetchMs: Math.round(performance.now() - t0) };
}

/** base64 にする。FileReader の data: URL は、文字列を少しずつつなぐより速い（数十 MB でも数十 ms） */
function toBase64(buffer: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([buffer]));
  });
}
