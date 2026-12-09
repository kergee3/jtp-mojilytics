// 共起語（spec 11 章）。選んだ語（対象の語）と同じ文に出る語を、文の数で数える。
//
// - 文は、語と語の間の区切り（単語の表の brk）が「文末」か「ブロックの境界」のところで分ける
// - 語の単位は単語のタブの行と同じ（辞書の用語・複合語・1 語）。数える語も一覧と同じ（区分の設定と言語の絞り込み）
// - 共起回数: 対象の語と相手の語の両方を含む文の数（1 つの文に何回出ても 1）
// - 関連度: ダイス係数 = 2 × 共起回数 ÷（対象の語を含む文の数 ＋ 相手の語を含む文の数）

import { countsKind, type CountOptions, type KeyMerge, type Row, type TokenMode } from "./aggregate";
import { BRK, type TokenTable } from "./token-table";
import { matchesLangFilter, unitSpan, type UnitList } from "./units";

/** 共起語の並び順。count: 回数順 / dice: 関連度順 */
export type CooccurOrder = "count" | "dice";

export interface CooccurRow {
  /** 順位（並び順ごと。文字列の絞り込みをしても変わらない） */
  rank: number;
  /** 相手の語の、一覧（単語のタブ）の行 */
  row: Row;
  /** 共起回数（両方を含む文の数） */
  co: number;
  /** 相手の語を含む文の数 */
  sentences: number;
  /** 関連度（ダイス係数。0〜1） */
  dice: number;
}

export interface CooccurResult {
  /** 対象の語を含む文の数 */
  targetSentences: number;
  rows: CooccurRow[];
}

/** 数える単位（語・用語）の並び。位置の昇順 */
export interface CoItems {
  /** 単位の文の番号 */
  sentence: Int32Array;
  /** 単位の行の番号（数えない単位は -1） */
  key: Int32Array;
  /** 単位の範囲 [start, end)（ハイライトに使う） */
  start: Int32Array;
  end: Int32Array;
  /** 行の番号の数 */
  nKeys: number;
}

/** 単語ごとの文の番号（0 から）。区切りが文末かブロックの境界のところで、次の文にする */
export function sentenceIds(table: TokenTable): Int32Array {
  const out = new Int32Array(table.start.length);
  let s = 0;
  for (let i = 0; i < out.length; i++) {
    if (i > 0 && table.brk[i]! >= BRK.sentence) s++;
    out[i] = s;
  }
  return out;
}

/** 1 語を 1 単位にする（単体テストで使う）。merge は一覧の集計と同じ表記の統合の対応表 */
export function tokenItems(table: TokenTable, sentences: Int32Array, mode: TokenMode, opts: CountOptions, merge: KeyMerge): CoItems {
  const keys = mode === "surface" ? table.surface : table.lemma;
  const key = new Int32Array(keys.length);
  for (let i = 0; i < keys.length; i++)
    key[i] = !countsKind(table, i, opts) || !matchesLangFilter(table.lang[i]!, opts.lang) ? -1 : merge ? merge[keys[i]!]! : keys[i]!;
  return { sentence: sentences, key, start: table.start, end: table.end, nKeys: (mode === "surface" ? table.surfaces : table.lemmas).length };
}

/** 単語のタブ: 用語の単位（terms.ts の buildTerms の結果）。単位の文は最初の語の文 */
export function unitItems(table: TokenTable, sentences: Int32Array, units: UnitList): CoItems {
  const n = units.key.length;
  const sentence = new Int32Array(n);
  const start = new Int32Array(n);
  const end = new Int32Array(n);
  for (let u = 0; u < n; u++) {
    sentence[u] = sentences[units.first[u]!]!;
    [start[u], end[u]] = unitSpan(table, units, u);
  }
  return { sentence, key: units.key, start, end, nKeys: units.keyNames.length };
}

/** 関連度の表示（小数第 2 位まで） */
export function diceText(dice: number): string {
  return dice.toFixed(2);
}

/** 行 keyId の単位を含む文の印 */
function sentenceMarks(items: CoItems, keyId: number): Uint8Array {
  const n = items.sentence.length;
  const marks = new Uint8Array(n > 0 ? items.sentence[n - 1]! + 1 : 0);
  for (let i = 0; i < n; i++) if (items.key[i] === keyId) marks[items.sentence[i]!] = 1;
  return marks;
}

/**
 * 対象の語（行の keyId）の共起語。rows は同じ単位・数え方の一覧の行（行の名前・品詞・言語に使う）。
 * 関連度順では、共起回数が 1 の語を除く
 */
export function cooccurrences(items: CoItems, keyId: number, rows: Row[], order: CooccurOrder): CooccurResult {
  const marks = sentenceMarks(items, keyId);
  /** 行ごとの、含む文の数・対象の語と共に出た文の数・最後に数えた文 */
  const df = new Int32Array(items.nKeys);
  const co = new Int32Array(items.nKeys);
  const last = new Int32Array(items.nKeys).fill(-1);
  for (let i = 0; i < items.key.length; i++) {
    const k = items.key[i]!;
    if (k < 0) continue;
    const s = items.sentence[i]!;
    if (last[k] === s) continue;
    last[k] = s;
    df[k]!++;
    if (marks[s]) co[k]!++;
  }

  const targetSentences = df[keyId] ?? 0;
  const out: CooccurRow[] = [];
  for (const row of rows) {
    const k = row.keyId;
    if (k === keyId || co[k] === 0 || (order === "dice" && co[k] === 1)) continue;
    out.push({ rank: 0, row, co: co[k]!, sentences: df[k]!, dice: (2 * co[k]!) / (targetSentences + df[k]!) });
  }
  // 同じ値なら、一覧の順位（回数の多い順）
  if (order === "count") out.sort((a, b) => b.co - a.co || b.dice - a.dice || a.row.rank - b.row.rank);
  else out.sort((a, b) => b.dice - a.dice || b.co - a.co || a.row.rank - b.row.rank);
  out.forEach((r, i) => (r.rank = i + 1));
  return { targetSentences, rows: out };
}

/**
 * 対象の語と相手の語の両方を含む文の中の、両方の語の出現の位置 intervals = [start0, end0, …]（位置の昇順）と、
 * その文の数 sentences（共起回数）
 */
export function cooccurOccurrences(items: CoItems, keyId: number, partnerId: number): { intervals: number[]; sentences: number } {
  const target = sentenceMarks(items, keyId);
  const partner = sentenceMarks(items, partnerId);
  const intervals: number[] = [];
  let count = 0;
  let lastSentence = -1;
  for (let i = 0; i < items.key.length; i++) {
    const s = items.sentence[i]!;
    const k = items.key[i]!;
    if (!target[s] || !partner[s] || (k !== keyId && k !== partnerId)) continue;
    intervals.push(items.start[i]!, items.end[i]!);
    if (s !== lastSentence) {
      count++;
      lastSentence = s;
    }
  }
  return { intervals, sentences: count };
}
