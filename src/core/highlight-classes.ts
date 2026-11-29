// ハイライトできる漢字分類（spec 6 章）。サイドパネルと Content Script の両方で使う。

import type { KanjiInfo } from "./kanji-db";

export const HIGHLIGHT_CLASS_IDS = ["edu", "joyo", "nonJoyo", "marks", "jis1", "jis2", "jis3", "jis4", "jisOutside", "aj1"] as const;
export type HighlightClassId = (typeof HIGHLIGHT_CLASS_IDS)[number];

export const HIGHLIGHT_CLASS_LABELS: Record<HighlightClassId, string> = {
  edu: "教育漢字",
  joyo: "常用漢字",
  nonJoyo: "常用外",
  marks: "くり返し記号など",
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
  joyo: "#56b4e9",
  nonJoyo: "#d55e00",
  marks: "#44aa99",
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
  /** 教育漢字のときだけ使う。0 = 全学年、1〜6 = その学年 */
  grade?: number;
}

/** 漢字の分類情報が、その分類に当てはまるか */
export function matchesClass(info: KanjiInfo, req: Pick<HighlightRequest, "id" | "grade">): boolean {
  switch (req.id) {
    case "edu":
      return req.grade ? info.grade === req.grade : info.grade > 0;
    case "joyo":
      return info.joyo;
    case "nonJoyo":
      return !info.joyo && !info.mark; // くり返し記号など（々 など）は常用漢字の文章でも使うので含めない
    case "marks":
      return info.mark;
    case "jis1":
      return info.jis === 1;
    case "jis2":
      return info.jis === 2;
    case "jis3":
      return info.jis === 3;
    case "jis4":
      return info.jis === 4;
    case "jisOutside":
      return info.jis === 0 && !info.mark; // くり返し記号などは JIS X 0213 の 1 面 1 区にある
    case "aj1":
      return info.aj1 !== "none";
  }
}

/** ハイライトの名前（CSS.highlights のキー、::highlight() の引数） */
export function highlightName(id: string): string {
  return `mojilytics-cls-${id}`;
}
