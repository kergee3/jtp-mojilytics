// 設定（spec 9 章）。chrome.storage.sync に保存する。

import { DEFAULT_HIGHLIGHT_COLORS, type HighlightClassId } from "@/src/core/highlight-classes";
import { detectGlyphStyle, type GlyphStyle } from "@/src/core/font-style";

export interface Settings {
  /** ルビ（rt, rp）を分析に含める */
  includeRuby: boolean;
  /** visibility:hidden のテキストを分析に含める */
  includeHidden: boolean;
  /** 空白・制御文字を総文字数（割合の分母）に含める */
  spaceInTotal: boolean;
  /** 漢字分類のハイライトの色 */
  colors: Record<HighlightClassId, string>;
  /** 字形表示の書体。auto は対象ページの body の font-family で決める（spec 8.4） */
  glyphStyle: "auto" | GlyphStyle;
  /** 検索で「異体字を同一視」のとき、日本の異体字（新字体・旧字体、人名・地名の異体字など）も同一視する（spec 7.1・5.6） */
  searchJpVariants: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  includeRuby: false,
  includeHidden: false,
  spaceInTotal: false,
  colors: { ...DEFAULT_HIGHLIGHT_COLORS },
  glyphStyle: "auto",
  searchJpVariants: false,
};

/** 設定と対象ページの body の font-family から、字形表示の書体を決める */
export function resolveGlyphStyle(setting: Settings["glyphStyle"], bodyFontFamily: string): GlyphStyle {
  return setting === "auto" ? detectGlyphStyle(bodyFontFamily) : setting;
}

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
