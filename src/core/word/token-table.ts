// 単語の表（spec 9.7）。Worker からパネルへ、列ごとの型付き配列で渡す。

import { KIND, POS_ID, type PosLabel } from "./pos";
import { toHalfWidthAlnum } from "./text-utils";

/**
 * 複合語での役割（spec 9.10）。0: 入れない 1: 先頭だけ（接頭詞・名詞接続、英語の ADJ）
 * 2: どこでも（名詞・一般・固有名詞・サ変接続・形容動詞語幹、英語の NOUN・PROPN） 3: 先頭以外（名詞・接尾の一般・サ変接続・形容動詞語幹・地域）
 */
export type JoinRole = 0 | 1 | 2 | 3;

/** 前の語との間の区切り（spec 9.9） */
export const BRK = { joined: 0, phrase: 1, sentence: 2, block: 3 } as const;

/** 解析器が返した 1 語（記号は含めない）。単語の表を作る前の中間の形 */
export interface RawToken {
  /** 連結文字列上の位置 [start, end)（UTF-16 単位） */
  start: number;
  end: number;
  /** 表記（本文のまま） */
  surface: string;
  /** 見出し語 */
  lemma: string;
  label: PosLabel;
  kind: (typeof KIND)[keyof typeof KIND];
  /** 0: 日本語 1: 英語 */
  lang: 0 | 1;
  /**
   * 先頭だけ大文字の固有名詞の見直しの対象（spec 9.4.1）。lower は表記（半角にそろえたもの）を小文字にしたもの、
   * alt は文の最初の単語のとき、1 字目を小文字にして解析し直した結果（文の途中の語は null）
   */
  review?: { lower: string; alt: { lemma: string; label: PosLabel; kind: RawToken["kind"] } | null };
  /** 複合語での役割（日本語だけ。英語は品詞が決まった後に buildTokenTable で決める） */
  join?: JoinRole;
}

export interface TokenTable {
  /** 抽出の番号。Content Script のハイライトの要求に付け、抽出し直した後の古い位置を使わないようにする */
  extractionId: number;
  start: Int32Array;
  end: Int32Array;
  /** surfaces の番号（表記のキー） */
  surface: Int32Array;
  /** lemmas の番号（見出し語のキー） */
  lemma: Int32Array;
  /** 品詞の表示名（POS_LABELS）の番号 */
  pos: Uint8Array;
  /** 0: 日本語 1: 英語 */
  lang: Uint8Array;
  /** 0: 内容語 1: 機能語 2: 数 */
  kind: Uint8Array;
  /** 前の語との間の区切り（spec 9.9）。0: 続いている 1: 句 2: 文 3: ブロック（BRK） */
  brk: Uint8Array;
  /** 複合語での役割（spec 9.10。JoinRole） */
  join: Uint8Array;
  surfaces: string[];
  lemmas: string[];
  /** lemmas と同じ並びの、見出し語の読み（カタカナ。英語と、読みが分からない語は ""。spec 9.11） */
  lemmaReadings: string[];
}

/** 単語の表の型付き配列（postMessage の Transferable で渡す） */
export function transferables(t: TokenTable): ArrayBuffer[] {
  return [t.start, t.end, t.surface, t.lemma, t.pos, t.lang, t.kind, t.brk, t.join].map((a) => a.buffer as ArrayBuffer);
}

/**
 * 先頭だけ大文字の固有名詞を見直す（spec 9.4.1）。
 * 1. 同じページに、小文字にした表記が固有名詞以外として出ていれば、その中で最も多い見出し語・品詞を使う
 * 2. （文の最初の単語だけ）1 字目を小文字にして解析し直した見出し語が、小文字にした表記と違えば、解析し直した結果を使う
 * 3. どちらでもなければ、固有名詞のまま
 */
export function reviewProperNouns(tokens: RawToken[]): void {
  const votes = new Map<string, Map<string, { n: number; lemma: string; label: PosLabel; kind: RawToken["kind"] }>>();
  for (const t of tokens) {
    if (t.lang !== 1 || t.review || t.label === "固有名詞") continue;
    const key = toHalfWidthAlnum(t.surface).toLowerCase();
    let m = votes.get(key);
    if (!m) votes.set(key, (m = new Map()));
    const k = `${t.lemma}\u0000${t.label}`;
    const v = m.get(k);
    if (v) v.n++;
    else m.set(k, { n: 1, lemma: t.lemma, label: t.label, kind: t.kind });
  }
  for (const t of tokens) {
    if (!t.review) continue;
    const m = votes.get(t.review.lower);
    let best: { n: number; lemma: string; label: PosLabel; kind: RawToken["kind"] } | undefined;
    if (m) for (const v of m.values()) if (!best || v.n > best.n) best = v;
    const use = best ?? (t.review.alt && t.review.alt.lemma !== t.review.lower ? t.review.alt : null);
    if (use) {
      t.lemma = use.lemma;
      t.label = use.label;
      t.kind = use.kind;
    }
    delete t.review;
  }
}

