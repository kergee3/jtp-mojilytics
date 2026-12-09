// 1 語を 1 行に数える集計（表記・見出し語。spec 10 章）、絞り込み、ハイライトする出現の位置の取り出し（spec 11 章）。
// 設定の「機能語を含める」「数字を含める」と言語の絞り込みは、解析し直さずにここで反映する。
// 一覧のタブは「単語｜フレーズ」（spec 10 章）で、どちらも units.ts で数える。ここの見出し語の集計は、
// 単語のタブ（複合語をまとめず、辞書が空のとき）と同じ結果になることを確かめる基準として、単体テストで使う。

import { KIND, POS_LABELS, type PosLabel } from "./pos";
import type { TokenTable } from "./token-table";

/** 1 語を 1 行に数える集計の単位。surface: 表記 / lemma: 見出し語 */
export type TokenMode = "surface" | "lemma";
/**
 * 一覧のタブ（spec 10.1）。words: 単語（辞書の用語・複合語・1 語。集計は units.ts・terms.ts） /
 * phrases: フレーズ（集計は units.ts・phrases.ts）
 */
export type ListMode = "words" | "phrases";
export type LangFilter = "all" | "ja" | "en";

export interface CountOptions {
  includeFunction: boolean;
  includeNumbers: boolean;
  lang: LangFilter;
}

export const DEFAULT_COUNT_OPTIONS: CountOptions = { includeFunction: false, includeNumbers: false, lang: "all" };

export interface Breakdown {
  surfaceId: number;
  surface: string;
  count: number;
}

/** 複合語・用語の中の出現（spec 13.3）。中に出た複合語・用語の行と、その中の回数 */
export interface InsideItem {
  keyId: number;
  /** 行の見出し */
  key: string;
  /** 行を見分ける文字列（Row.keyText） */
  keyText: string;
  count: number;
  /** その行の順位（同じ回数の並び順） */
  rank: number;
}

export interface Row {
  /** 順位（文字列の絞り込みをしても変わらない） */
  rank: number;
  /** 表記別では表記、見出し語別では見出し語、N-gram では最も多い本文の文字列 */
  key: string;
  /** N-gram・用語別: 行を見分けるキー（N-gram は見出し語の並び「政策 の 推進」、用語別は種類と名前） */
  keyText?: string;
  /** surfaces（表記別）・lemmas（見出し語別）の番号 */
  keyId: number;
  count: number;
  /** その行に数えた出現のうち最も多い品詞 */
  pos: PosLabel;
  lang: "ja" | "en";
  /** 最初の出現の位置（同じ回数の行の並び順に使う） */
  firstStart: number;
  /** 表記で数えたとき（mode が surface。単体テストの基準だけで使う）: 最も多い見出し語 */
  lemma?: string;
  /** 見出し語で数えたとき: 表記の内訳（回数の多い順） */
  breakdown?: Breakdown[];
  /** 表記ゆれ（spec 13.4）で 2 つ以上をまとめた行の、まとめた見出し語。回数の多い順 */
  merged?: string[];
  /** 単語のタブ: 同じ語・見出し語の並びが、複合語・用語の中に出た回数（spec 13.3）。回数の多い順 */
  inside?: InsideItem[];
  /** inside の回数の合計 */
  insideCount?: number;
}

/**
 * 表記の統合の対応表（spelling.ts）。番号 → まとめた先の番号。表記別では表記の番号、見出し語別では見出し語の番号。
 * null はまとめない
 */
export type KeyMerge = Int32Array | null;

export interface Summary {
  /** 一覧に数えた延べ語数（言語の絞り込みを反映） */
  total: number;
  /** 言語ごとの延べ語数（言語の絞り込みは反映しない。ヘッダーの内訳に使う） */
  ja: number;
  en: number;
  /** 異なり語数（一覧の行数） */
  distinct: number;
}

/** i 番目の単語を数えるか（区分の設定。言語の絞り込みは含めない） */
export function countsKind(table: TokenTable, i: number, opts: CountOptions): boolean {
  const kind = table.kind[i]!;
  return kind === KIND.content || (kind === KIND.function && opts.includeFunction) || (kind === KIND.number && opts.includeNumbers);
}

function matchesLang(table: TokenTable, i: number, lang: LangFilter): boolean {
  return lang === "all" || table.lang[i] === (lang === "ja" ? 0 : 1);
}

/** 最も多い値の番号。counts は値ごとの回数 */
function argmax(counts: Map<number, number>): number {
  let best = -1;
  let n = -1;
  for (const [k, c] of counts) {
    if (c > n) {
      best = k;
      n = c;
    }
  }
  return best;
}

