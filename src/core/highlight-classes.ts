// ハイライトできる漢字分類（spec 6 章）。サイドパネルと Content Script の両方で使う。

import type { KanjiInfo } from "./kanji-db";

/**
 * 表示の順（2 列の格子に左上から右へ並べる）。左右の列で「教育漢字／教育外」「常用漢字／常用外」が対になる。
 * 繰返し記号等（々 など）は注目されることが少ないので、ハイライトの分類には入れない（spec 5.5）
 */
export const HIGHLIGHT_CLASS_IDS = ["edu", "nonEdu", "joyo", "nonJoyo", "jis1", "jis2", "jis3", "jis4", "jisOutside", "aj1"] as const;
export type HighlightClassId = (typeof HIGHLIGHT_CLASS_IDS)[number];

/** 学年を選べる分類 */
export type GradedClassId = Extract<HighlightClassId, "edu" | "nonEdu">;

/**
 * 分類が重なったときに色を優先する順（先頭ほど優先）。範囲の狭い分類を先にする。
 * 表示の順とは別にする（表示の順では教育外が常用外より先になるが、常用外は教育外に含まれるので常用外を優先する）
 */
const PRIORITY_ORDER: readonly HighlightClassId[] = ["edu", "nonJoyo", "nonEdu", "joyo", "jis1", "jis2", "jis3", "jis4", "jisOutside", "aj1"];

/** Highlight.priority の値（1 以上。大きいほど優先） */
export function highlightPriority(id: HighlightClassId): number {
  return PRIORITY_ORDER.length - PRIORITY_ORDER.indexOf(id);
}

export const HIGHLIGHT_CLASS_LABELS: Record<HighlightClassId, string> = {
  edu: "教育漢字",
  nonEdu: "教育外",
  joyo: "常用漢字",
  nonJoyo: "常用外",
  jis1: "JIS 第1水準",
  jis2: "JIS 第2水準",
  jis3: "JIS 第3水準",
  jis4: "JIS 第4水準",
  jisOutside: "JIS X 0213 外",
  aj1: "AJ1 異体字あり",
};

/** 既定の色（Okabe-Ito と Tol の配色から、隣り合う分類が区別しやすいものを選んだ） */
export const DEFAULT_HIGHLIGHT_COLORS: Record<HighlightClassId, string> = {
  edu: "#e69f00",
  nonEdu: "#44aa99",
  joyo: "#56b4e9",
  nonJoyo: "#d55e00",
  jis1: "#009e73",
  jis2: "#0072b2",
  jis3: "#cc79a7",
  jis4: "#f0e442",
  jisOutside: "#999999",
  aj1: "#882255",
};

export interface HighlightRequest {
  id: HighlightClassId;
  color: string;
  /**
   * 学年。教育漢字: 0 = 全学年、1〜6 = その学年の字。
   * 教育外: 0 = 教育漢字でない漢字すべて、1〜5 = その学年までに習わない漢字（その学年より後に習う教育漢字も含む）
   */
  grade?: number;
}

/** 漢字の分類情報が、その分類に当てはまるか */
export function matchesClass(info: KanjiInfo, req: Pick<HighlightRequest, "id" | "grade">): boolean {
  switch (req.id) {
    case "edu":
      return req.grade ? info.grade === req.grade : info.grade > 0;
    case "nonEdu":
      if (info.mark) return false; // 常用外と同じく、繰返し記号等は含めない
      return info.grade === 0 || (!!req.grade && info.grade > req.grade);
    case "joyo":
      return info.joyo;
    case "nonJoyo":
      return !info.joyo && !info.mark; // 繰返し記号等（々 など）は常用漢字の文章でも使うので含めない
    case "jis1":
      return info.jis === 1;
    case "jis2":
      return info.jis === 2;
    case "jis3":
      return info.jis === 3;
    case "jis4":
      return info.jis === 4;
    case "jisOutside":
      return info.jis === 0 && !info.mark; // 繰返し記号等は JIS X 0213 に収録されている
    case "aj1":
      return info.aj1 !== "none";
  }
}

/** ハイライトの名前（CSS.highlights のキー、::highlight() の引数） */
export function highlightName(id: string): string {
  return `mojilytics-cls-${id}`;
}
