// サイドパネル ↔ Content Script のメッセージ。runtime.Port（name: PORT_NAME）で送受信する。
// サイドパネルは分析中のタブとのポートを開いたままにし、ページの変更通知を受け取る。
// ポートが切れたら（ページ遷移・再読み込み）、Content Script は破棄されている。
// 解析 Worker（単語の分割）とは postMessage で送受信する（spec 12.5・12.8）。

import type { ExtractOptions } from "@/src/content/extract";
import type { TextStats } from "@/src/core/stats";
import type { HighlightClassId, HighlightRequest } from "@/src/core/highlight-classes";
import type { SearchOptions } from "@/src/core/search";
import type { VariantSet } from "@/src/core/variants";
import type { TokenTable } from "@/src/core/word/token-table";

export const PORT_NAME = "mojilytics";

/** Content Script のファイル（WXT が entrypoints/content.ts から生成する） */
export const CONTENT_SCRIPT_FILE = "content-scripts/content.js";

/** 分析する範囲。all: ページ全体 / main: 本文（自動で見つける。spec 3.5） / selection: ページで選択した部分 */
export type AnalysisScope = "all" | "main" | "selection";

export type PanelToContent =
  /**
   * scope が selection のときは、いま選択している範囲を数える。選択がなければ、前回分析した範囲がまだあればそれを数える。
   * main のときは本文を見つけて数える。見つからなければページ全体を数える
   */
  | { type: "analyze"; options: ExtractOptions; scope: AnalysisScope }
  /**
   * 漢字分類のハイライトを置き換える。requests が空ならハイライトを消す。seq は応答にそのまま返す（古い応答を捨てるため）。
   * scrollTo を指定すると、その分類の最初の文字が画面に見えていなければ、そこへスクロールする
   */
  | { type: "highlight"; requests: HighlightRequest[]; seq: number; scrollTo?: HighlightClassId }
  // 以下の 4 つは「出現」のハイライト（spec 12.4）。検索のヒットと単語・フレーズの出現のどちらか 1 つだけを付ける。
  // seq は出現の要求の続き番号（漢字分類の highlight とは別）。Content Script は、いま付けている出現の番号を覚えておく
  /** 検索してヒットをハイライトし、最初のヒットへスクロールする。query が空なら出現のハイライトを消す */
  | { type: "search"; query: string; options: SearchOptions; seq: number }
  /**
   * 単語・フレーズ・共起語の出現をハイライトし、focus 番目を選ぶ（scroll が真ならそこへスクロールする）。intervals は [start0, end0, start1, end1, …]。
   * extractionId が Content Script の最新の抽出と違えば無視する（位置がずれるため）
   */
  | { type: "highlightWord"; extractionId: number; intervals: number[]; focus: number; scroll: boolean; seq: number }
  /**
   * index 番目の出現を選び、そこへスクロールする。seq は、移動する出現を付けた要求（search・highlightWord）の番号。
   * いま付けている出現の番号と違えば無視する（パネルが古い一覧を見て送ったもの）
   */
  | { type: "focusOccurrence"; index: number; seq: number }
  /** 出現のハイライトを消す（漢字分類のハイライトは消さない） */
  | { type: "clearOccurrences" }
  /** 本文として数えた文字に色を付ける（show が偽なら消す）。色を付けるときは本文の先頭へスクロールする（spec 3.5） */
  | { type: "showMainArea"; show: boolean };

/** ヒット一覧に表示する 1 件（前後の文字付き） */
export interface SearchHitView {
  before: string;
  match: string;
  after: string;
  /** 日本の異体字の同一視によって一致した（一覧に「異体字で一致」と表示する） */
  jpVariant?: boolean;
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
  /** 抽出の番号。抽出のたびに増える。単語の出現のハイライトの要求に付けて返す（spec 12.7） */
  extractionId: number;
  page: PageInfo;
  /** 数えた範囲。本文を求めて見つからなかったときは all で、mainNotFound が真 */
  scope: AnalysisScope;
  mainNotFound: boolean;
  stats: TextStats;
  /** 抽出したテキスト（ブロックの境界に改行を入れたもの）。単語の解析に渡す（spec 12.6・12.7） */
  text: string;
  /** 抽出したテキストノードの数 */
  textNodes: number;
  /** 抽出と集計にかかった時間（ms。本文を見つける時間を含む） */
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
  /** 選んだ字のカードにフォーカスを置くか（編集できる領域の文字では置かない。カーソルを奪わないため） */
  focus: boolean;
}

/** 異体字ポップアップ → Content Script（window.postMessage） */
export type PopupToContent = { mojilytics: "popup"; type: "size"; height: number } | { mojilytics: "popup"; type: "close" };

/** 異体字ポップアップのページ（web_accessible_resources に登録する） */
export const POPUP_PAGE = "variant-popup.html";

export type PageChangeReason = "content" | "url" | "selection";

export type ContentToPanel =
  | ({ type: "analysis" } & AnalysisResult)
  /**
   * 分析した後にページが変わった。content: 数える文字が変わった / url: 同じタブの中で別の画面に移った（SPA の画面の切り替え）/
   * selection: 選択部分を分析した後に、別の範囲を選んだ（選択を解除しただけでは送らない）
   */
  | { type: "pageChanged"; reason: PageChangeReason }
  /** 選択部分を分析しようとしたが、数えられない。none: 選択がない / empty: 選択した部分に数える文字がない */
  | { type: "noSelection"; reason: "none" | "empty" }
  /** 漢字分類のハイライトの結果。ranges はハイライトした Range の数。truncated は上限（MAX_RANGES）で打ち切ったか */
  | { type: "highlighted"; seq: number; ranges: number; truncated: boolean; elapsedMs: number }
  /** 単語の出現のハイライトの結果（highlightWord への応答）。total は出現の数 */
  | { type: "wordHighlighted"; seq: number; total: number; ranges: number; truncated: boolean }
  /**
   * 検索結果。total はヒット数、hits は先頭から MAX_LISTED_HITS 件まで。
   * truncated はヒット数の上限（MAX_HITS）で打ち切ったか。error は正規表現が不正なときのメッセージ
   */
  | {
      type: "searchResult";
      seq: number;
      query: string;
      total: number;
      truncated: boolean;
      hits: SearchHitView[];
      error?: string;
      /** Content Script 内の処理時間（ms） */
      elapsedMs?: number;
    }
  | { type: "error"; message: string };

/** サイドパネル → 解析 Worker（spec 12.8。wordlytics と同じ） */
export type PanelToWorker =
  /** 辞書とモデルを読み込む。dictUrl は辞書のフォルダーの URL（末尾は /） */
  | { type: "init"; dictUrl: string }
  /** text を単語に分割する。新しい要求が来たら、古い要求の解析は打ち切る */
  | { type: "analyze"; seq: number; extractionId: number; text: string };

/** 解析 Worker → サイドパネル */
export type WorkerToPanel =
  /** 辞書とモデルの読み込みが終わった。loadMs は読み込みにかかった時間 */
  | { type: "ready"; versions: Record<string, string>; loadMs: number }
  /** 解析の進捗（done / total 文字） */
  | { type: "progress"; seq: number; done: number; total: number }
  /** 解析の結果（単語の表。型付き配列は Transferable で渡す）。elapsedMs は解析にかかった時間 */
  | { type: "result"; seq: number; table: TokenTable; elapsedMs: number }
  | { type: "error"; seq?: number; message: string };
