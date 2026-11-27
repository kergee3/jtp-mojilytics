// 異体字の候補（spec 8.2・8.3）。DOM に依存しない部分。
// ページ上の 1 文字（書記素クラスタ）から、その AJ1 異体字グループの候補を作る。

import { isRepresentative, kanjiInfo, type Aj1Member, type JisLevel } from "./kanji-db";

export interface VariantCandidate {
  kind: "rep" | "variant";
  vs: number;
  cid: number;
  /** 同じ CID の単独コードポイント（例: 侮 U+FA30） */
  standalone?: string;
  /** 字形の表示に使う文字列（基底字 + VS。代表字も VS 付きで描いて字形を確定させる） */
  glyph: string;
  /** コピーする文字列。代表字は基底字だけ、異体字は IVS シーケンス（spec 8.3） */
  copyText: string;
  /** copyText のコードポイント表記（例: "U+845B U+E0100"） */
  codePoints: string;
  /** ページでの出現回数（この字形で書かれた文字の数） */
  pageCount: number;
  /** 選んだ（クリックした）文字の字形か */
  selected: boolean;
}

export interface VariantSet {
  /** 選んだ文字（ページに書かれていたとおり） */
  source: string;
  base: string;
  /** 基底字の分類（バッジに使う） */
  joyo: boolean;
  grade: number;
  jis: JisLevel;
  /** 代表字が先、異体字は VS の順 */
  candidates: VariantCandidate[];
}

/** 文字のコードポイント表記（例: "U+845B U+E0100"） */
export function codePointsOf(s: string): string {
  return [...s].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ");
}

/**
 * 文字 g が AJ1 異体字グループに属していれば、その候補を返す。
 * frequency（ページの漢字の出現回数）を渡すと、候補ごとのページでの出現回数を数える。
 */
export function variantSetOf(g: string, frequency: Iterable<[string, number]> = []): VariantSet | null {
  const info = kanjiInfo(g);
  const group = info.group;
  if (!group) return null;
  const rep = group.members.find((m) => isRepresentative(group, m));

  // ページでの出現回数をメンバーごとに数える。IVS なし・登録されていない IVS は代表字として数える（spec 5.2）
  const counts = new Map<Aj1Member, number>();
  for (const [h, n] of frequency) {
    const hi = kanjiInfo(h);
    if (hi.group !== group) continue;
    const m = hi.member ?? rep;
    if (m) counts.set(m, (counts.get(m) ?? 0) + n);
  }
  const selected = info.member ?? rep;

  const candidates = group.members
    .map((m): VariantCandidate => {
      const kind = isRepresentative(group, m) ? "rep" : "variant";
      const copyText = kind === "rep" ? group.base : group.base + String.fromCodePoint(m.vs);
      return {
        kind,
        vs: m.vs,
        cid: m.cid,
        ...(m.standalone ? { standalone: m.standalone } : {}),
        glyph: group.base + String.fromCodePoint(m.vs),
        copyText,
        codePoints: codePointsOf(copyText),
        pageCount: counts.get(m) ?? 0,
        selected: m === selected,
      };
    })
    .sort((a, b) => (a.kind === b.kind ? a.vs - b.vs : a.kind === "rep" ? -1 : 1));

  const baseInfo = kanjiInfo(group.base);
  return { source: g, base: group.base, joyo: baseInfo.joyo, grade: baseInfo.grade, jis: baseInfo.jis, candidates };
}

/** 候補の字形を表示するのに読み込む文字（基底字と VS） */
export function glyphTextOf(set: VariantSet): string {
  return set.candidates.map((c) => c.glyph).join("");
}
