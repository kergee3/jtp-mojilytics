// テキスト検索（spec 7 章）。DOM に依存しない部分。
//
// 検索オプションに応じてページのテキストと検索語を正規化し、正規化後の文字列で照合する。
// 正規化で文字列の長さが変わる（IVS を取り除く、ｶﾞ → ガ など）ので、
// 正規化後の位置から元の位置へ戻す対応表を作り、ヒットの位置を元のテキストの位置で返す。

import { isIvs } from "./segment";
import { standaloneBaseOf } from "./kanji-db";
import jpVariantsJson from "@/src/data/jp-variants.json";

export interface SearchOptions {
  /** 異体字を同一視する（IVS を無視し、単独コードポイントの異体字を基底字とみなす） */
  variants: boolean;
  /**
   * variants が真のとき、日本の異体字（新字体・旧字体、人名用漢字の異体字、互換漢字、人名・地名の異体字）も同一視する。
   * 検索タブではなく設定で指定する（spec 7.1・5.6）
   */
  jpVariants: boolean;
  /** ひらがなとカタカナを同一視する */
  kana: boolean;
  /** 全角と半角を同一視する（英数字・記号・カナ） */
  width: boolean;
  /** 大文字と小文字を区別する */
  caseSensitive: boolean;
  /** 検索語を正規表現として扱う */
  regex: boolean;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  variants: true,
  jpVariants: false,
  kana: false,
  width: false,
  caseSensitive: false,
  regex: false,
};

/** 文字の一覧から 1 字を検索するときのオプション。同一視をせず、その字だけに一致させる（ヒット数が一覧の出現回数と一致する） */
export const EXACT_SEARCH_OPTIONS: SearchOptions = {
  variants: false,
  jpVariants: false,
  kana: false,
  width: false,
  caseSensitive: true,
  regex: false,
};

export interface Normalized {
  text: string;
  /** 正規化後の i 番目（UTF-16 単位）を作った元の文字の開始位置 */
  starts: number[];
  /** 正規化後の i 番目を作った元の文字の終了位置（直後の取り除いた文字を含む） */
  ends: number[];
}

/** 検索結果の 1 件。位置は元のテキスト上の [start, end) */
export interface SearchHit {
  start: number;
  end: number;
  /** 日本の異体字の同一視によって一致した（それがなければ一致しない）ヒット */
  jpVariant?: boolean;
}

let jpVariantMap: Map<number, number> | null = null;

/** 日本の異体字なら、そのまとまりの代表の字のコードポイント（spec 5.6） */
export function jpVariantOf(cp: number): number | undefined {
  if (!jpVariantMap) {
    jpVariantMap = new Map(Object.entries(jpVariantsJson.map).map(([v, r]) => [v.codePointAt(0)!, r.codePointAt(0)!]));
  }
  return jpVariantMap.get(cp);
}

/** ヒット数の上限。超えた分は返さない */
export const MAX_HITS = 10_000;

const HALF_KANA_FIRST = 0xff61;
const HALF_KANA_LAST = 0xff9d;
const HALF_VOICED = 0xff9e; // ﾞ
const HALF_SEMI_VOICED = 0xff9f; // ﾟ

/**
 * 1 つのコードポイント（と次のコードポイント）を正規化する。
 * forPattern のときは正規表現の検索語なので、全角記号を半角にしない（（ → ( のようにメタ文字になるのを避ける）
 */
function normalizeCodePoint(cp: number, next: number | undefined, o: SearchOptions, forPattern: boolean): { out: string; consumed: number } {
  if (o.variants) {
    if (isIvs(cp)) return { out: "", consumed: 1 };
    const base = standaloneBaseOf(cp);
    if (base !== undefined) cp = base;
    if (o.jpVariants) cp = jpVariantOf(cp) ?? cp;
  }
  let out = String.fromCodePoint(cp);
  let consumed = 1;
  if (o.width) {
    if (cp >= HALF_KANA_FIRST && cp <= HALF_VOICED + 1) {
      // 半角カナ。濁点・半濁点が続けば 1 文字にまとめる（ｶﾞ → ガ）
      if (next === HALF_VOICED || next === HALF_SEMI_VOICED) {
        out = (out + String.fromCodePoint(next)).normalize("NFKC");
        consumed = 2;
      } else {
        out = out.normalize("NFKC");
      }
    } else if (cp >= 0xff01 && cp <= 0xff5e) {
      const isAlnum = (cp >= 0xff10 && cp <= 0xff19) || (cp >= 0xff21 && cp <= 0xff3a) || (cp >= 0xff41 && cp <= 0xff5a);
      if (!forPattern || isAlnum) out = String.fromCodePoint(cp - 0xfee0);
    } else if (cp === 0x3000) {
      out = " ";
    }
  }
  if (o.kana) {
    // カタカナ → ひらがな（ァ〜ヶ。ヷ〜ヺ などひらがなにない字はそのまま）
    out = [...out].map((c) => {
      const k = c.codePointAt(0)!;
      return k >= 0x30a1 && k <= 0x30f6 ? String.fromCodePoint(k - 0x60) : c;
    }).join("");
  }
  return { out, consumed };
}

