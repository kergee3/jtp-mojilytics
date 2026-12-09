// 複数の語で 1 つの単位（フレーズ・単語のタブの用語の単位。spec 10 章）の集計と、出現の位置の取り出し。
// 1 語 = 1 単位の見出し語の集計（aggregate.ts）は、単語のタブの数え方を確かめる単体テストの基準として残している。
// どちらも同じ Row を返すので、一覧・ハイライト・コピーは同じ作りで扱える（tokenUnits で 1 語 = 1 単位の形にすると、aggregate.ts と同じ結果になる）。

import { countsKind, type CountOptions, type InsideItem, type LangFilter, type Row, type Summary, type TokenMode } from "./aggregate";
import { POS_LABELS } from "./pos";
import type { TokenTable } from "./token-table";

/** 数えた単位の一覧。単位は位置の昇順に並べる */
export interface UnitList {
  /** 単位の最初の語と最後の語の、単語の表の番号 */
  first: Int32Array;
  last: Int32Array;
  /**
   * 単位の範囲 [start, end)（テキスト上の位置）。省くと最初の語の先頭から最後の語の末尾まで。
   * 用語辞書の一致は、語の外の記号まで含むことがある（C++ など。spec 14.2）
   */
  start?: Int32Array;
  end?: Int32Array;
  /** 集計のキー（keyNames の番号）。行を分ける */
  key: Int32Array;
  keyNames: string[];
  /** 行の見出しに出す名前（keyNames と同じ並び）。undefined のキーは UnitAggregateOptions.display に従う */
  displayNames?: (string | undefined)[];
  /** 表記のキー（subNames の番号）。表記の内訳に使う */
  sub: Int32Array;
  subNames: string[];
  /** 単位の品詞の表示名（POS_LABELS の番号） */
  pos: Uint8Array;
  /** 0: 日本語 1: 英語 */
  lang: Uint8Array;
  /** ヘッダーの延べ語数（言語ごと。言語の絞り込みは反映しない）。total は数えた単位の数（割合の分母） */
  summary: { total: number; ja: number; en: number };
  /** 表記ゆれで 2 つ以上の見出し語をまとめた行の、まとめた見出し語（keyNames と同じ並び。spec 13.1） */
  merged?: (string[] | undefined)[];
  /** 複合語・用語の中の出現（spec 13.3）。行の番号 → 中に出た複合語・用語の行の番号 → 回数 */
  inside?: Map<number, Map<number, number>>;
}

export interface UnitAggregateOptions {
  /** 行の見出しに出すもの。key: 集計のキーの名前 / sub: 最も多い表記 */
  display: "key" | "sub";
  /** これより少ない回数の行は出さない（フレーズの「2 回以上」） */
  minCount?: number;
}

/** 最も多い値の番号（同じならページで先に出たもの） */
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

