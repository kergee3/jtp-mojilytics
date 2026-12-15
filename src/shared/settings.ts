// 設定（spec 18 章・18.3）。chrome.storage.sync に保存する。
// 2.0.0 で wordlytics の単語の項目を足した。項目を足しただけなので、1.3.0 で保存した設定はそのまま読める（足した項目は既定の値になる）。
// 2.2.0 で、単語のタブの「複合語を 1 語にする」（autoCompounds）をなくした（いつも 1 語にする）。2.0.0 で保存した値は読み捨てる

import { DEFAULT_HIGHLIGHT_COLORS, HIGHLIGHT_CLASS_IDS, type HighlightClassId } from "@/src/core/highlight-classes";
import { detectGlyphStyle, type GlyphStyle } from "@/src/core/font-style";
import { DEFAULT_CLOUD_PALETTE, type CloudPalette } from "@/src/core/word/cloud-style";

export interface Settings {
  // 共通
  /** ルビ（rt, rp）を分析に含める */
  includeRuby: boolean;
  /** visibility:hidden のテキストを分析に含める */
  includeHidden: boolean;
  /** PDF のヘッダー・フッター・ページ番号を分析に含める（spec 3.6・Q51。2.1.0 から） */
  pdfHeaderFooter: boolean;
  /** サイドパネルの文字の大きさ（spec 18 章）。標準・一回り大きい・二回り大きい */
  panelSize: PanelSize;

  // 文字
  /** 空白・制御文字を総文字数（割合の分母）に含める */
  spaceInTotal: boolean;
  /** 漢字分類のハイライトの色 */
  colors: Record<HighlightClassId, string>;
  /** 字形表示の書体。auto は対象ページの body の font-family で決める（spec 8.4） */
  glyphStyle: "auto" | GlyphStyle;
  /** 検索で「異体字を同一視」のとき、日本の異体字（新字体・旧字体、人名・地名の異体字など）も同一視する（spec 7.1・5.6） */
  searchJpVariants: boolean;

  // 単語（wordlytics の Settings と同じ）
  /** 機能語（助詞・助動詞・冠詞・前置詞など）を数える */
  includeFunction: boolean;
  /** 数（2026、3.5 など）を数える */
  includeNumbers: boolean;
  /** 単語のタブで、表記ゆれ（子ども・子供、サーバー・サーバ）をまとめる */
  mergeSpellingVariants: boolean;
  /** ワードクラウドの配色（クラウドの上の「配色」で選ぶ。設定画面には出さない） */
  cloudPalette: CloudPalette;
  /** 単語・フレーズのタブの「クラウド｜一覧」（spec 17 章。最後に選んだ表示。設定画面には出さない） */
  listView: ListView;
}

/** 単語・フレーズのタブの表示のしかた（spec 17 章）。cloud: ワードクラウド / list: 表 */
export type ListView = "cloud" | "list";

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
  pdfHeaderFooter: false,
  spaceInTotal: false,
  colors: { ...DEFAULT_HIGHLIGHT_COLORS },
  glyphStyle: "auto",
  searchJpVariants: false,
  panelSize: "normal",
  includeFunction: false,
  includeNumbers: false,
  mergeSpellingVariants: false,
  cloudPalette: DEFAULT_CLOUD_PALETTE,
  listView: "cloud",
};

/** 設定と対象ページの body の font-family から、字形表示の書体を決める */
export function resolveGlyphStyle(setting: Settings["glyphStyle"], bodyFontFamily: string): GlyphStyle {
  return setting === "auto" ? detectGlyphStyle(bodyFontFamily) : setting;
}

const KEY = "settings";

/** なくした項目（保存してあっても読み捨てる） */
const REMOVED_KEYS = ["autoCompounds"] as const;

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.sync.get(KEY))[KEY] as Partial<Settings> | undefined;
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    ...stored,
    colors: loadColors(stored?.colors),
  };
  for (const k of REMOVED_KEYS) delete (settings as unknown as Record<string, unknown>)[k];
  return settings;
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
