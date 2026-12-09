// ブロックの区切りと、日本語・英語の区間の切り分け（spec 9.2）。
//
// - ブロック: 抽出したテキストの改行（ブロックの境界に入れた仮の改行と、テキストノードの中の改行）で区切る
// - 英単語: ラテン文字か数字で始まり、ラテン文字・数字・' ’ - . _ が続く並びで、ラテン文字を 1 字以上含むもの
// - 英語の区間: 英単語と、それをつなぐ「半角の空白と句読点・括弧」からなる最長の並び。日本語の句読点や全角の空白はつながない
// - URL とメールアドレスはどちらの区間にも入れない（数えない。spec 9.2）

export type Lang = "ja" | "en";

export interface Span {
  lang: Lang;
  /** 元のテキスト上の位置 [start, end) */
  start: number;
  end: number;
}

/** text を改行で区切ったブロック [start, end) の一覧（空のブロックは除く） */
export function blocks(text: string): [number, number][] {
  const out: [number, number][] = [];
  let s = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text.charCodeAt(i) === 10 || text.charCodeAt(i) === 13) {
      if (i > s) out.push([s, i]);
      s = i + 1;
    }
  }
  return out;
}

const URL_RE = /https?:\/\/[!-~]+/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
/** URL の末尾に付いた句読点・閉じ括弧は URL に含めない */
const URL_TRAILING = /[.,;:!?)\]}'"]+$/;

/** 英語の区間の末尾に含める句読点・閉じ括弧（最後の英単語の直後にあるもの） */
const TRAILING = new Set([...".!?,;:)]}\"'”’"].map((c) => c.codePointAt(0)!));

const NON_ASCII_LATIN_OR_DIGIT = /[\p{Script=Latin}\p{Nd}]/u;
const NON_ASCII_LATIN = /\p{Script=Latin}/u;
/** 英単語をつなぐ文字（半角の空白・句読点・括弧など。英単語の中の ' - . はここでも扱う） */
const SEP_EXTRA = new Set([0xa0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2013, 0x2014, 0x2026].map((c) => c));

function isLatinOrDigit(cp: number): boolean {
  if (cp < 0x80) return (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
  return NON_ASCII_LATIN_OR_DIGIT.test(String.fromCodePoint(cp));
}

function isLatin(cp: number): boolean {
  if (cp < 0x80) return (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
  return NON_ASCII_LATIN.test(String.fromCodePoint(cp));
}

/** 英単語の途中に入れる文字: ' ’ - . _ */
function isWordInner(cp: number): boolean {
  return cp === 0x27 || cp === 0x2019 || cp === 0x2d || cp === 0x2e || cp === 0x5f;
}

/** 英単語をつなぐ文字: 半角の空白・タブ、ASCII の記号、NBSP、‘’“”–—… */
function isSep(cp: number): boolean {
  if (cp === 0x20 || cp === 0x09) return true;
  if (cp < 0x80) return (cp >= 0x21 && cp <= 0x2f) || (cp >= 0x3a && cp <= 0x40) || (cp >= 0x5b && cp <= 0x60) || (cp >= 0x7b && cp <= 0x7e);
  return SEP_EXTRA.has(cp);
}

/** URL・メールアドレスの範囲（ブロックの中の位置 [start, end)。昇順・重なりなし） */
function excludedRanges(block: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const re of [URL_RE, EMAIL_RE]) {
    re.lastIndex = 0;
    for (let m = re.exec(block); m; m = re.exec(block)) {
      const trimmed = m[0].replace(URL_TRAILING, "");
      ranges.push([m.index, m.index + trimmed.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push(r);
  }
  return merged;
}

/** ブロック text[start, end) を、日本語の区間と英語の区間に分ける（位置の昇順。URL・メールアドレスの部分は含めない） */
export function splitBlock(text: string, start: number, end: number): Span[] {
  const block = text.slice(start, end);
  const excluded = excludedRanges(block);
  const en: [number, number][] = [];

  let spanStart = -1;
  /** 区間の終わり（最後の英単語の終わり） */
  let spanEnd = -1;
  /** 英単語の後の数字（次の英単語が来るか、日本語の文字に接していなければ区間に入れる） */
  let pendingNumEnd = -1;

  const flush = (limit: number, touchingOther: boolean) => {
    if (spanStart < 0) return;
    let e = spanEnd;
    if (pendingNumEnd > e && !(touchingOther && pendingNumEnd === limit)) e = pendingNumEnd;
    while (e < limit) {
      const cp = block.codePointAt(e)!;
      if (!TRAILING.has(cp)) break;
      e += cp > 0xffff ? 2 : 1;
    }
    en.push([spanStart, e]);
    spanStart = spanEnd = pendingNumEnd = -1;
  };

  let ex = 0;
  let i = 0;
  while (i < block.length) {
    const range = excluded[ex];
    if (range && i >= range[0]) {
      flush(range[0], false);
      i = range[1];
      ex++;
      continue;
    }
    const cp = block.codePointAt(i)!;
    if (isLatinOrDigit(cp)) {
      // 英単語の並び。末尾の ' - . _ は単語に含めない（区間をつなぐ文字として扱う）
      let j = i;
      let lastAlnumEnd = i;
      let hasLetter = false;
      const limit = range ? range[0] : block.length;
      while (j < limit) {
        const c = block.codePointAt(j)!;
        const len = c > 0xffff ? 2 : 1;
        if (isLatinOrDigit(c)) {
          if (!hasLetter && isLatin(c)) hasLetter = true;
          j += len;
          lastAlnumEnd = j;
        } else if (isWordInner(c)) j += len;
        else break;
      }
      if (hasLetter) {
        if (spanStart < 0) spanStart = i;
        spanEnd = lastAlnumEnd;
        pendingNumEnd = -1;
      } else if (spanStart >= 0) pendingNumEnd = lastAlnumEnd;
      i = lastAlnumEnd;
      continue;
    }
    if (isSep(cp)) {
      i += 1;
      continue;
    }
    flush(i, true);
    i += cp > 0xffff ? 2 : 1;
  }
  flush(block.length, false);

  // 英語の区間と除外する範囲の間を、日本語の区間にする（空白だけの区間は除く）
  const spans: Span[] = [];
  const cuts = [...en.map(([s, e]) => ({ s, e, lang: "en" as const })), ...excluded.map(([s, e]) => ({ s, e, lang: null }))].sort((a, b) => a.s - b.s);
  let pos = 0;
  const pushJa = (s: number, e: number) => {
    if (e > s && /\S/.test(block.slice(s, e))) spans.push({ lang: "ja", start: start + s, end: start + e });
  };
  for (const c of cuts) {
    pushJa(pos, c.s);
    if (c.lang) spans.push({ lang: c.lang, start: start + c.s, end: start + c.e });
    pos = Math.max(pos, c.e);
  }
  pushJa(pos, block.length);
  return spans;
}
