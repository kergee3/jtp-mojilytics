import { keepTabOnUpdate } from "@/src/shared/last-tab";
import type { BackgroundToPanel, ClipboardMessage } from "@/src/shared/messages";

const OFFSCREEN_URL = "offscreen.html";

export default defineBackground(() => {
  // openPanelOnActionClick でパネルを開くと activeTab が付与されないため使わない。
  // かわりに action.onClicked（activeTab が付与される）でパネルを開き、パネルに分析を指示する
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);

  // 初めて開いたときのタブは 2.2.0 で文字種から単語に変えた。前の版から更新した人は、開くタブが変わらないようにする（spec 18.2）
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "update") keepTabOnUpdate().catch(console.error);
  });

  chrome.action.onClicked.addListener((tab) => {
    // sidePanel.open() はユーザー操作の中で呼ぶ必要があるので、await より前に呼ぶ
    if (tab.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
    // パネルが既に開いていれば、このタブを分析させる（開いていなければ受け手がなく失敗するが、開いたパネルが自分で分析する）
    const msg: BackgroundToPanel = { type: "actionClicked", tabId: tab.id };
    chrome.runtime.sendMessage(msg).catch(() => {});
  });

  // navigator.clipboard でコピーできなかったときの代わり（spec 8.3）
  chrome.runtime.onMessage.addListener((msg: ClipboardMessage, _sender, sendResponse) => {
    if (msg?.type !== "copyText") return;
    copyViaOffscreen(msg.text).then(sendResponse, () => sendResponse(false));
    return true; // 非同期に応答する
  });
});

let creating: Promise<void> | null = null;

async function copyViaOffscreen(text: string): Promise<boolean> {
  if (!(await chrome.offscreen.hasDocument())) {
    creating ??= chrome.offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: [chrome.offscreen.Reason.CLIPBOARD],
        justification: "選んだ異体字をクリップボードにコピーする",
      })
      .finally(() => (creating = null));
    await creating;
  }
  const msg: ClipboardMessage = { type: "offscreenCopy", text };
  return (await chrome.runtime.sendMessage(msg)) === true;
}
