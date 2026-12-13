// URL を入力して開く（docs/viewer-spec.md 4.3）。ビューアーのページから fetch で読むので、CORS を許すサーバーのファイルだけ読める。
// 中継のサーバーは置かない（ファイルをどこにも送らない約束のため）。Cookie は送らない（credentials: "omit"）

import { fileNameOf } from "@/src/core/pdf-text";

export interface FetchedFile {
  /** URL のパスの最後の部分（なければホスト名） */
  name: string;
  bytes: Uint8Array;
  /** Content-Type の MIME タイプ（小文字。パラメーターは除く） */
  mimeType: string;
  /** 読んだ URL（リダイレクトの後。Markdown の相対パスのリンクの基準）。手元のファイル・受け渡しではなし */
  url?: string;
}

export type UrlFailure =
  | { reason: "invalid" }
  /** https のページから http の URL は読めない（混在コンテンツ） */
  | { reason: "insecure" }
  /** CORS で断られた・サーバーに届かない（ブラウザーはどちらか区別させない） */
  | { reason: "network" }
  | { reason: "http"; status: number }
  /** HTML のページ（ビューアーではなく、そのページを mojilytics で分析してもらう） */
  | { reason: "html" };

export class UrlLoadError extends Error {
  readonly failure: UrlFailure;
  constructor(failure: UrlFailure) {
    super(failure.reason);
    this.failure = failure;
  }
}

/** 入力を URL にする。http・https だけ受け付け、スキームを省いたものには https:// を付ける */
export function parseUrl(input: string): URL | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** URL のファイルを読む。読めなければ UrlLoadError を投げる */
export async function fetchFile(input: string, pageProtocol = location.protocol): Promise<FetchedFile> {
  const url = parseUrl(input);
  if (!url) throw new UrlLoadError({ reason: "invalid" });
  if (pageProtocol === "https:" && url.protocol === "http:") throw new UrlLoadError({ reason: "insecure" });
  let res: Response;
  try {
    res = await fetch(url, { credentials: "omit", redirect: "follow" });
  } catch {
    throw new UrlLoadError({ reason: "network" });
  }
  if (!res.ok) throw new UrlLoadError({ reason: "http", status: res.status });
  const mimeType = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (mimeType === "text/html" || mimeType === "application/xhtml+xml") throw new UrlLoadError({ reason: "html" });
  const bytes = new Uint8Array(await res.arrayBuffer());
  // リダイレクトした後の URL の名前にする
  return { name: fileNameOf(res.url || url.href) || url.hostname, bytes, mimeType, url: res.url || url.href };
}

/** 読めなかったときの説明（viewer-spec 4.3） */
export function urlFailureMessage(f: UrlFailure): string {
  switch (f.reason) {
    case "invalid":
      return "URL が正しくありません（http:// か https:// で始まる URL を入力してください）。";
    case "insecure":
      return "http:// の URL は読めません（このページは https なので、ブラウザーが読ませません）。https:// の URL にするか、ダウンロードしてこの画面にドロップしてください。";
    case "network":
      return "このサーバーのファイルは直接読めません（サーバーがほかのサイトからの読み込みを許していないか、つながりません）。ダウンロードして、この画面にドロップしてください。";
    case "http":
      return `ファイルを読み込めませんでした（HTTP ${f.status}）。`;
    case "html":
      return "この URL は Web ページです。ビューアーではなく、そのページを開いて mojilytics のアイコンを押すと分析できます。";
  }
}