/** 文末の記号（spec 9.9）。英語のピリオドは、略語と小数を winkNLP が 1 語にするので、語の外に残ったものは文末とみなす */
const SENTENCE_END = /[。．！？!?.]/;
/** 改行（ブロックの境界・<br>・pre の改行） */
const LINE_BREAK = /[\n\r]/;
/** 空白以外の文字 */
const NON_SPACE = /\S/;

/** 前の語の終わりから次の語の始まりまでの文字列 gap から、区切りの強さを決める（spec 9.9） */
export function breakOf(gap: string): number {
  if (gap === "") return BRK.joined;
  if (LINE_BREAK.test(gap)) return BRK.block;
  if (SENTENCE_END.test(gap)) return BRK.sentence;
  return NON_SPACE.test(gap) ? BRK.phrase : BRK.joined;
}

/** 英語の語の複合語での役割（spec 9.10）。先頭が大文字の固有名詞の見直し（spec 9.4.1）で品詞が変わるので、見直しの後に決める */
function enJoin(t: RawToken): JoinRole {
  if (t.kind !== KIND.content) return 0;
  if (t.label === "名詞" || t.label === "固有名詞") return 2;
  // 比較級・最上級（見出し語が表記と違う形容詞。higher → high、largest → large）は複合語に入れない（spec 9.5）
  return t.label === "形容詞" && t.lemma === toHalfWidthAlnum(t.surface).toLowerCase() ? 1 : 0;
}

/** 数の後に続く単位（spec 9.5）。「°」の直後の C・F（文末で winkNLP がピリオドを付けた C. も） */
const DEGREE_UNIT = /^[CF]\.?$/;

/**
 * 上位に来るノイズを機能語にする（spec 9.5）。tokens は位置の昇順、text は解析した文字列。
 * - 数の直後に続く「月」（2023年4月）: 「年」「日」と同じく助数詞として扱う（IPADIC は「月」だけを名詞・一般にする）
 * - 「°」の直後の C・F（1.5 °C）: winkNLP は固有名詞にする
 */
function reviewUnits(tokens: RawToken[], text: string): void {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.kind !== KIND.content) continue;
    const prev = tokens[i - 1];
    const counter = t.lang === 0 && t.lemma === "月" && prev !== undefined && prev.kind === KIND.number && prev.end === t.start;
    const degree = t.lang === 1 && text[t.start - 1] === "°" && DEGREE_UNIT.test(t.surface);
    if (!counter && !degree) continue;
    t.kind = KIND.function;
    t.label = "機能語";
    t.join = 0;
  }
}

/**
 * 中間の形から単語の表を作る（位置の昇順に並べ、表記・見出し語を番号にする）。
 * text は解析した文字列で、語と語の間の区切りを決めるのに使う。見出し語の読みは空のまま返す（analyze.ts で入れる）
 */
export function buildTokenTable(tokens: RawToken[], extractionId: number, text: string): TokenTable {
  tokens.sort((a, b) => a.start - b.start);
  reviewUnits(tokens, text);
  const n = tokens.length;
  const table: TokenTable = {
    extractionId,
    start: new Int32Array(n),
    end: new Int32Array(n),
    surface: new Int32Array(n),
    lemma: new Int32Array(n),
    pos: new Uint8Array(n),
    lang: new Uint8Array(n),
    kind: new Uint8Array(n),
    brk: new Uint8Array(n),
    join: new Uint8Array(n),
    surfaces: [],
    lemmas: [],
    lemmaReadings: [],
  };
  const surfaceIds = new Map<string, number>();
  const lemmaIds = new Map<string, number>();
  const intern = (ids: Map<string, number>, list: string[], s: string) => {
    let id = ids.get(s);
    if (id === undefined) {
      id = list.length;
      list.push(s);
      ids.set(s, id);
    }
    return id;
  };
  let prevEnd = -1;
  tokens.forEach((t, i) => {
    table.start[i] = t.start;
    table.end[i] = t.end;
    table.surface[i] = intern(surfaceIds, table.surfaces, t.surface);
    table.lemma[i] = intern(lemmaIds, table.lemmas, t.lemma);
    table.pos[i] = POS_ID[t.label];
    table.lang[i] = t.lang;
    table.kind[i] = t.kind;
    table.brk[i] = prevEnd < 0 ? BRK.block : breakOf(text.slice(prevEnd, Math.max(prevEnd, t.start)));
    table.join[i] = t.lang === 1 ? enJoin(t) : (t.join ?? 0);
    prevEnd = t.end;
  });
  table.lemmaReadings = table.lemmas.map(() => "");
  return table;
}
