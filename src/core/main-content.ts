// 本文の自動検出（spec 3.5）のうち、DOM に依存しない部分: ブロックごとの文字の数から、本文の要素を選ぶ。
// 要素の型と親のたどり方は呼び出し側が渡す（Content Script では DOM の要素、単体テストでは仮の木）。
//
// 1. 「文章のブロック」: 20 字以上・リンクの中の文字が半分以下・句読点が 1 つ以上のブロック。リンクの外の文字数を重みとする
// 2. 重みを、ブロックとその祖先すべてに足す
// 3. 重みの合計の 85% 以上を持つ要素のうち、いちばん深いものを本文とする。合計が 200 字未満なら見つからなかったとする

export interface BlockStats<T> {
  /** ブロックの入れ物（spec 3.5） */
  node: T;
  /** 文字数（空白を除く。UTF-16 単位） */
  chars: number;
  /** そのうちリンクの中の文字数 */
  linkChars: number;
  /** 句読点の数（measureText） */
  punct: number;
}

export interface MainPick<T> {
  node: T;
  /** 本文の要素の中の、文章のブロックの重み */
  prose: number;
  /** ページ全体の、文章のブロックの重み */
  total: number;
}

/** 文章のブロックとみなす最小の文字数 */
export const MIN_PROSE_BLOCK_CHARS = 20;
/** 文章のブロックとみなす、リンクの中の文字の割合の上限 */
export const MAX_PROSE_LINK_SHARE = 0.5;
/** 本文の要素が持つ、文章のブロックの重みの割合 */
export const MAIN_SHARE = 0.85;
/** 文章のブロックの重みの合計がこれより少なければ、本文は見つからなかったとする */
export const MIN_MAIN_PROSE = 200;

/** 全角の句読点「。、．，！？」 */
const JA_PUNCTUATION = new Set([0x3002, 0x3001, 0xff0e, 0xff0c, 0xff01, 0xff1f]);
/** 後ろに空白か行末が続くときだけ句読点とする「. , ! ?」（「U.S.A」「3.14」の中の点は数えない） */
const EN_PUNCTUATION = new Set([0x2e, 0x2c, 0x21, 0x3f]);

/** JavaScript の正規表現の \s と同じ空白か */
function isSpace(c: number): boolean {
  return (
    c === 0x20 ||
    (c >= 0x09 && c <= 0x0d) ||
    c === 0xa0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  );
}

/**
 * text の [start, end) の、空白を除いた文字数（UTF-16 単位）と句読点の数。句読点は「。、．，！？」と、後ろに空白か
 * 範囲の終わりが続く「. , ! ?」。ページのすべてのテキストノードで呼ぶので、部分文字列や正規表現を使わずに数える
 */
export function measureText(text: string, start = 0, end = text.length): { chars: number; punct: number } {
  let chars = 0;
  let punct = 0;
  for (let i = start; i < end; i++) {
    const c = text.charCodeAt(i);
    if (isSpace(c)) continue;
    chars++;
    if (JA_PUNCTUATION.has(c) || (EN_PUNCTUATION.has(c) && (i + 1 === end || isSpace(text.charCodeAt(i + 1))))) punct++;
  }
  return { chars, punct };
}

export function isProseBlock(b: Omit<BlockStats<unknown>, "node">): boolean {
  return b.chars >= MIN_PROSE_BLOCK_CHARS && b.linkChars <= b.chars * MAX_PROSE_LINK_SHARE && b.punct >= 1;
}

/** 本文の要素を選ぶ。見つからなければ null */
export function pickMainContainer<T>(blocks: Iterable<BlockStats<T>>, parentOf: (node: T) => T | null): MainPick<T> | null {
  const weight = new Map<T, number>();
  let total = 0;
  for (const b of blocks) {
    if (!isProseBlock(b)) continue;
    const w = b.chars - b.linkChars;
    total += w;
    for (let n: T | null = b.node; n !== null; n = parentOf(n)) weight.set(n, (weight.get(n) ?? 0) + w);
  }
  if (total < MIN_MAIN_PROSE) return null;
  // 割合が半分を超えるので、条件を満たす要素は 1 本の祖先の列に並ぶ。ほかの候補の祖先でないものが、いちばん深い
  const threshold = total * MAIN_SHARE;
  const candidates = [...weight].filter(([, w]) => w >= threshold);
  const ancestors = new Set<T>();
  for (const [node] of candidates) for (let p = parentOf(node); p !== null; p = parentOf(p)) ancestors.add(p);
  const deepest = candidates.find(([node]) => !ancestors.has(node));
  return deepest ? { node: deepest[0], prose: deepest[1], total } : null;
}
