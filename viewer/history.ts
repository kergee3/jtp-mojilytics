// 戻る・進むとページ番号の表示（docs/viewer-spec.md 3.2）。ページの中へのリンクとページ番号での移動の前の位置を覚え、
// ツールバーの ← → とキーボードの ← → で戻る・進む。ブラウザーの履歴（history）は使わない（V-Q10）。
// 位置はスクロールの量ではなく、ツールバーの下端にある要素と、その上端からのずれで覚える（ウィンドウの幅を変えて行の折り返しが
// 変わっても、同じ段落に戻れる）

/** 戻る・進むの履歴。DOM に依存しない（単体テストの対象） */
export class JumpHistory<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(private readonly limit = 100) {}

  get canBack(): boolean {
    return this.past.length > 0;
  }

  get canForward(): boolean {
    return this.future.length > 0;
  }

  /** 移動する前の位置を覚える。進む先は消える（ブラウザーと同じ） */
  push(from: T) {
    this.past.push(from);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  /** 戻る先（なければ undefined）。今の位置は進む先に覚える */
  back(current: T): T | undefined {
    const to = this.past.pop();
    if (to !== undefined) this.future.push(current);
    return to;
  }

  /** 進む先（なければ undefined）。今の位置は戻る先に覚える */
  forward(current: T): T | undefined {
    const to = this.future.pop();
    if (to !== undefined) this.past.push(current);
    return to;
  }

  clear() {
    this.past = [];
    this.future = [];
  }
}

/** 画面の中の位置: ツールバーの下端にある要素と、その上端からのずれ（px）。要素がなければ（本文がない）スクロールの量 */
export interface ViewPosition {
  el: Element | null;
  offset: number;
}

/** 位置の目印にする要素（PDF のページの中の行・表・図と区切り、Markdown・貼り付けた内容の段落など、テキストの <pre>） */
const BLOCKS = "main#content .pdf-page > *, main#content .markdown-body > *, main#content > pre";

/** ツールバーの下端（ツールバーは上に固定） */
export function toolbarBottom(): number {
  return document.querySelector<HTMLElement>(".toolbar")?.offsetHeight ?? 0;
}

/** 並んだ要素のうち、上端が y 以下の最後のもの（なければ -1）。要素は上から順に並んでいる */
export function lastAtOrAbove(tops: (i: number) => number, count: number, y: number): number {
  let lo = 0;
  let hi = count - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tops(mid) <= y) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** 今の位置 */
export function currentPosition(): ViewPosition {
  const line = toolbarBottom();
  const blocks = document.querySelectorAll(BLOCKS);
  const i = lastAtOrAbove((k) => blocks[k]!.getBoundingClientRect().top, blocks.length, line);
  const el = blocks[Math.max(i, 0)];
  return el ? { el, offset: line - el.getBoundingClientRect().top } : { el: null, offset: window.scrollY };
}

/** 覚えた位置に戻す。要素がなくなっていれば（ほかのファイルを開いた）何もしない */
export function restorePosition(p: ViewPosition) {
  if (!p.el) {
    window.scrollTo({ top: p.offset, behavior: "instant" });
    return;
  }
  if (!p.el.isConnected) return;
  window.scrollTo({ top: p.el.getBoundingClientRect().top + window.scrollY - toolbarBottom() + p.offset, behavior: "instant" });
}

/** ページの区切りまで移動したとき、区切りがツールバーの下端より下に来る分（scrollToTarget の 8px と区切りの上の余白） */
const PAGE_SLACK = 32;

/**
 * 今見ている PDF のページの番号（0 から）。ツールバーの下端の少し下（ページの区切りまでスクロールしたときの余白を含む）に
 * 上端があるページのうち、最後のもの。いちばん下までスクロールしたときは最後のページ（短い最後のページは、上端を
 * ツールバーの下まで動かせないので、番号で移動しても前のページの番号になってしまう）
 */
export function currentPdfPage(): number {
  const pages = document.querySelectorAll<HTMLElement>("main#content .pdf-page");
  const root = document.documentElement;
  if (pages.length && window.scrollY > 0 && window.scrollY + window.innerHeight >= root.scrollHeight - 2) return pages.length - 1;
  return Math.max(0, lastAtOrAbove((k) => pages[k]!.getBoundingClientRect().top, pages.length, toolbarBottom() + PAGE_SLACK));
}

/** ページ番号の入力（全角の数字も受け付ける）。1〜count に収める。数でなければ null */
export function parsePageNumber(input: string, count: number): number | null {
  const n = Number.parseInt(input.normalize("NFKC").trim(), 10);
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.max(n, 1), count);
}
