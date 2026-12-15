// ページ上の検索（spec 7 章）: 検索、ヒットのハイライト、選んだヒットへのスクロール。
// ヒットの中の AJ1 異体字グループの文字には特別ハイライトを付け、クリックされた文字を判定する（spec 8.1・8.2）。
// 2.0.0 から、単語・フレーズの出現も同じハイライトで付ける（spec 11.3。検索のヒットと出現のどちらか 1 つだけ）。

import { contextOf, normalizeText, search, SearchError, type Normalized, type SearchHit, type SearchOptions } from "@/src/core/search";
import { graphemes } from "@/src/core/segment";
import { charTypeOf } from "@/src/core/char-type";
import { kanjiInfo, type Aj1Role } from "@/src/core/kanji-db";
import { variantSetOf, type VariantSet } from "@/src/core/variants";
import { MAX_LISTED_HITS, type ContentToPanel } from "@/src/shared/messages";
import { rangeOf, scrollToOffset, trimToSegments, type Extracted, type TextSegment } from "./extract";
import { Highlighter } from "./highlight";

/** 検索のハイライトは分類のハイライト（priority 1〜10）より上に出す */
const HIT_LAYER = { name: "mojilytics-search", priority: 100, color: "", css: "background-color: #ffe066; color: #000;" };
const CURRENT_LAYER = { name: "mojilytics-search-current", priority: 101, color: "", css: "background-color: #ff9632; color: #000;" };
/**
 * 特別ハイライト（spec 8.1）。背景は検索のハイライトのまま、文字色と下線で示す。代表字は実線、異体字は点線。
 * ::highlight() では cursor などは指定できないので、色と下線の種類で区別する
 */
const AJ1_REP_LAYER = {
  name: "mojilytics-search-aj1-rep",
  priority: 102,
  color: "",
  css: "color: #a0003c; text-decoration: underline solid 2px #a0003c;",
};
const AJ1_VARIANT_LAYER = {
  name: "mojilytics-search-aj1-variant",
  priority: 102,
  color: "",
  css: "color: #a0003c; text-decoration: underline dotted 3px #a0003c;",
};

/** 検索結果（seq と処理時間は呼び出し側で付ける） */
type SearchResultMessage = Omit<Extract<ContentToPanel, { type: "searchResult" }>, "seq" | "elapsedMs">;

/** ヒットの中の AJ1 異体字グループの文字。位置は連結文字列上の [start, end) */
interface Aj1Char {
  start: number;
  end: number;
  g: string;
  role: Exclude<Aj1Role, "none">;
}

export interface ClickedVariant {
  set: VariantSet;
  /** クリックされた文字の矩形（その文字がある文書のビューポート座標） */
  rect: DOMRect;
}

export class SearchSession {
  private readonly hitHighlighter = new Highlighter();
  private readonly currentHighlighter = new Highlighter();
  private readonly aj1Highlighter = new Highlighter();
  private extracted: Extracted | null = null;
  /** ページの漢字の出現回数（候補ごとの出現回数に使う） */
  private frequency: [string, number][] = [];
  /** 正規化したテキストのキャッシュ（正規化に関わるオプションが同じなら使い回す） */
  private normalized: { key: string; value: Normalized } | null = null;
  private hits: SearchHit[] = [];
  private aj1Chars: Aj1Char[] = [];
  private segmentByNode: Map<Node, TextSegment> | null = null;

  /** 抽出し直したら呼ぶ。古い Range とキャッシュを捨てる */
  reset(extracted: Extracted | null, frequency: [string, number][] = []) {
    this.clear();
    this.extracted = extracted;
    this.frequency = frequency;
    this.normalized = null;
    this.segmentByNode = null;
  }

  /**
   * 文字が同じまま抽出し直した結果に差し替え、ヒット・今のヒット・異体字のハイライトを新しいテキストノードに付け直す
   * （ビューアーの表示の切り替え。spec 20 章）。ヒットの位置と正規化したテキストはそのまま使う。スクロールはしない
   */
  rebind(extracted: Extracted) {
    this.extracted = extracted;
    this.segmentByNode = null;
    this.hitHighlighter.reapply(extracted);
    this.currentHighlighter.reapply(extracted);
    this.aj1Highlighter.reapply(extracted);
  }

