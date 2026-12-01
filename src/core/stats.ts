// 文字種・漢字分類の集計（spec 4.3, 5.4）。

import { graphemes } from "./segment";
import { CHAR_TYPES, charTypeOf, type CharType, type CountedCharType } from "./char-type";
import { KANJI_MARKS, kanjiInfo, type Aj1Role, type Grade, type JisLevel, type KanjiInfo } from "./kanji-db";

/** 延べ字数と異なり字数 */
export interface Count {
  count: number;
  unique: number;
}

/** 階層別（排他）の段。上から最初に当てはまった段に入る（spec 5.4 (a)） */
export const KANJI_TIERS = ["edu", "joyo", "marks", "jis12", "jis34", "outside"] as const;
export type KanjiTier = (typeof KANJI_TIERS)[number];

export const KANJI_TIER_LABELS: Record<KanjiTier, string> = {
  edu: "教育漢字",
  joyo: "常用漢字（教育漢字以外）",
  marks: `くり返し記号など（${KANJI_MARKS}）`,
  jis12: "JIS 第1・第2水準（常用漢字以外）",
  jis34: "JIS 第3・第4水準（常用漢字以外）",
  outside: "JIS X 0213 外",
};

export function kanjiTierOf(info: KanjiInfo): KanjiTier {
  if (info.grade > 0) return "edu";
  if (info.joyo) return "joyo";
  if (info.mark) return "marks";
  if (info.jis === 1 || info.jis === 2) return "jis12";
  if (info.jis === 3 || info.jis === 4) return "jis34";
  return "outside";
}

/**
 * JIS X 0213 水準別の行（spec 5.4 (b)）。nonKanji は JIS X 0213 に収録されたくり返し記号など、
 * 0 は JIS X 0213 にない字
 */
export const JIS_ROWS = [1, 2, 3, 4, "nonKanji", 0] as const;
export type JisRow = (typeof JIS_ROWS)[number];

export function jisRowOf(info: KanjiInfo): JisRow {
  if (info.jis > 0) return info.jis as Exclude<JisLevel, 0>;
  return info.mark ? "nonKanji" : 0;
}

export interface TextStats {
  /** 総文字数（空白・制御を除く） */
  total: number;
  /** 異なり字数（空白・制御を除く） */
  unique: number;
  /** 空白・制御文字の数（参考値） */
  space: number;
  byType: Record<CountedCharType, Count>;
  /** 文字種ごとの、文字と出現回数（出現回数の多い順） */
  frequency: Record<CountedCharType, [string, number][]>;
  kanji: {
    total: number;
    unique: number;
    tier: Record<KanjiTier, Count>;
    grade: Record<Exclude<Grade, 0>, Count>;
    jis: Record<JisRow, Count>;
    aj1: Record<Aj1Role, Count>;
  };
}

const zeroCounts = <K extends string | number>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, { count: 0, unique: 0 }])) as Record<K, Count>;

/** text を書記素クラスタに分けて集計する */
export function analyzeText(text: string): TextStats {
  // 異なり字数ごとに分類結果をキャッシュする（同じ文字が何度も出てくるため）
  const typeCache = new Map<string, CharType>();
  const freq = new Map<string, number>();
  let space = 0;

  for (const { segment: g } of graphemes(text)) {
    let type = typeCache.get(g);
    if (type === undefined) {
      type = charTypeOf(g);
      typeCache.set(g, type);
    }
    if (type === "space") {
      space++;
      continue;
    }
    freq.set(g, (freq.get(g) ?? 0) + 1);
  }

  const byType = zeroCounts(CHAR_TYPES);
  const tier = zeroCounts(KANJI_TIERS);
  const grade = zeroCounts([1, 2, 3, 4, 5, 6] as const);
  const jis = zeroCounts(JIS_ROWS);
  const aj1 = zeroCounts(["rep", "variant", "none"] as const);
  const frequency = Object.fromEntries(CHAR_TYPES.map((t) => [t, []])) as unknown as Record<CountedCharType, [string, number][]>;
  let total = 0;

  const add = (c: Count, n: number) => {
    c.count += n;
    c.unique++;
  };

  for (const [g, n] of freq) {
    const type = typeCache.get(g) as CountedCharType;
    total += n;
    add(byType[type], n);
    frequency[type].push([g, n]);
    if (type !== "kanji") continue;
    const info = kanjiInfo(g);
    add(tier[kanjiTierOf(info)], n);
    if (info.grade > 0) add(grade[info.grade as Exclude<Grade, 0>], n);
    add(jis[jisRowOf(info)], n);
    add(aj1[info.aj1], n);
  }
  for (const list of Object.values(frequency)) list.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  return {
    total,
    unique: freq.size,
    space,
    byType,
    frequency,
    kanji: {
      total: byType.kanji.count,
      unique: byType.kanji.unique,
      tier,
      grade,
      jis,
      aj1,
    },
  };
}

/** 割合（%）。小数第 1 位で丸める。分母が 0 なら 0 */
export function percent(count: number, total: number): number {
  return total === 0 ? 0 : Math.round((count / total) * 1000) / 10;
}
