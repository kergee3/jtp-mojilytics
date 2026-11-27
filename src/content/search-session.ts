// ページ上の検索（spec 7 章）: 検索、ヒットのハイライト、選んだヒットへのスクロール。

import { contextOf, normalizeText, search, SearchError, type Normalized, type SearchHit, type SearchOptions } from "@/src/core/search";
import { MAX_LISTED_HITS, type ContentToPanel } from "@/src/shared/messages";
import type { Extracted } from "./extract";
import { Highlighter } from "./highlight";

/** 検索のハイライトは分類のハイライト（priority 1〜9）より上に出す */
const HIT_LAYER = { name: "mojilytics-search", priority: 100, color: "", css: "background-color: #ffe066; color: #000;" };
const CURRENT_LAYER = { name: "mojilytics-search-current", priority: 101, color: "", css: "background-color: #ff9632; color: #000;" };

type SearchResultMessage = Extract<ContentToPanel, { type: "searchResult" }>;

export class SearchSession {
  private readonly hitHighlighter = new Highlighter();
  private readonly currentHighlighter = new Highlighter();
  private extracted: Extracted | null = null;
  /** 正規化したテキストのキャッシュ（正規化に関わるオプションが同じなら使い回す） */
  private normalized: { key: string; value: Normalized } | null = null;
  private hits: SearchHit[] = [];

  /** 抽出し直したら呼ぶ。古い Range とキャッシュを捨てる */
  reset(extracted: Extracted | null) {
    this.clear();
    this.extracted = extracted;
    this.normalized = null;
  }

  clear() {
    this.hitHighlighter.clear();
    this.currentHighlighter.clear();
    this.hits = [];
  }

  run(query: string, options: SearchOptions): SearchResultMessage {
    this.clear();
    const empty: SearchResultMessage = { type: "searchResult", query, total: 0, truncated: false, hits: [] };
    const ex = this.extracted;
    if (!ex || !query) return empty;

    const key = `${options.variants}/${options.kana}/${options.width}`;
    if (this.normalized?.key !== key) this.normalized = { key, value: normalizeText(ex.text, options) };
    let result: { hits: SearchHit[]; truncated: boolean };
    try {
      result = search(ex.text, this.normalized.value, query, options);
    } catch (e) {
      if (e instanceof SearchError) return { ...empty, error: e.message };
      throw e;
    }
    this.hits = result.hits;
    this.hitHighlighter.apply(ex, [{ ...HIT_LAYER, intervals: this.hits.map((h) => [h.start, h.end]) }]);
    if (this.hits.length > 0) this.focus(0);
    return {
      type: "searchResult",
      query,
      total: this.hits.length,
      truncated: result.truncated,
      hits: this.hits.slice(0, MAX_LISTED_HITS).map((h) => contextOf(ex.text, h)),
    };
  }

  /** index 番目のヒットを強調し、画面の中央へスクロールする */
  focus(index: number) {
    const ex = this.extracted;
    const hit = this.hits[index];
    if (!ex || !hit) return;
    this.currentHighlighter.apply(ex, [{ ...CURRENT_LAYER, intervals: [[hit.start, hit.end]] }]);
    scrollToOffset(ex, hit.start);
  }
}

/** 連結文字列上の位置 pos の文字が画面の中央に来るようにスクロールする */
function scrollToOffset(ex: Extracted, pos: number) {
  const seg = ex.segments.find((s) => pos >= s.start && pos < s.end);
  if (!seg) return;
  const el = seg.node.parentElement;
  if (!el) return;
  // スクロールできる親要素（とその外側）を動かしてから、文字の位置で細かく合わせる
  el.scrollIntoView({ block: "center", inline: "nearest" });
  const range = seg.node.ownerDocument.createRange();
  range.setStart(seg.node, pos - seg.start);
  range.setEnd(seg.node, Math.min(pos - seg.start + 1, seg.node.length));
  const rect = range.getBoundingClientRect();
  const win = seg.node.ownerDocument.defaultView;
  if (win && rect.height > 0) win.scrollBy({ top: rect.top - win.innerHeight / 2 });
}
