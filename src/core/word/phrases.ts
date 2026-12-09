// フレーズ（spec 15 章。もとの N-gram）。区切りなく続く n 要素の並びを、要素のキーの並びでまとめて数える。
//
// - 要素は、単語のタブの単位（辞書の用語・複合語・1 語。terms.ts の buildTerms）。機能語・数も 1 語の要素にする。
//   複合語・用語は 1 つの要素なので、その途中で始まる・終わる並び（地球温暖、ガスの排出）はできない
// - 要素の間の区切り（単語の表の brk）が 0 の並びだけを数える。記号・句読点・改行をまたがない
// - 先頭か末尾の要素が数えない語（機能語・数。設定による）の並びは数えない。複合語・用語はいつも数える
// - すべての要素が名詞の並び（複合語・用語か、複合語での役割が 0 以外の語）のものは数えない（単語のタブの複合語と重なるため）
// - 行の見出しは、最後の要素が日本語の動詞・形容詞なら、その語だけを見出し語にした文字列（影響を受ける）。
//   表記の内訳とハイライトの範囲は、その後ろに続く助動詞まで含める（影響を受けた）。
//   ただし、意味を変える助動詞（否定・受け身・使役・希望。足りない、引き起こされた）が続くときは、その助動詞の見出し語も
//   行のキーに入れて別の行にし、見出しは本文の文字列にする（「全く足りない」を「全く足りる」と出さないように）
// - 日本語の要素を含む並びの言語は日本語、英語の要素だけなら英語

import { countsKind, type CountOptions } from "./aggregate";
import { POS_ID } from "./pos";
import { BRK, type TokenTable } from "./token-table";
import { matchesLangFilter, type UnitList } from "./units";

export type PhraseSize = 2 | 3;

/** フレーズの語数の既定（spec 15 章） */
export const DEFAULT_PHRASE_SIZE: PhraseSize = 3;

/** 日本語の動詞・形容詞の後ろで、表記の内訳とハイライトの範囲に含める助動詞（見出し語） */
const AUXILIARIES = new Set(["た", "だ", "れる", "られる", "せる", "させる", "ない", "ぬ", "ます", "です", "たい"]);

/** AUXILIARIES のうち、意味を変えるので行のキーに入れるもの（否定・受け身・使役・希望） */
const MEANINGFUL = new Set(["れる", "られる", "せる", "させる", "ない", "ぬ", "たい"]);

/** 名前の一覧に番号を付ける */
class Interner<K> {
  readonly ids = new Map<K, number>();
  readonly names: string[] = [];
  id(key: K, name: () => string): number {
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.names.length;
      this.names.push(name());
      this.ids.set(key, id);
    }
    return id;
  }
}

/** 空白の並びを空白 1 つにする */
const squash = (s: string) => s.replace(/\s+/g, " ");

/**
 * n 要素の並びの一覧を作る。elements は、すべての語を単位にした用語の単位（buildTerms に、機能語・数を含め、
 * 言語で絞り込まない数え方と、複合語をまとめる設定を渡したもの）。text は解析した文字列
 */
