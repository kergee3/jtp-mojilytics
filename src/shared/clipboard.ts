// クリップボードへのコピー（spec 8.3）。サイドパネルと異体字ポップアップで使う。
// まず navigator.clipboard を使い、失敗したら Service Worker 経由で Offscreen Document に依頼する。

import type { ClipboardMessage } from "./messages";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // フォーカスがない・権限ポリシーで禁止されているなど
  }
  try {
    const msg: ClipboardMessage = { type: "copyText", text };
    return (await chrome.runtime.sendMessage(msg)) === true;
  } catch {
    return false;
  }
}
