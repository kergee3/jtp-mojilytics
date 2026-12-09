// 表記の統合（spec 13.4）。見出し語の番号を「まとめた先の番号」に対応づける表を作る。
// 集計（terms.ts・aggregate.ts）はこの表で番号を置き換えて数えるので、設定を変えても解析し直さない。
//
// 見出し語の表記ゆれ（設定「表記ゆれをまとめる」。spec 13.4）
// - 漢字とかな・送り仮名: 読みと品詞の表示名が同じで、一方の漢字の集まりがもう一方の漢字の集まりに含まれる（子ども・子供、できる・出来る）。
//   含む側が 1 つに決まらないとき（こども に対して 子供 と 小供）はまとめない。固有名詞・カタカナだけの見出し語・
//   2 字以下のひらがなだけの名詞は入れない
// - 長音符: 品詞の表示名が同じカタカナだけの見出し語で、末尾の「ー」を除いた形（3 字以上）が同じ（サーバー・サーバ）
// - 英語のハイフン: 品詞の表示名が同じで、ハイフンを除いた形が同じ（e-mail・email。大文字・小文字は区別する）
// どの規則も、品詞の表示名が「機能語」「数」「その他」の見出し語は入れない
// 表記別の異体字のまとめは、表記別のタブとともに Phase 18 でなくした（spec 18.3）

import { POS_ID, POS_LABELS } from "./pos";
import type { TokenTable } from "./token-table";

const HAN_CHAR = /\p{Script=Han}/gu;
const KATAKANA_ONLY = /^[ァ-ヺー]+$/;
/** 長音符の規則で、末尾の「ー」を除いた形に要る字数 */
const MIN_LONG_VOWEL_STEM = 3;

/** 番号の組を 1 つのまとまりにする（union-find） */
class UnionFind {
  private readonly parent: Int32Array;
  constructor(n: number) {
    this.parent = Int32Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    const p = this.parent;
    while (p[x] !== x) {
      p[x] = p[p[x]!]!;
      x = p[x]!;
    }
    return x;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    // 小さい番号（ページで先に出た語）を根にする
    if (ra < rb) this.parent[rb] = ra;
    else if (rb < ra) this.parent[ra] = rb;
  }
  /** 番号 → まとまりの根の番号 */
  roots(): Int32Array {
    return Int32Array.from(this.parent, (_, i) => this.find(i));
  }
}

/** key ごとに番号を集める */
function bucket(ids: Iterable<number>, keyOf: (id: number) => string | null): Map<string, number[]> {
  const m = new Map<string, number[]>();
  for (const id of ids) {
    const k = keyOf(id);
    if (k === null) continue;
    const list = m.get(k);
    if (list) list.push(id);
    else m.set(k, [id]);
  }
  return m;
}

/** 見出し語ごとの言語（最初の出現の言語。0: 日本語 1: 英語）と、最も多い品詞の表示名の番号 */
function lemmaAttributes(table: TokenTable): { lang: Int8Array; pos: Uint8Array } {
  const n = table.lemmas.length;
  const L = POS_LABELS.length;
  const lang = new Int8Array(n).fill(-1);
  const counts = new Int32Array(n * L);
  for (let i = 0; i < table.lemma.length; i++) {
    const id = table.lemma[i]!;
    if (lang[id] === -1) lang[id] = table.lang[i]!;
    counts[id * L + table.pos[i]!]!++;
  }
  const pos = new Uint8Array(n);
  for (let id = 0; id < n; id++) {
    let best = 0;
    for (let p = 1; p < L; p++) if (counts[id * L + p]! > counts[id * L + best]!) best = p;
    pos[id] = best;
  }
  return { lang, pos };
}

/** 漢字の集まり（重なりを除いて並べた文字列） */
function kanjiSet(s: string): string {
  return [...new Set(s.match(HAN_CHAR) ?? [])].sort().join("");
}

/** a の字がすべて b に含まれるか（a・b は kanjiSet の値） */
function isSubset(a: string, b: string): boolean {
  for (const ch of a) if (!b.includes(ch)) return false;
  return true;
}

/**
 * 漢字とかな・送り仮名の規則。ids は読みと品詞が同じ見出し語。漢字の集まりが同じものを組にし、
 * 組の漢字の集まりを含む組のうち、いちばん大きいものが 1 つに決まれば、その組にまとめる
 */
