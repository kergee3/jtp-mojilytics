// 「ビューアーで開く」（spec 3.7。2.2.0 から）のパネル側の部品。ボタンを押すと、ビューアーの出どころの権限を求めて
// ビューアーの新しいタブを開き（URL に一度だけ使う番号を付ける）、そのタブの読み込みが終わったら Content Script を通して PDF を渡す。
// 渡し終えて（ビューアーが表示し終えて）から、そのタブを分析する（App.tsx の analyze）

import { handoffToken } from "@/src/bridge/handoff";
import { VIEWER_URL_OVERRIDE_KEY, viewerHost, viewersFor, withViewerUrl, type ViewerInfo } from "@/src/bridge/viewers";
import { HANDOFF_TIMEOUT_MS, type HandoffResult } from "@/src/shared/messages";

/** 渡そうとしている PDF。開いたタブが、URL の番号でこれと結び付く */
export interface PendingHandoff {
  token: string;
  viewer: ViewerInfo;
  name: string;
  /** PDF の中身（base64） */
  data: string;
}

/**
 * PDF を渡すビューアー。一覧の最初のもの（2.2.0 は mojilytics ビューアーだけ。2 つ以上になったら設定で選ぶ）。
 * 開発と E2E のビルドだけ、chrome.storage.local の viewerUrlOverride で URL を差し替える（公開用のビルドでは読まない）
 */
export async function resolvePdfViewer(): Promise<ViewerInfo | null> {
  const [viewer] = viewersFor("pdf");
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
  failed: "ビューアーで PDF を開けませんでした。",
  timeout: "ビューアーに PDF を渡せませんでした。",
};
