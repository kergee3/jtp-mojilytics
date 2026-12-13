// mojilytics から受け取る（viewer-spec 4.5。拡張機能の 2.2.0 から）。拡張機能はこのページを `#handoff=番号` を付けて開き、
// 注入した Content Script が window.postMessage でファイルを渡す。このページは番号の合うものだけを受け取り、
// 表示し終えたら（開けなければ理由を付けて）返事をする。約束の型は src/bridge/handoff.ts（拡張機能と共有）

import { handoffToken, isHandoffToViewer, type HandoffToViewer, type ViewerToHandoff } from "@/src/bridge/handoff";
import type { HandedImage } from "./local-images";

/** 開くファイル（選んだ・ドロップしたファイルの中身と、mojilytics から受け取ったもの） */
export interface ReceivedFile {
  name: string;
  bytes: Uint8Array;
  /** MIME タイプ（小文字。パラメーターは除く） */
  mimeType: string;
  /** mojilytics から Markdown と一緒に受け取った、相対パスの画像（viewer-spec 4.5） */
  images?: HandedImage[];
}

/** 番号があるのに届かないとき、待つのをやめるまでの時間（ms） */
export const HANDOFF_WAIT_MS = 30_000;

export const HANDOFF_NOT_RECEIVED =
  "mojilytics からファイルを受け取れませんでした。元のタブに戻って、mojilytics のパネルの「ビューアーで開く」をもう一度押してください。";

/** 受け取ったファイルを開いている途中で、別のファイルを開いたとき（返事の理由） */
export const HANDOFF_SUPERSEDED = "受け取ったファイルを開く前に、別のファイルが開かれました。";

/** このページの URL の番号（なければ null） */
export const currentHandoffToken = (): string | null => handoffToken(location.hash);

/** URL から番号を消す（再読み込み・ブックマークで待ち直さない） */
export function clearHandoffHash() {
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
}

/**
 * 番号の合う受け渡しを待つ。届いたら onReceive、timeoutMs のうちに届かなければ onTimeout を 1 回だけ呼ぶ。
 * 戻り値の関数で、待つのをやめる（どちらも呼ばない）
 */
export function waitForHandoff(
  token: string,
  onReceive: (msg: HandoffToViewer) => void,
  onTimeout: () => void,
  timeoutMs = HANDOFF_WAIT_MS,
): () => void {
  const stop = () => {
    window.removeEventListener("message", onMessage);
    clearTimeout(timer);
  };
  const onMessage = (e: MessageEvent) => {
    // 自分の window から（Content Script の postMessage はページの window から送られる）、番号の合うものだけ
    if (e.source !== window || !isHandoffToViewer(e.data) || e.data.token !== token) return;
    stop();
    onReceive(e.data);
  };
  const timer = setTimeout(() => {
    stop();
    onTimeout();
  }, timeoutMs);
  window.addEventListener("message", onMessage);
  return stop;
}

/** 拡張機能（Content Script）に返事をする。ok は表示し終えたか、message は開けなかった理由 */
export function replyHandoff(token: string, ok: boolean, message?: string) {
  const reply: ViewerToHandoff = { type: "mojilytics:handoff-result", token, ok, ...(message !== undefined ? { message } : {}) };
  window.postMessage(reply, location.origin);
}

/**
 * 描き終えるまで待つ（次の次のフレーム）。バックグラウンドのタブではフレームが来ないので、200 ms で打ち切る
 * （利用者がすぐ別のタブに移っても、拡張機能が待ちくたびれないように）
 */
export const nextPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    setTimeout(resolve, 200);
  });
