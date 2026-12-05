// 設定（spec 9 章）。chrome.storage.sync に保存する。

import { DEFAULT_HIGHLIGHT_COLORS, HIGHLIGHT_CLASS_IDS, type HighlightClassId } from "@/src/core/highlight-classes";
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
  /** サイドパネルの文字の大きさ（spec 9 章）。標準・一回り大きい・二回り大きい */
  panelSize: PanelSize;
}

export type PanelSize = "normal" | "large" | "xlarge";

/** 「標準」の拡大率。スタイルシート（px 指定）の大きさを 115% にしたものを標準とする（style.css の :root の zoom と同じ値） */
export const PANEL_BASE_ZOOM = 1.15;
/** 標準に対する倍率。大は一回り（115%）、特大は二回り（130%）大きい */
export const PANEL_SCALE: Record<PanelSize, number> = { normal: 1, large: 1.15, xlarge: 1.3 };

/** サイドパネル全体に CSS の zoom で掛ける拡大率（余白や棒グラフも同じ比率で大きくなる） */
export function panelZoom(size: PanelSize): number {
  return Math.round(PANEL_BASE_ZOOM * PANEL_SCALE[size] * 10000) / 10000;
}

export const DEFAULT_SETTINGS: Settings = {
  includeRuby: false,
  includeHidden: false,
  spaceInTotal: false,
  colors: { ...DEFAULT_HIGHLIGHT_COLORS },
  glyphStyle: "auto",
  searchJpVariants: false,
  panelSize: "normal",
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
    colors: loadColors(stored?.colors),
  };
}

/** 保存した色のうち、今ある分類の色だけを使う（なくなった分類の色は捨てる） */
function loadColors(stored: Partial<Record<string, string>> | undefined): Record<HighlightClassId, string> {
  const colors = { ...DEFAULT_SETTINGS.colors };
  for (const id of HIGHLIGHT_CLASS_IDS) {
    const c = stored?.[id];
    if (typeof c === "string") colors[id] = c;
  }
  return colors;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.sync.set({ [KEY]: settings });
}
