export default defineBackground(() => {
  // ツールバーのアイコンをクリックしたらサイドパネルを開く（このクリックで activeTab も付与される）
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
});
