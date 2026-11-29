// 漢字分類（教育漢字・常用漢字・JIS 水準）と Adobe-Japan1 異体字グループの索引（spec 5 章）。
// データは src/data/*.json（scripts/build-data で生成）。初めて使うときに一度だけ展開する。

import classesJson from "@/src/data/kanji-classes.json";
import aj1Json from "@/src/data/aj1-variants.json";
import { isIvs } from "./segment";

export type Grade = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = 教育漢字ではない
export type JisLevel = 0 | 1 | 2 | 3 | 4; // 0 = JIS X 0213 の漢字ではない
/** rep: 代表字として出現 / variant: 異体字として出現 / none: AJ1 の異体字グループに属さない */
export type Aj1Role = "rep" | "variant" | "none";

export interface Aj1Member {
  /** 異体字セレクタのコードポイント（U+E0100〜） */
  vs: number;
  cid: number;
  /** 同じ CID に割り当てられた単独コードポイント（例: 侮 U+FA30） */
  standalone?: string;
}

export interface Aj1Group {
  base: string;
  /** 代表 CID（CMap で基底字に割り当てられた CID） */
  repCid: number;
  members: Aj1Member[];
}

export interface KanjiInfo {
  grade: Grade;
  joyo: boolean;
  jis: JisLevel;
  /** くり返し記号など（仝々〆〇）。JIS X 0213 では 1 面 1 区（非漢字の領域）にある字 */
  mark: boolean;
  aj1: Aj1Role;
  group?: Aj1Group;
  /** IVS 付き・単独コードポイントで書かれていた場合の該当メンバー */
  member?: Aj1Member;
}

// ---------------------------------------------------------------- くり返し記号など
/**
 * 漢字のように使うが、JIS X 0208 / 0213 では漢字の水準ではなく 1 区（記号の領域）に置かれている字（spec 5.1）。
 * 仝 1-1-24（同上記号）、々 1-1-25（同の字点）、〆 1-1-26（しめ）、〇 1-1-27（漢数字のゼロ）。
 * 文字種は漢字として数え、漢字分類では「くり返し記号など」の段にまとめる。常用漢字表にないが「常用外」には含めない
 */
export const KANJI_MARKS = "々〆〇仝";
const MARK_CODE_POINTS = new Set([...KANJI_MARKS].map((c) => c.codePointAt(0)!));

// ---------------------------------------------------------------- 分類フラグ
// ビット 0-2: 学年（0〜6）、ビット 3: 常用、ビット 4-6: JIS 水準（0〜4）
const JOYO_BIT = 1 << 3;
const JIS_SHIFT = 4;

let flags: Map<number, number> | null = null;

function getFlags(): Map<number, number> {
  if (flags) return flags;
  const map = new Map<number, number>();
  const add = (chars: string, bits: number) => {
    for (const c of chars) {
      const cp = c.codePointAt(0)!;
      map.set(cp, (map.get(cp) ?? 0) | bits);
    }
  };
  for (const [grade, chars] of Object.entries(classesJson.edu)) add(chars, Number(grade));
  add(classesJson.joyo, JOYO_BIT);
  for (const [level, chars] of Object.entries(classesJson.jis)) add(chars, Number(level) << JIS_SHIFT);
  flags = map;
  return map;
}

// ---------------------------------------------------------------- AJ1 異体字
interface Aj1Index {
  byBase: Map<number, Aj1Group>;
  byStandalone: Map<number, { group: Aj1Group; member: Aj1Member }>;
}

let aj1: Aj1Index | null = null;

function getAj1(): Aj1Index {
  if (aj1) return aj1;
  const byBase = new Map<number, Aj1Group>();
  const byStandalone = new Map<number, { group: Aj1Group; member: Aj1Member }>();
  for (const g of aj1Json.groups) {
    const group: Aj1Group = {
      base: g.b,
      repCid: g.r,
      members: g.m.map((m) => ({
        vs: 0xe0100 + m.v,
        cid: m.c,
        ...("s" in m && m.s ? { standalone: m.s } : {}),
      })),
    };
    byBase.set(g.b.codePointAt(0)!, group);
    for (const member of group.members) {
      for (const c of member.standalone ?? "") byStandalone.set(c.codePointAt(0)!, { group, member });
    }
  }
  aj1 = { byBase, byStandalone };
  return aj1;
}

/** 基底字が AJ1 異体字グループを持つ場合、そのグループ */
export function aj1GroupOf(baseCp: number): Aj1Group | undefined {
  return getAj1().byBase.get(baseCp);
}

/**
 * 単独コードポイントで符号化された異体字（侮 U+FA30 など）なら、そのグループの基底字のコードポイント。
 * 検索で異体字を同一視するときに使う
 */
export function standaloneBaseOf(cp: number): number | undefined {
  return getAj1().byStandalone.get(cp)?.group.base.codePointAt(0);
}

/** メンバーが代表字か（代表 CID と同じ CID か） */
export function isRepresentative(group: Aj1Group, member: Aj1Member): boolean {
  return member.cid === group.repCid;
}

// ---------------------------------------------------------------- データの情報
/** 生成元の資料の版（設定画面の「このデータについて」に表示する） */
export const DATA_VERSION: Record<string, string> = classesJson.version;

/** 分類ごとの字数（設定画面に表示する） */
export function dataSummary() {
  const count = (s: string) => [...s].length;
  const edu = Object.values(classesJson.edu).reduce((n, s) => n + count(s), 0);
  const jis = Object.fromEntries(Object.entries(classesJson.jis).map(([level, s]) => [level, count(s)])) as Record<string, number>;
  const groups = aj1Json.groups.length;
  const variants = aj1Json.groups.reduce((n, g) => n + g.m.filter((m) => m.c !== g.r).length, 0);
  return { edu, joyo: count(classesJson.joyo), jis, aj1Groups: groups, aj1Variants: variants };
}

// ---------------------------------------------------------------- 公開 API
/**
 * 漢字の書記素クラスタ g の分類を返す。
 * 教育・常用・JIS の分類は IVS を除いたコードポイントで判定する（spec 5.1）。
 */
export function kanjiInfo(g: string): KanjiInfo {
  const base = g.codePointAt(0)!;
  const f = getFlags().get(base) ?? 0;
  const info: KanjiInfo = {
    grade: (f & 0b111) as Grade,
    joyo: (f & JOYO_BIT) !== 0,
    jis: ((f >> JIS_SHIFT) & 0b111) as JisLevel,
    mark: MARK_CODE_POINTS.has(base),
    aj1: "none",
  };

  const { byBase, byStandalone } = getAj1();
  const group = byBase.get(base);
  if (group) {
    info.group = group;
    const second = g.codePointAt(base > 0xffff ? 2 : 1);
    const member = second !== undefined && isIvs(second) ? group.members.find((m) => m.vs === second) : undefined;
    info.member = member;
    // IVS なし、代表 CID の IVS、または AJ1 に登録されていない IVS（他のコレクションの IVS など）は代表字として扱う
    info.aj1 = member && !isRepresentative(group, member) ? "variant" : "rep";
    return info;
  }
  const linked = byStandalone.get(base);
  if (linked) {
    info.group = linked.group;
    info.member = linked.member;
    info.aj1 = isRepresentative(linked.group, linked.member) ? "rep" : "variant";
  }
  return info;
}
