// サイドパネル ↔ Content Script のメッセージ。runtime.Port（name: PORT_NAME）で送受信する。
// サイドパネルは分析中のタブとのポートを開いたままにし、ページの変更通知を受け取る。
// ポートが切れたら（ページ遷移・再読み込み）、Content Script は破棄されている。

import type { ExtractOptions } from "@/src/content/extract";
import type { TextStats } from "@/src/core/stats";
import type { HighlightRequest } from "@/src/core/highlight-classes";
import type { SearchOptions } from "@/src/core/search";
import type { VariantSet } from "@/src/core/variants";

export const PORT_NAME = "mojilytics";

/** Content Script のファイル（WXT が entrypoints/content.ts から生成する） */
export const CONTENT_SCRIPT_FILE = "content-scripts/content.js";

export type PanelToContent =
  | { type: "analyze"; options: ExtractOptions }
  /** 漢字分類のハイライトを置き換える。requests が空ならハイライトを消す */
  | { type: "highlight"; requests: HighlightRequest[] }
  /** 検索してヒットをハイライトし、最初のヒットへスクロールする。query が空なら検索のハイライトを消す */
  | { type: "search"; query: string; options: SearchOptions }
  /** index 番目のヒットを選び、そこへスクロールする */
  | { type: "focusHit"; index: number };

/** ヒット一覧に表示する 1 件（前後の文字付き） */
export interface SearchHitView {
  before: string;
  match: string;
  after: string;
}

/** サイドパネルへ送るヒットの数の上限（ハイライトはすべてのヒットに付ける） */
export const MAX_LISTED_HITS = 1000;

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

/**
 * クリップボードへのコピーの依頼（chrome.runtime.sendMessage。応答はコピーできたかの boolean）。
 * copyText: サイドパネル・ポップアップ → Service Worker（navigator.clipboard が失敗したとき）
 * offscreenCopy: Service Worker → Offscreen Document
 */
export type ClipboardMessage = { type: "copyText"; text: string } | { type: "offscreenCopy"; text: string };

/** Content Script → 異体字ポップアップ（iframe の URL のハッシュに JSON で入れる） */
export interface PopupData {
  set: VariantSet;
  /** 対象ページの body の font-family（書体の判定に使う） */
  bodyFontFamily: string;
}

/** 異体字ポップアップ → Content Script（window.postMessage） */
export type PopupToContent = { mojilytics: "popup"; type: "size"; height: number } | { mojilytics: "popup"; type: "close" };

/** 異体字ポップアップのページ（web_accessible_resources に登録する） */
export const POPUP_PAGE = "variant-popup.html";

export type ContentToPanel =
  | ({ type: "analysis" } & AnalysisResult)
  | { type: "pageChanged" }
  /** ハイライトした Range の数。truncated は上限（MAX_RANGES）で打ち切ったか */
  | { type: "highlighted"; ranges: number; truncated: boolean }
  /**
   * 検索結果。total はヒット数、hits は先頭から MAX_LISTED_HITS 件まで。
   * truncated はヒット数の上限（MAX_HITS）で打ち切ったか。error は正規表現が不正なときのメッセージ
   */
  | { type: "searchResult"; query: string; total: number; truncated: boolean; hits: SearchHitView[]; error?: string }
  | { type: "error"; message: string };
