// CSS Custom Highlight API によるハイライト（spec 6 章）。DOM は書き換えない。
//
// - スタイルは Constructable Stylesheet（adoptedStyleSheets）で入れる。<style> 要素と違い、ページの CSP に妨げられない
// - ::highlight() の規則は、その文書（または Shadow DOM）のスタイルシートにあるものしか効かないので、
//   ハイライトする文字がある文書・Shadow DOM ごとにスタイルシートを入れる
// - CSS.highlights は文書ごとに別なので、同一オリジンの iframe の文字はその iframe の CSS.highlights に登録する

import type { Extracted } from "./extract";

export interface HighlightLayer {
  /** CSS.highlights のキー（::highlight() の引数） */
  name: string;
  color: string;
  /** 重なったときに優先する順（大きいほど優先） */
  priority: number;
  /** 連結文字列上の範囲 [start, end) の一覧（昇順・重なりなし） */
  intervals: [number, number][];
  /** ::highlight() の宣言。省略すると color から半透明の背景と下線を作る */
  css?: string;
}

type StyleScope = Document | ShadowRoot;

/** ハイライトの Range 数の上限（spec 6 章）。超えた分は表示しない */
export const MAX_RANGES = 50_000;

export class Highlighter {
  private readonly sheets = new Map<StyleScope, CSSStyleSheet>();
  private readonly docs = new Set<Document>();
  private readonly names = new Set<string>();
  /** 最後に付けた層（clear で捨てる。reapply が使う） */
  private layers: HighlightLayer[] | null = null;

  /** layers の内容でハイライトを置き換える */
  apply(extracted: Extracted, layers: HighlightLayer[]): { ranges: number; truncated: boolean } {
    this.clear();
    this.layers = layers;
    const roots = extracted.segments.map((s) => s.node.getRootNode() as StyleScope);
    const scopes = new Set<StyleScope>();
    let total = 0;
    let truncated = false;

    for (const layer of layers) {
      const byDoc = new Map<Document, Range[]>();
      for (const [start, end] of layer.intervals) {
        if (total >= MAX_RANGES) {
          truncated = true;
          break;
        }
        for (const { range, root } of rangesOf(extracted, roots, start, end)) {
          const doc = range.startContainer.ownerDocument!;
          if (!byDoc.has(doc)) byDoc.set(doc, []);
          byDoc.get(doc)!.push(range);
          scopes.add(root);
          total++;
        }
      }
      for (const [doc, ranges] of byDoc) {
        const highlights = doc.defaultView?.CSS.highlights;
        if (!highlights) continue;
        const h = new Highlight(...ranges);
        h.priority = layer.priority;
        highlights.set(layer.name, h);
        this.docs.add(doc);
        this.names.add(layer.name);
      }
    }

    const css = layers.map((l) => `::highlight(${l.name}) { ${l.css ?? defaultDeclarations(l.color)} }`).join("\n");
    for (const scope of scopes) this.adoptSheet(scope, css);
    return { ranges: total, truncated };
  }

  /**
   * 最後に付けた層を、抽出し直した結果に付け直す。文字（連結文字列）が同じで、テキストノードだけが入れ替わったとき
   * （ビューアーの表示の切り替え）に使う。範囲は連結文字列の位置なので、そのまま使える。何も付けていなければ何もしない
   */
  reapply(extracted: Extracted) {
    if (this.layers) this.apply(extracted, this.layers);
  }

  /** 登録したハイライトとスタイルシートをすべて取り除く */
  clear() {
    this.layers = null;
    for (const doc of this.docs) {
      const highlights = doc.defaultView?.CSS.highlights;
      if (!highlights) continue;
      for (const name of this.names) highlights.delete(name);
    }
    this.docs.clear();
    this.names.clear();
    for (const [scope, sheet] of this.sheets) {
      scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((s) => s !== sheet);
    }
    this.sheets.clear();
  }

  private adoptSheet(scope: StyleScope, css: string) {
    // iframe の文書は別のウィンドウのオブジェクトなので instanceof ではなく nodeType で判定する
    const doc = scope.nodeType === Node.DOCUMENT_NODE ? (scope as Document) : scope.ownerDocument;
    const win = doc?.defaultView;
    if (!win) return;
    // その文書のウィンドウの CSSStyleSheet で作る（別の文書で作ったシートは adopt できない）
    const sheet = new win.CSSStyleSheet();
    sheet.replaceSync(css);
    scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
    this.sheets.set(scope, sheet);
  }
}

function defaultDeclarations(color: string): string {
  // 背景は半透明にして文字を読めるようにし、色以外でも分かるよう下線も付ける
  return `background-color: ${color}55; text-decoration: underline 2px ${color};`;
}

/**
 * 連結文字列上の範囲 [start, end) を Range に変換する。
 * Range は文書・Shadow DOM の境界をまたげないので、ルートが変わるところで分ける。
 */
function* rangesOf(extracted: Extracted, roots: StyleScope[], start: number, end: number) {
  const { segments } = extracted;
  let i = findIndex(extracted, start);
  if (i < 0) return;
  while (i < segments.length && segments[i]!.start < end) {
    const first = i;
    const root = roots[i]!;
    while (i + 1 < segments.length && segments[i + 1]!.start < end && roots[i + 1] === root) i++;
    const s = segments[first]!;
    const e = segments[i]!;
    const range = s.node.ownerDocument.createRange();
    range.setStart(s.node, s.nodeStart + Math.max(start, s.start) - s.start);
    range.setEnd(e.node, e.nodeStart + Math.min(end, e.end) - e.start);
    yield { range, root };
    i++;
  }
}

/** pos を含むセグメントの番号（二分探索） */
function findIndex(extracted: Extracted, pos: number): number {
  const { segments } = extracted;
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid]!;
    if (pos < seg.start) hi = mid - 1;
    else if (pos >= seg.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}
