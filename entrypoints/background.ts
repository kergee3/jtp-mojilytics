import type { BackgroundToPanel } from "@/src/shared/messages";

export default defineBackground(() => {
  // openPanelOnActionClick でパネルを開くと activeTab が付与されないため使わない。
  // かわりに action.onClicked（activeTab が付与される）でパネルを開き、パネルに分析を指示する
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);

  chrome.action.onClicked.addListener((tab) => {
    // sidePanel.open() はユーザー操作の中で呼ぶ必要があるので、await より前に呼ぶ
    if (tab.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.error);
    // パネルが既に開いていれば、このタブを分析させる（開いていなければ受け手がなく失敗するが、開いたパネルが自分で分析する）
    const msg: BackgroundToPanel = { type: "actionClicked", tabId: tab.id };
    chrome.runtime.sendMessage(msg).catch(() => {});
  });
});
