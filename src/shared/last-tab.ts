// 最後に表示していたタブ（spec 18.2）。サイドパネルを開いたとき、そのタブから始める。
// タブはよく切り替えるので、書き込みの回数に上限がある chrome.storage.sync（1 分に 120 回）ではなく、chrome.storage.local に保存する
// （端末の間では同期しない。設定とは別に持つ）。

export const PANEL_TABS = ["charTypes", "kanji", "words", "phrases", "search"] as const;

/** サイドパネルのタブ */
export type PanelTab = (typeof PANEL_TABS)[number];

/**
 * 何も保存していないとき（入れて初めて開いたとき）のタブ。よく使われそうなワードクラウド（単語のタブの既定の表示）を最初に見せる
 * （2.2.0 から。それまでは文字種）
 */
export const DEFAULT_TAB: PanelTab = "words";

/** 2.2.0 より前の既定のタブ。前の版から更新した人には、こちらを保存しておく（keepTabOnUpdate） */
export const PREVIOUS_DEFAULT_TAB: PanelTab = "charTypes";

const KEY = "lastTab";

const isPanelTab = (v: unknown): v is PanelTab => (PANEL_TABS as readonly unknown[]).includes(v);

/** 保存したタブ。保存していない・知らない値（なくしたタブなど）なら既定のタブ */
export async function loadLastTab(): Promise<PanelTab> {
  const stored = (await chrome.storage.local.get(KEY))[KEY];
  return isPanelTab(stored) ? stored : DEFAULT_TAB;
}

export async function saveLastTab(tab: PanelTab): Promise<void> {
  await chrome.storage.local.set({ [KEY]: tab });
}

/**
 * 前の版から更新したとき（runtime.onInstalled の reason が "update"）に呼ぶ。タブを切り替えたことがなく、何も保存していなければ、
 * 前の版の既定のタブ（文字種）を保存して、更新しても開くタブが変わらないようにする。新しく入れた人は、既定の単語のタブから始まる
 */
export async function keepTabOnUpdate(): Promise<void> {
  const stored = (await chrome.storage.local.get(KEY))[KEY];
  if (stored === undefined) await saveLastTab(PREVIOUS_DEFAULT_TAB);
}
