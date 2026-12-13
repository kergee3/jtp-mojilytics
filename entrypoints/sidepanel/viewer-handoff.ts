// 「ビューアーで開く」（spec 3.7。2.2.0 から）のパネル側の部品。ボタンを押すと、ビューアーの出どころの権限を求めて
// ビューアーの新しいタブを開き（URL に一度だけ使う番号を付ける）、そのタブの読み込みが終わったら Content Script を通して
// ファイル（PDF・パソコンの中の Markdown と相対パスの画像）を渡す。渡し終えて（ビューアーが表示し終えて）から、そのタブを分析する
// （App.tsx の analyze）

import { handoffToken, type HandoffMimeType } from "@/src/bridge/handoff";
import { imageMimeType, relativeImageSrcs } from "@/src/bridge/markdown-images";
import { VIEWER_URL_OVERRIDE_KEY, viewerHost, viewersFor, withViewerUrl, type ViewerFormat, type ViewerInfo } from "@/src/bridge/viewers";
import { encodeBase64 } from "@/src/shared/base64";
import { HANDOFF_TIMEOUT_MS, MAX_PDF_BYTES, type HandoffImageData, type HandoffResult } from "@/src/shared/messages";

/** 渡そうとしているファイル。開いたタブが、URL の番号でこれと結び付く */
export interface PendingHandoff {
  token: string;
  viewer: ViewerInfo;
  name: string;
  mimeType: HandoffMimeType;
  /** ファイルの中身（base64） */
  data: string;
  /** Markdown の相対パスの画像 */
  images?: HandoffImageData[];
}

/**
 * その形式を渡すビューアー。一覧の最初のもの（2.2.0 は mojilytics ビューアーだけ。2 つ以上になったら設定で選ぶ）。
 * 開発と E2E のビルドだけ、chrome.storage.local の viewerUrlOverride で URL を差し替える（公開用のビルドでは読まない）
 */
export async function resolveViewer(format: ViewerFormat): Promise<ViewerInfo | null> {
  const [viewer] = viewersFor(format);
  if (!viewer) return null;
  if (import.meta.env.MODE === "production") return viewer;
  const stored = await chrome.storage.local.get(VIEWER_URL_OVERRIDE_KEY);
  const url = stored[VIEWER_URL_OVERRIDE_KEY];
  return withViewerUrl(viewer, typeof url === "string" ? url : undefined);
}

/** タブが、渡そうとしている PDF のために開いたビューアーのタブか（URL の番号で見分ける。読み込み中は pendingUrl） */
export function isHandoffTab(tab: chrome.tabs.Tab, pending: PendingHandoff): boolean {
  const url = tab.pendingUrl || tab.url;
  if (!url) return false;
  try {
    return handoffToken(new URL(url).hash) === pending.token;
  } catch {
    return false;
  }
}

/**
 * タブの読み込みの完了（tabs.onUpdated の status: "complete"）で、分析し直すか。対象のタブだけ。ただし、PDF を渡して
 * ビューアーの返事を待っているタブ（handoffTabId）は除く: ビューアーは受け取るとすぐ URL の番号を消し（history.replaceState）、
 * Chrome はそれも読み込みの完了として知らせる。分析し直すと受け渡しの分析をやめ、PDF を表示し終える前のページ（0 文字）を数えて、
 * 表示し終えると「ページが変更されました」になる（大きな PDF で起きた）。そのタブは、返事が届いてから分析する
 */
export function reanalyzeOnUpdate(tabId: number, status: string | undefined, targetTabId: number | null, handoffTabId: number | null): boolean {
  return status === "complete" && tabId === targetTabId && tabId !== handoffTabId;
}

/** タブの読み込みが終わるまで待つ。終わったら真、閉じられた・時間内に終わらなければ偽 */
export function waitForTabComplete(tabId: number, timeoutMs = HANDOFF_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      clearTimeout(timer);
      resolve(ok);
    };
    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabId && info.status === "complete") finish(true);
    };
    const onRemoved = (id: number) => {
      if (id === tabId) finish(false);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    // 待ち始める前に終わっていたとき
    chrome.tabs.get(tabId).then(
      (tab) => {
        if (tab.status === "complete") finish(true);
      },
      () => finish(false),
    );
  });
}

/** 権限が許可されなかったときの表示（spec 3.7） */
export const permissionMessage = (viewer: ViewerInfo) =>
  `ビューアーで開くには、ビューアーのサイト（${viewerHost(viewer)}）でのデータの読み取りの許可が必要です。`;

/** 受け渡しに失敗したときの表示（spec 3.7） */
export const HANDOFF_MESSAGES: Record<Exclude<HandoffResult, "shown">, string> = {
  notViewer: "ビューアーを開けませんでした。もう一度お試しください。",
  protocol: "このビューアーは、お使いの mojilytics からは開けません。mojilytics を更新してください。",
  failed: "ビューアーでファイルを開けませんでした。",
  timeout: "ビューアーにファイルを渡せませんでした。",
};

/**
 * Markdown と一緒に渡すものの大きさの上限（バイト。Markdown と画像の合計）。base64（4/3 倍）にして 1 つのメッセージで送るので、
 * PDF と同じ上限にする。超える画像は渡さない（ビューアーは、フォルダーを選べば表示できる）
 */
export const MAX_MARKDOWN_HANDOFF_BYTES = MAX_PDF_BYTES;

/** パソコンの中の Markdown を読めなかったとき */
export class LocalMarkdownError extends Error {}

/** 画像の src を探すために、Markdown を文字にする（UTF-8 で読めなければ Shift_JIS。中身の表示はビューアーが文字コードを決める） */
function decodeForPaths(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("shift_jis").decode(buffer);
  }
}

/**
 * パソコンの中の Markdown（file://）と、その相対パスの画像を読む（spec 3.7）。読めるのは「ファイルの URL へのアクセスを
 * 許可する」がオンのとき（Markdown のタブを分析できていれば、オン）。読めない画像（ない・大きすぎる）は渡さない
 */
export async function readLocalMarkdown(url: string): Promise<{ data: string; images: HandoffImageData[] }> {
  let buffer: ArrayBuffer;
  try {
    buffer = await (await fetch(url)).arrayBuffer();
  } catch (e) {
    throw new LocalMarkdownError(e instanceof Error ? e.message : String(e));
  }
  if (buffer.byteLength > MAX_MARKDOWN_HANDOFF_BYTES) throw new LocalMarkdownError(`${buffer.byteLength} bytes`);
  const read = await Promise.all(
    relativeImageSrcs(decodeForPaths(buffer)).map(async (src) => {
      try {
        const target = new URL(src, url);
        if (target.protocol !== "file:") return null;
        return { src, buffer: await (await fetch(target)).arrayBuffer() };
      } catch {
        return null; // ない画像・読めない画像
      }
    }),
  );
  let budget = MAX_MARKDOWN_HANDOFF_BYTES - buffer.byteLength;
  const images: HandoffImageData[] = [];
  for (const image of read) {
    if (!image || image.buffer.byteLength > budget) continue;
    budget -= image.buffer.byteLength;
    images.push({ src: image.src, mimeType: imageMimeType(image.src), data: await encodeBase64(image.buffer) });
  }
  return { data: await encodeBase64(buffer), images };
}