export function aggregate(table: TokenTable, mode: TokenMode, opts: CountOptions, merge: KeyMerge = null): { rows: Row[]; summary: Summary } {
  const keys = mode === "surface" ? table.surface : table.lemma;
  const names = mode === "surface" ? table.surfaces : table.lemmas;
  const nKeys = names.length;
  const count = new Int32Array(nKeys);
  const first = new Int32Array(nKeys).fill(-1);
  const posCounts = new Int32Array(nKeys * POS_LABELS.length);
  /** 表記別: キー → 見出し語ごとの回数 / 見出し語別: キー → 表記ごとの回数 */
  const sub = new Map<number, Map<number, number>>();
  /** まとめたとき: まとめた先の番号 → まとめた番号ごとの回数（ページで先に出た順） */
  const members = merge ? new Map<number, Map<number, number>>() : null;
  const summary: Summary = { total: 0, ja: 0, en: 0, distinct: 0 };

  for (let i = 0; i < keys.length; i++) {
    if (!countsKind(table, i, opts)) continue;
    if (table.lang[i] === 0) summary.ja++;
    else summary.en++;
    if (!matchesLang(table, i, opts.lang)) continue;
    summary.total++;
    const k = merge ? merge[keys[i]!]! : keys[i]!;
    if (members) {
      let mm = members.get(k);
      if (!mm) members.set(k, (mm = new Map()));
      mm.set(keys[i]!, (mm.get(keys[i]!) ?? 0) + 1);
    }
    count[k]!++;
    if (first[k] === -1) first[k] = i;
    posCounts[k * POS_LABELS.length + table.pos[i]!]!++;
    const other = mode === "surface" ? table.lemma[i]! : table.surface[i]!;
    let m = sub.get(k);
    if (!m) sub.set(k, (m = new Map()));
    m.set(other, (m.get(other) ?? 0) + 1);
  }

  const rows: Row[] = [];
  for (let k = 0; k < nKeys; k++) {
    if (count[k] === 0) continue;
    let bestPos = 0;
    for (let p = 1; p < POS_LABELS.length; p++) if (posCounts[k * POS_LABELS.length + p]! > posCounts[k * POS_LABELS.length + bestPos]!) bestPos = p;
    const i = first[k]!;
    // まとめた行の見出し語（表記）は、まとめたもののうち回数の最も多いもの（同じならページで先に出たもの）
    const mm = members?.get(k);
    const row: Row = {
      rank: 0,
      key: names[mm ? argmax(mm) : k]!,
      keyId: k,
      count: count[k]!,
      pos: POS_LABELS[bestPos]!,
      lang: table.lang[i] === 0 ? "ja" : "en",
      firstStart: table.start[i]!,
    };
    const m = sub.get(k)!;
    const byCount = (list: Map<number, number>) => [...list].sort((a, b) => b[1] - a[1]);
    if (mm && mm.size > 1) row.merged = byCount(mm).map(([id]) => names[id]!);
    if (mode === "surface") row.lemma = table.lemmas[argmax(m)]!;
    else
      row.breakdown = [...m]
        .map(([surfaceId, c]) => ({ surfaceId, surface: table.surfaces[surfaceId]!, count: c }))
        .sort((a, b) => b.count - a.count || a.surfaceId - b.surfaceId);
    rows.push(row);
  }
  rows.sort((a, b) => b.count - a.count || a.firstStart - b.firstStart);
  rows.forEach((r, i) => (r.rank = i + 1));
  summary.distinct = rows.length;
  return { rows, summary };
}

/**
 * 行を開いて表記の内訳を見られるか（spec 10.1）。内訳が見出し語と同じ表記 1 つだけ（IVS 46 回の内訳が IVS 46 だけ）なら、
 * 開いても同じものしか出ないので開けなくする。表記が 1 つでも見出し語と違えば（確かめる の内訳が 確かめ だけ）開ける
 */
export function hasBreakdown(row: Row): boolean {
  const b = row.breakdown;
  return b !== undefined && !(b.length === 1 && b[0]!.surface === row.key);
}

/** 行を開けるか。表記の内訳か、複合語・用語の中の出現（spec 13.3）があれば開ける */
export function isExpandable(row: Row): boolean {
  return hasBreakdown(row) || row.inside !== undefined;
}

/**
 * 文字列の絞り込み（spec 10.2）。部分一致で、英字の大文字・小文字は区別しない。見出し語別では表記の内訳も対象にする。
 * mergedOnly なら、表記の統合でまとめた行（「ゆれ」の印の付いた行。spec 13.4）だけにする
 */
export function filterRows(rows: Row[], query: string, mergedOnly = false): Row[] {
  const q = query.trim().toLowerCase();
  if (!q && !mergedOnly) return rows;
  return rows.filter(
    (r) => (!mergedOnly || r.merged !== undefined) && (!q || r.key.toLowerCase().includes(q) || r.breakdown?.some((b) => b.surface.toLowerCase().includes(q))),
  );
}

/**
 * 行に数えた出現の位置 [start0, end0, start1, end1, …]（位置の昇順。spec 11.1）。
 * surfaceId を渡すと、行の中の、その表記の出現だけにする（見出し語別の表記の内訳、表記別で異体字をまとめた行の内訳）。
 * merge は aggregate に渡したものと同じ表（keyId はまとめた先の番号）
 */
export function occurrences(table: TokenTable, mode: TokenMode, keyId: number, opts: CountOptions, surfaceId?: number, merge: KeyMerge = null): number[] {
  const keys = mode === "surface" ? table.surface : table.lemma;
  const out: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = merge ? merge[keys[i]!]! : keys[i]!;
    if (k !== keyId || !countsKind(table, i, opts) || !matchesLang(table, i, opts.lang)) continue;
    if (surfaceId !== undefined && table.surface[i] !== surfaceId) continue;
    out.push(table.start[i]!, table.end[i]!);
  }
  return out;
}