  clear() {
    this.hitHighlighter.clear();
    this.currentHighlighter.clear();
    this.aj1Highlighter.clear();
    this.hits = [];
    this.aj1Chars = [];
  }

  run(query: string, options: SearchOptions): SearchResultMessage {
    this.clear();
    const empty: SearchResultMessage = { type: "searchResult", query, total: 0, truncated: false, hits: [] };
    const ex = this.extracted;
    if (!ex || !query) return empty;

    const key = `${options.variants}/${options.jpVariants}/${options.kana}/${options.width}`;
    if (this.normalized?.key !== key) this.normalized = { key, value: normalizeText(ex.text, options) };
    let result: { hits: SearchHit[]; truncated: boolean };
    try {
      result = search(ex.text, this.normalized.value, query, options);
    } catch (e) {
      if (e instanceof SearchError) return { ...empty, error: e.message };
      throw e;
    }
    // ブロックの境界の改行にかかる端は内側に寄せ、改行だけの一致は数えない（正規表現の \s などで起きる。spec 3.3）
    this.hits = result.hits.flatMap((h) => {
      const r = trimToSegments(ex, h.start, h.end);
      return r ? [{ ...h, start: r[0], end: r[1] }] : [];
    });
    this.hitHighlighter.apply(ex, [{ ...HIT_LAYER, intervals: this.hits.map((h) => [h.start, h.end]) }]);
    this.aj1Chars = findAj1Chars(ex.text, this.hits);
    const intervalsOf = (role: Aj1Char["role"]) => this.aj1Chars.filter((c) => c.role === role).map((c): [number, number] => [c.start, c.end]);
    this.aj1Highlighter.apply(ex, [
      { ...AJ1_REP_LAYER, intervals: intervalsOf("rep") },
      { ...AJ1_VARIANT_LAYER, intervals: intervalsOf("variant") },
    ]);
    if (this.hits.length > 0) this.focus(0);
    return {
      type: "searchResult",
      query,
      total: this.hits.length,
      truncated: result.truncated,
      hits: this.hits.slice(0, MAX_LISTED_HITS).map((h) => ({ ...contextOf(ex.text, h), ...(h.jpVariant ? { jpVariant: true } : {}) })),
    };
  }

  /**
   * 単語・フレーズ・共起語の出現をハイライトし、focus 番目を選ぶ（spec 11.3）。検索のヒットと同じハイライトで付け、
   * 前の検索のヒットと異体字の特別ハイライトは消す（出現は 1 つだけ）。intervals は [start0, end0, start1, end1, …]
   */
  showOccurrences(intervals: number[], focus: number, scroll: boolean): { total: number; ranges: number; truncated: boolean } {
    this.clear();
    const ex = this.extracted;
    if (!ex) return { total: 0, ranges: 0, truncated: false };
    for (let i = 0; i + 1 < intervals.length; i += 2) this.hits.push({ start: intervals[i]!, end: intervals[i + 1]! });
    const result = this.hitHighlighter.apply(ex, [{ ...HIT_LAYER, intervals: this.hits.map((h) => [h.start, h.end]) }]);
    if (this.hits.length > 0) this.focus(Math.min(focus, this.hits.length - 1), scroll);
    return { total: this.hits.length, ...result };
  }

  /** index 番目のヒット（出現）を強調し、scroll が真なら画面の中央へスクロールする */
  focus(index: number, scroll = true) {
    const ex = this.extracted;
    const hit = this.hits[index];
    if (!ex || !hit) return;
    this.currentHighlighter.apply(ex, [{ ...CURRENT_LAYER, intervals: [[hit.start, hit.end]] }]);
    if (scroll) scrollToOffset(ex, hit.start);
  }

  /** 特別ハイライトした文字がある文書 */
  aj1Documents(): Set<Document> {
    const docs = new Set<Document>();
    const ex = this.extracted;
    if (!ex) return docs;
    for (const c of this.aj1Chars) {
      const seg = this.segmentAt(c.start);
      if (seg) docs.add(seg.node.ownerDocument);
    }
    return docs;
  }