/** テキストを正規化し、元の位置への対応表を作る */
export function normalizeText(text: string, o: SearchOptions): Normalized {
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    const next = text.codePointAt(i + len);
    const { out, consumed } = normalizeCodePoint(cp, next, o, false);
    const end = i + len + (consumed === 2 && next !== undefined ? (next > 0xffff ? 2 : 1) : 0);
    if (out === "") {
      // 取り除いた文字（IVS）は、直前の文字の範囲に含める
      for (let k = ends.length - 1; k >= 0 && ends[k] === i; k--) ends[k] = end;
    } else {
      parts.push(out);
      for (let k = 0; k < out.length; k++) {
        starts.push(i);
        ends.push(end);
      }
    }
    i = end;
  }
  return { text: parts.join(""), starts, ends };
}

/** 検索語を正規化する */
export function normalizeQuery(query: string, o: SearchOptions): string {
  let result = "";
  let i = 0;
  while (i < query.length) {
    const cp = query.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    const next = query.codePointAt(i + len);
    const { out, consumed } = normalizeCodePoint(cp, next, o, o.regex);
    result += out;
    i += len + (consumed === 2 && next !== undefined ? (next > 0xffff ? 2 : 1) : 0);
  }
  return result;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export class SearchError extends Error {}

/**
 * normalized の中から query を探す。ヒットは元のテキストの位置で返す。
 * 正規表現が不正なら SearchError を投げる。
 */
export function search(original: string, normalized: Normalized, query: string, o: SearchOptions): { hits: SearchHit[]; truncated: boolean } {
  const q = normalizeQuery(query, o);
  if (!q) return { hits: [], truncated: false };
  let re: RegExp;
  try {
    re = new RegExp(o.regex ? q : escapeRegExp(q), o.caseSensitive ? "gu" : "giu");
  } catch (e) {
    throw new SearchError(e instanceof Error ? e.message : String(e));
  }
  // 日本の異体字の同一視で一致したかを調べるための、同一視しない場合の照合（ヒット全体に一致するか）
  const strict = o.variants && o.jpVariants ? strictMatcher(query, o) : null;
  const hits: SearchHit[] = [];
  for (const m of normalized.text.matchAll(re)) {
    if (m[0].length === 0) continue; // 空文字列に一致する正規表現は数えない
    const ns = m.index;
    const ne = ns + m[0].length;
    const start = normalized.starts[ns]!;
    const end = normalized.ends[ne - 1]!;
    // 異体字を同一視しないとき、「葛」が「葛+IVS」の基底字部分だけに一致するのは除く（文字の途中で切れるため）
    if (!o.variants && end < original.length && isIvs(original.codePointAt(end)!)) continue;
    const hit: SearchHit = { start, end };
    if (strict && !strict(original.slice(start, end))) hit.jpVariant = true;
    hits.push(hit);
    if (hits.length >= MAX_HITS) return { hits, truncated: true };
  }
  return { hits, truncated: false };
}

/** 日本の異体字を同一視しないとき、文字列 s の全体が検索語に一致するかを調べる関数 */
function strictMatcher(query: string, o: SearchOptions): (s: string) => boolean {
  const plain = { ...o, jpVariants: false };
  const q = normalizeQuery(query, plain);
  let re: RegExp;
  try {
    re = new RegExp(`^(?:${o.regex ? q : escapeRegExp(q)})$`, o.caseSensitive ? "u" : "iu");
  } catch {
    return () => true;
  }
  return (s) => re.test(normalizeText(s, plain).text);
}

/** ヒットの前後の文字（一覧の表示用）。サロゲートペアの途中で切らない */
export function contextOf(text: string, hit: SearchHit, width = 10): { before: string; match: string; after: string } {
  const before = [...text.slice(Math.max(0, hit.start - width * 2), hit.start)].slice(-width).join("");
  const after = [...text.slice(hit.end, hit.end + width * 2)].slice(0, width).join("");
  return { before, match: text.slice(hit.start, hit.end), after };
}
