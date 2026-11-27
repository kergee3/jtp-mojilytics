// 分析対象のタブへの注入と接続。

import { CONTENT_SCRIPT_FILE, PORT_NAME, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";
import { classifyInjectError, type InjectFailure } from "@/src/shared/inject-error";

/**
 * URL に ?tabId=N があればそのタブを固定で対象にする（E2E テストと開発用。サイドパネルを通常のタブで開くとき）。
 * なければ、サイドパネルのウィンドウでアクティブなタブを対象にする。
 */
export const FIXED_TAB_ID: number | null = (() => {
  const v = new URLSearchParams(location.search).get("tabId");
  return v ? Number(v) : null;
})();

export async function resolveTargetTab(): Promise<chrome.tabs.Tab | undefined> {
  if (FIXED_TAB_ID !== null) return chrome.tabs.get(FIXED_TAB_ID);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/** 注入できなかった理由。message は元のエラーの文言 */
export class InjectError extends Error {
  readonly kind: InjectFailure;
  constructor(message: string, kind: InjectFailure) {
    super(message);
    this.kind = kind;
  }
}

export async function injectAndConnect(
  tabId: number,
  url: string | undefined,
  onMessage: (msg: ContentToPanel) => void,
  onDisconnect: () => void,
): Promise<{ send: (msg: PanelToContent) => void; close: () => void }> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT_FILE] });
  } catch (e) {
    const text = String(e);
    throw new InjectError(text, classifyInjectError(text, url));
  }
  const port = chrome.tabs.connect(tabId, { name: PORT_NAME });
  let closedByUs = false;
  port.onMessage.addListener(onMessage);
  port.onDisconnect.addListener(() => {
    if (!closedByUs) onDisconnect();
  });
  return {
    send: (msg) => port.postMessage(msg),
    close: () => {
      closedByUs = true;
      port.disconnect();
    },
  };
}
