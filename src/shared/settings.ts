// 設定（spec 9 章）。chrome.storage.sync に保存する。

import { DEFAULT_HIGHLIGHT_COLORS, type HighlightClassId } from "@/src/core/highlight-classes";

export interface Settings {
  /** ルビ（rt, rp）を分析に含める */
  includeRuby: boolean;
  /** visibility:hidden のテキストを分析に含める */
  includeHidden: boolean;
  /** 空白・制御文字を総文字数（割合の分母）に含める */
  spaceInTotal: boolean;
  /** 漢字分類のハイライトの色 */
  colors: Record<HighlightClassId, string>;
}

export const DEFAULT_SETTINGS: Settings = {
  includeRuby: false,
  includeHidden: false,
  spaceInTotal: false,
  colors: { ...DEFAULT_HIGHLIGHT_COLORS },
};

const KEY = "settings";

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.sync.get(KEY))[KEY] as Partial<Settings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    colors: { ...DEFAULT_SETTINGS.colors, ...stored?.colors },
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.sync.set({ [KEY]: settings });
}