  /** 文書 doc の座標 (x, y) にある特別ハイライトの文字（spec 8.2） */
  aj1CharAtPoint(doc: Document, x: number, y: number): ClickedVariant | null {
    const ex = this.extracted;
    if (!ex || this.aj1Chars.length === 0) return null;
    const caret = caretAt(doc, x, y, this.shadowRoots(doc));
    const seg = caret && this.segmentOf(caret.node);
    if (!caret || !seg) return null;
    // 選択部分を分析したとき、端のノードの範囲の外側は対象外
    if (caret.offset < seg.nodeStart || caret.offset > seg.nodeStart + seg.end - seg.start) return null;
    const pos = seg.start + caret.offset - seg.nodeStart;
    // 文字の右半分をクリックすると、caret は文字の後ろを指す。そのため pos で終わる文字と pos を含む文字の両方を調べる
    const i = lowerBound(this.aj1Chars, (c) => c.end >= pos);
    for (const c of this.aj1Chars.slice(i, i + 2)) {
      if (c.start > pos) continue;
      const range = rangeOf(ex, c.start, c.end);
      if (!range || !containsPoint(range, x, y)) continue;
      const set = variantSetOf(c.g, this.frequency);
      if (set) return { set, rect: range.getBoundingClientRect() };
    }
    return null;
  }

  private segmentOf(node: Node): TextSegment | undefined {
    if (!this.segmentByNode) this.segmentByNode = new Map(this.extracted?.segments.map((s) => [s.node, s]));
    return this.segmentByNode.get(node);
  }

  private segmentAt(pos: number): TextSegment | undefined {
    const segments = this.extracted?.segments ?? [];
    const i = lowerBound(segments, (s) => s.end > pos);
    return segments[i];
  }

  /** doc の中の Shadow DOM（closed を含む）。caretPositionFromPoint に渡すと、その中の位置も返す */
  private shadowRoots(doc: Document): ShadowRoot[] {
    const roots = new Set<ShadowRoot>();
    for (const s of this.extracted?.segments ?? []) {
      if (s.node.ownerDocument !== doc) continue;
      const root = s.node.getRootNode();
      if (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE) roots.add(root as ShadowRoot);
    }
    return [...roots];
  }
}

/** ヒットの中から AJ1 異体字グループに属する漢字を集める（位置の昇順） */
function findAj1Chars(text: string, hits: SearchHit[]): Aj1Char[] {
  const roleCache = new Map<string, Aj1Char["role"] | null>();
  const chars: Aj1Char[] = [];
  for (const hit of hits) {
    for (const { segment: g, index } of graphemes(text.slice(hit.start, hit.end))) {
      let role = roleCache.get(g);
      if (role === undefined) {
        const info = charTypeOf(g) === "kanji" ? kanjiInfo(g) : null;
        role = info?.group && info.aj1 !== "none" ? info.aj1 : null;
        roleCache.set(g, role);
      }
      if (role) chars.push({ start: hit.start + index, end: hit.start + index + g.length, g, role });
    }
  }
  return chars;
}

/** pred が真になる最初の要素の番号（pred は配列の途中から真になり続ける） */
function lowerBound<T>(items: T[], pred: (item: T) => boolean): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pred(items[mid]!)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** クリック位置の文字の位置。caretPositionFromPoint（Chrome 128 以降）がなければ caretRangeFromPoint を使う */
function caretAt(doc: Document, x: number, y: number, shadowRoots: ShadowRoot[]): { node: Node; offset: number } | null {
  const d = doc as Document & {
    caretPositionFromPoint?: (x: number, y: number, options?: { shadowRoots?: ShadowRoot[] }) => CaretPosition | null;
  };
  if (d.caretPositionFromPoint) {
    const p = d.caretPositionFromPoint(x, y, { shadowRoots });
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = doc.caretRangeFromPoint(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** Range の矩形のどれかが点 (x, y) を含むか（行末の余白のクリックを文字のクリックとみなさないため） */
function containsPoint(range: Range, x: number, y: number): boolean {
  for (const r of range.getClientRects()) {
    if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) return true;
  }
  return false;
}
