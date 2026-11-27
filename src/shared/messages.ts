// サイドパネル ↔ Content Script のメッセージ。runtime.Port（name: PORT_NAME）で送受信する。
// サイドパネルは分析中のタブとのポートを開いたままにし、ページの変更通知を受け取る。
// ポートが切れたら（ページ遷移・再読み込み）、Content Script は破棄されている。

import type { ExtractOptions } from "@/src/content/extract";
import type { TextStats } from "@/src/core/stats";

export const PORT_NAME = "mojilytics";

/** Content Script のファイル（WXT が entrypoints/content.ts から生成する） */
export const CONTENT_SCRIPT_FILE = "content-scripts/content.js";

export type PanelToContent = { type: "analyze"; options: ExtractOptions };

export interface PageInfo {
  url: string;
  title: string;
  /** body の font-family（spec 8.4 の書体判定に使う） */
  bodyFontFamily: string;
}

export interface AnalysisResult {
  page: PageInfo;
  stats: TextStats;
  /** 抽出したテキストノードの数 */
  textNodes: number;
  /** 抽出と集計にかかった時間（ms） */
  elapsedMs: number;
}

/** Service Worker → サイドパネル（chrome.runtime.sendMessage） */
export type BackgroundToPanel = { type: "actionClicked"; tabId?: number };

export type ContentToPanel =
  | ({ type: "analysis" } & AnalysisResult)
  | { type: "pageChanged" }
  | { type: "error"; message: string };