export function buildPhrases(table: TokenTable, text: string, n: PhraseSize, opts: CountOptions, elements: UnitList): UnitList {
  const E = elements.key.length;
  const isUnit = (e: number) => elements.pos[e] === POS_ID["複合語"] || elements.pos[e] === POS_ID["用語"];
  const counted = (e: number) => isUnit(e) || countsKind(table, elements.first[e]!, opts);
  const nominal = (e: number) => isUnit(e) || table.join[elements.first[e]!] !== 0;
  const startOf = (e: number) => (elements.start ? elements.start[e]! : table.start[elements.first[e]!]!);
  const endOf = (e: number) => (elements.end ? elements.end[e]! : table.end[elements.last[e]!]!);
  /** 要素の見出し語の並びでの名前（コピーの「見出し語の並び」の列。複合語・用語の中は + でつなぐ） */
  const elementName = (e: number) => elements.keyNames[elements.key[e]!]!.split("\t")[1]!.replaceAll(" ", "+");
  const K = elements.keyNames.length;
  // 要素のキーの番号の並びを 1 つの数にする（K^n が安全な整数に収まるとき）。収まらなければ文字列にする
  const numeric = K ** n < Number.MAX_SAFE_INTEGER;
  const keys = new Interner<number | string>();
  const subs = new Interner<string>();
  const firsts: number[] = [];
  const lasts: number[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const keyIds: number[] = [];
  const subIds: number[] = [];
  const langs: number[] = [];
  /** 行ごとの見出しの回数（最も多いものを行の見出しにする） */
  const heads: Map<string, number>[] = [];
  const summary = { total: 0, ja: 0, en: 0 };

  // ヘッダーの延べ語数（単語の数。単語のタブと同じ）
  for (let i = 0; i < table.start.length; i++) {
    if (!countsKind(table, i, opts)) continue;
    if (table.lang[i] === 0) summary.ja++;
    else summary.en++;
  }

  for (let e = 0; e + n - 1 < E; e++) {
    const l = e + n - 1;
    if (!counted(e) || !counted(l)) continue;
    let ok = true;
    let allNominal = nominal(e);
    let lang = elements.lang[e]!;
    for (let k = e + 1; k <= l; k++) {
      if (table.brk[elements.first[k]!] !== BRK.joined) ok = false;
      if (!nominal(k)) allNominal = false;
      if (elements.lang[k] === 0) lang = 0;
    }
    if (!ok || allNominal || !matchesLangFilter(lang, opts.lang)) continue;

    let key: number | string;
    if (numeric) {
      key = 0;
      for (let k = e; k <= l; k++) key = key * K + elements.key[k]!;
    } else {
      const parts: number[] = [];
      for (let k = e; k <= l; k++) parts.push(elements.key[k]!);
      key = parts.join(",");
    }
    const start = startOf(e);
    let end = endOf(l);
    let lastToken = elements.last[l]!;
    let head: string | null = null;
    /** 意味を変える助動詞の見出し語（行のキーに入れる） */
    const marks: string[] = [];
    // 最後の要素が日本語の動詞・形容詞の 1 語なら、見出しはその語を見出し語にし、範囲は後ろの助動詞まで広げる
    const lt = elements.first[l]!;
    if (!isUnit(l) && table.lang[lt] === 0 && (table.pos[lt] === POS_ID["動詞"] || table.pos[lt] === POS_ID["形容詞"])) {
      for (let j = lt + 1; j < table.start.length && table.brk[j] === BRK.joined && table.lang[j] === 0; j++) {
        const aux = table.lemmas[table.lemma[j]!]!;
        if (!AUXILIARIES.has(aux)) break;
        if (MEANINGFUL.has(aux)) marks.push(aux);
        end = table.end[j]!;
        lastToken = j;
      }
      if (marks.length === 0) head = squash(text.slice(start, table.start[lt]!)) + table.lemmas[table.lemma[lt]!]!;
      else key = `${key}|${marks.join("+")}`;
    }
    const k = keys.id(key, () => {
      const names: string[] = [];
      for (let x = e; x <= l; x++) names.push(elementName(x));
      return [...names, ...marks].join(" ");
    });
    const sub = squash(text.slice(start, end));
    head ??= sub;
    (heads[k] ??= new Map()).set(head, (heads[k]!.get(head) ?? 0) + 1);
    firsts.push(elements.first[e]!);
    lasts.push(lastToken);
    starts.push(start);
    ends.push(end);
    keyIds.push(k);
    subIds.push(subs.id(sub, () => sub));
    langs.push(lang);
  }
  summary.total = firsts.length;
  // 行の見出し: 最も多い見出し（同じならページで先に出たもの）
  const displayNames = heads.map((m) => {
    let best = "";
    let c = -1;
    for (const [h, x] of m) if (x > c) [best, c] = [h, x];
    return best;
  });
  return {
    first: Int32Array.from(firsts),
    last: Int32Array.from(lasts),
    start: Int32Array.from(starts),
    end: Int32Array.from(ends),
    key: Int32Array.from(keyIds),
    keyNames: keys.names,
    displayNames,
    sub: Int32Array.from(subIds),
    subNames: subs.names,
    pos: new Uint8Array(firsts.length).fill(POS_ID["その他"]),
    lang: Uint8Array.from(langs),
    summary,
  };
}

/** フレーズの要素を作るときの数え方（すべての語を単位にし、言語で絞り込まない） */
export const ELEMENT_COUNT_OPTIONS: CountOptions = { includeFunction: true, includeNumbers: true, lang: "all" };