/** 単位を数えて行にする（aggregate.ts の aggregate と同じ形の結果） */
export function aggregateUnits(table: TokenTable, units: UnitList, opts: UnitAggregateOptions): { rows: Row[]; summary: Summary } {
  const nKeys = units.keyNames.length;
  const L = POS_LABELS.length;
  const count = new Int32Array(nKeys);
  const first = new Int32Array(nKeys).fill(-1);
  const posCounts = new Int32Array(nKeys * L);
  const subs = new Map<number, Map<number, number>>();
  for (let u = 0; u < units.key.length; u++) {
    const k = units.key[u]!;
    count[k]!++;
    if (first[k] === -1) first[k] = u;
    posCounts[k * L + units.pos[u]!]!++;
    let m = subs.get(k);
    if (!m) subs.set(k, (m = new Map()));
    m.set(units.sub[u]!, (m.get(units.sub[u]!) ?? 0) + 1);
  }

  const minCount = opts.minCount ?? 1;
  const rows: Row[] = [];
  for (let k = 0; k < nKeys; k++) {
    if (count[k] === 0) continue;
    let bestPos = 0;
    for (let p = 1; p < L; p++) if (posCounts[k * L + p]! > posCounts[k * L + bestPos]!) bestPos = p;
    const u = first[k]!;
    const m = subs.get(k)!;
    rows.push({
      rank: 0,
      key: units.displayNames?.[k] ?? (opts.display === "sub" ? units.subNames[argmax(m)]! : units.keyNames[k]!),
      keyText: units.keyNames[k]!,
      keyId: k,
      count: count[k]!,
      pos: POS_LABELS[bestPos]!,
      lang: units.lang[u] === 0 ? "ja" : "en",
      firstStart: units.start ? units.start[u]! : table.start[units.first[u]!]!,
      breakdown: [...m]
        .map(([surfaceId, c]) => ({ surfaceId, surface: units.subNames[surfaceId]!, count: c }))
        .sort((a, b) => b.count - a.count || a.surfaceId - b.surfaceId),
    });
  }
  rows.sort((a, b) => b.count - a.count || a.firstStart - b.firstStart);
  rows.forEach((r, i) => (r.rank = i + 1));
  if (units.merged) for (const r of rows) if (units.merged[r.keyId]) r.merged = units.merged[r.keyId];
  if (units.inside) {
    const byKey = new Map(rows.map((r) => [r.keyId, r]));
    for (const r of rows) {
      const m = units.inside.get(r.keyId);
      if (!m) continue;
      const items: InsideItem[] = [];
      for (const [k, n] of m) {
        const c = byKey.get(k);
        if (c) items.push({ keyId: k, key: c.key, keyText: c.keyText ?? c.key, count: n, rank: c.rank });
      }
      if (items.length === 0) continue;
      items.sort((a, b) => b.count - a.count || a.rank - b.rank);
      r.inside = items;
      r.insideCount = items.reduce((s, x) => s + x.count, 0);
    }
  }
  const shown = minCount > 1 ? rows.filter((r) => r.count >= minCount) : rows;
  return { rows: shown, summary: { ...units.summary, distinct: shown.length } };
}

/** 行（keyId）の出現の位置 [start0, end0, …]。subId を渡すと、その表記の出現だけ */
export function unitOccurrences(table: TokenTable, units: UnitList, keyId: number, subId?: number): number[] {
  const out: number[] = [];
  for (let u = 0; u < units.key.length; u++) {
    if (units.key[u] !== keyId || (subId !== undefined && units.sub[u] !== subId)) continue;
    out.push(...unitSpan(table, units, u));
  }
  return out;
}

/** 単位 u の範囲 [start, end) */
export function unitSpan(table: TokenTable, units: UnitList, u: number): [number, number] {
  return units.start && units.end ? [units.start[u]!, units.end[u]!] : [table.start[units.first[u]!]!, table.end[units.last[u]!]!];
}

/** 単語 i の言語が絞り込みに合うか */
export function matchesLangFilter(lang: number, filter: LangFilter): boolean {
  return filter === "all" || lang === (filter === "ja" ? 0 : 1);
}

/**
 * 1 語を 1 単位にした一覧（表記別・見出し語別と同じ数え方）。aggregate.ts と同じ結果になることを確かめるために使う。
 * key は表記・見出し語の番号、sub は表記の番号
 */
export function tokenUnits(table: TokenTable, mode: TokenMode, opts: CountOptions): UnitList {
  const idx: number[] = [];
  const summary = { total: 0, ja: 0, en: 0 };
  for (let i = 0; i < table.start.length; i++) {
    if (!countsKind(table, i, opts)) continue;
    if (table.lang[i] === 0) summary.ja++;
    else summary.en++;
    if (!matchesLangFilter(table.lang[i]!, opts.lang)) continue;
    idx.push(i);
  }
  summary.total = idx.length;
  const at = <T extends Int32Array | Uint8Array>(src: T, Ctor: new (n: number) => T) => {
    const a = new Ctor(idx.length);
    idx.forEach((i, j) => (a[j] = src[i]!));
    return a;
  };
  const positions = Int32Array.from(idx);
  return {
    first: positions,
    last: positions,
    key: at(mode === "surface" ? table.surface : table.lemma, Int32Array),
    keyNames: mode === "surface" ? table.surfaces : table.lemmas,
    sub: at(table.surface, Int32Array),
    subNames: table.surfaces,
    pos: at(table.pos, Uint8Array),
    lang: at(table.lang, Uint8Array),
    summary,
  };
}
