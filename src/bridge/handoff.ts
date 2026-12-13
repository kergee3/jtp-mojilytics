// 拡張機能からファイルビューアーへファイルを渡すときの約束（spec 3.7・viewer-spec 4.5。2.2.0 から）。
// 拡張機能とビューアーの両方が使う。拡張機能はビューアーのタブに Content Script を注入し、Content Script がページに
// window.postMessage で渡す。ビューアーは拡張機能の ID も chrome.runtime も使わないので、ほかのビューアーも同じ約束で受け取れる。
// このファイルは拡張機能の API に依存しない（ビューアーのビルドにも入る）

import { fileNameOf } from "@/src/core/pdf-text";

/**
 * 拡張機能が扱える受け渡しの版。形を変えるときは数を足す（古い版のビューアーにも渡せるうちは残す）。
 * 渡すときは、ビューアーの印（VIEWER_META_NAME）にある版との共通のうち、いちばん大きいものを使う
 */
export const HANDOFF_PROTOCOLS: readonly number[] = [1];

/** ビューアーであることの印 `<meta name="mojilytics-viewer" content="1">`。content は扱える版（空白で区切って複数書ける） */
export const VIEWER_META_NAME = "mojilytics-viewer";

/** ビューアーを開く URL の `#` の後ろで、一度だけ使う番号を入れる名前（`#handoff=番号`） */
export const HANDOFF_HASH_KEY = "handoff";

/** 渡すファイルの形式（2.2.0 は PDF と、パソコンの中の Markdown） */
export type HandoffMimeType = "application/pdf" | "text/markdown";

/**
 * Markdown と一緒に渡す、相対パスの画像（spec 3.7。拡張機能がパソコンの中から読んだもの）。src は Markdown に書いてあるとおり。
 * 版 1 に後から足した（2.2.0 の提出前。知らないビューアーは無視して、画像なしで表示する）
 */
export interface HandoffImage {
  src: string;
  mimeType: string;
  data: ArrayBuffer;
}

/** Content Script → ビューアーのページ（window.postMessage。data は transfer で写さずに移す） */
export interface HandoffToViewer {
  type: "mojilytics:handoff";
  protocol: number;
  /** ビューアーを開いた URL の番号と同じもの */
  token: string;
  /** ファイル名（ツールバーと <title> に出す） */
  name: string;
  mimeType: HandoffMimeType;
  data: ArrayBuffer;
  /** Markdown の相対パスの画像（Markdown のときだけ） */
  images?: HandoffImage[];
}

/** ビューアーのページ → Content Script（window.postMessage）。表示し終えたか（ok）、開けなかったか（message に理由） */
export interface ViewerToHandoff {
  type: "mojilytics:handoff-result";
  token: string;
  ok: boolean;
  message?: string;
}

/** ビューアーを開く URL（ビューアーの URL の `#` から後ろを、番号に置き換える） */
export function handoffUrl(viewerUrl: string, token: string): string {
  return `${withoutHash(viewerUrl)}#${HANDOFF_HASH_KEY}=${encodeURIComponent(token)}`;
}

/** URL の `#` から後ろ（location.hash）から番号を読む。なければ null */
export function handoffToken(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get(HANDOFF_HASH_KEY);
  return token ? token : null;
}

/** URL の `#` から後ろを除く */
export function withoutHash(url: string): string {
  const i = url.indexOf("#");
  return i < 0 ? url : url.slice(0, i);
}

/** 印の content（"1 2"）を版の一覧にする。数でないものは無視する */
export function parseProtocols(content: string | null | undefined): number[] {
  return (content ?? "")
    .split(/\s+/)
    .filter((s) => /^\d+$/.test(s))
    .map(Number);
}

/** 両方が扱える版のうち、いちばん大きいもの。なければ null */
export function chooseProtocol(theirs: readonly number[], ours: readonly number[] = HANDOFF_PROTOCOLS): number | null {
  const common = theirs.filter((v) => ours.includes(v));
  return common.length ? Math.max(...common) : null;
}

/** 渡すファイル名: URL の最後の部分（エンコードを戻したもの）。PDF は `.pdf` で終わらなければ足す。なければ document.pdf・document.md */
export function handoffFileName(url: string, mimeType: HandoffMimeType = "application/pdf"): string {
  const name = fileNameOf(url).trim();
  if (mimeType === "text/markdown") return name || "document.md";
  if (!name) return "document.pdf";
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const isHandoffImage = (v: unknown): v is HandoffImage =>
  isRecord(v) && typeof v.src === "string" && typeof v.mimeType === "string" && v.data instanceof ArrayBuffer;

export function isHandoffToViewer(data: unknown): data is HandoffToViewer {
  return (
    isRecord(data) &&
    data.type === "mojilytics:handoff" &&
    typeof data.protocol === "number" &&
    typeof data.token === "string" &&
    typeof data.name === "string" &&
    typeof data.mimeType === "string" &&
    data.data instanceof ArrayBuffer &&
    (data.images === undefined || (Array.isArray(data.images) && data.images.every(isHandoffImage)))
  );
}

export function isViewerToHandoff(data: unknown): data is ViewerToHandoff {
  return (
    isRecord(data) &&
    data.type === "mojilytics:handoff-result" &&
    typeof data.token === "string" &&
    typeof data.ok === "boolean" &&
    (data.message === undefined || typeof data.message === "string")
  );
}