function unionKanjiKana(ids: number[], lemmas: string[], uf: UnionFind): void {
  const classes = bucket(ids, (id) => kanjiSet(lemmas[id]!));
  for (const members of classes.values()) for (const id of members) uf.union(members[0]!, id);
  const keys = [...classes.keys()];
  for (const c of keys) {
    const supers = keys.filter((d) => d !== c && d.length > c.length && isSubset(c, d));
    const maximal = supers.filter((d) => !supers.some((e) => e !== d && e.length > d.length && isSubset(d, e)));
    if (maximal.length === 1) uf.union(classes.get(c)![0]!, classes.get(maximal[0]!)![0]!);
  }
}

/**
 * まとめの対象にしない品詞の表示名。「機能語」は助詞・助動詞・接尾などをまとめた表示名なので、同じ表示名でも品詞が違う
 * （助詞の「は」と接尾の「派」）。日本語版 Wikipedia で、の・ノ、は・派、が・画 などを誤ってまとめたため外した（Phase 10）
 */
const EXCLUDED_POS = new Set([POS_ID["機能語"], POS_ID["数"], POS_ID["その他"]]);
/** かなだけの名詞を、漢字の見出し語とまとめるのに要る字数（いし・医師、め・芽 のような短い語は、ほかの漢字の語の見込みが大きい） */
const MIN_KANA_NOUN = 3;
const HIRAGANA_ONLY = /^[ぁ-ゖゝゞー]+$/;

/**
 * 漢字とかな・送り仮名の規則に入れる見出し語か。固有名詞と、カタカナだけの見出し語は入れない（カタカナは別の意味や名前を
 * 表すのに使い分けることが多い: キジ・生地、マツダ・松田）。ひらがなだけの名詞は MIN_KANA_NOUN 字以上だけ
 */
function kanjiKanaEligible(lemma: string, pos: number): boolean {
  if (pos === POS_ID["固有名詞"] || KATAKANA_ONLY.test(lemma)) return false;
  return !(pos === POS_ID["名詞"] && HIRAGANA_ONLY.test(lemma) && lemma.length < MIN_KANA_NOUN);
}

/** 見出し語の番号 → 表記ゆれでまとめた先の見出し語の番号（spec 13.4） */
export function spellingMerge(table: TokenTable): Int32Array {
  const { lemmas, lemmaReadings } = table;
  const { lang, pos } = lemmaAttributes(table);
  const uf = new UnionFind(lemmas.length);
  const ids = [...lemmas.keys()].filter((id) => lang[id] !== -1 && !EXCLUDED_POS.has(pos[id]!));

  // 漢字とかな・送り仮名（読みの分かる日本語の見出し語）
  const byReading = bucket(ids, (id) =>
    lang[id] === 0 && lemmaReadings[id] && kanjiKanaEligible(lemmas[id]!, pos[id]!) ? `${lemmaReadings[id]}\u0000${pos[id]}` : null,
  );
  for (const group of byReading.values()) if (group.length > 1) unionKanjiKana(group, lemmas, uf);

  // 長音符（カタカナだけの見出し語）
  const byStem = bucket(ids, (id) => {
    const l = lemmas[id]!;
    if (lang[id] !== 0 || !KATAKANA_ONLY.test(l)) return null;
    const stem = l.replace(/ー+$/, "");
    return stem.length >= MIN_LONG_VOWEL_STEM ? `${stem}\u0000${pos[id]}` : null;
  });
  // 英語のハイフン（大文字・小文字は区別する。the・THE、IT・it をまとめないため）
  const byHyphen = bucket(ids, (id) => (lang[id] === 1 && lemmas[id]!.includes("-") ? `${lemmas[id]!.replaceAll("-", "")}\u0000${pos[id]}` : null));
  for (const id of ids) {
    // ハイフンのない形（email）も、ハイフンのある形（e-mail）の組に入れる
    if (lang[id] !== 1 || lemmas[id]!.includes("-")) continue;
    byHyphen.get(`${lemmas[id]}\u0000${pos[id]}`)?.push(id);
  }
  for (const group of [...byStem.values(), ...byHyphen.values()]) for (const id of group) uf.union(group[0]!, id);

  return uf.roots();
}

