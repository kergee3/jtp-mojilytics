// 英語の区間の解析（spec 9.4）。winkNLP のラッパー。
//
// - 1 つのブロックの英語の区間を、改行 2 つで区切ってまとめて 1 回の readDoc() に渡す
// - 前処理は長さを変えない置き換え（全角英数字 → 半角）だけ。表記は元のまま持つ
// - トークンの位置は、値と precedingSpaces から求める。照合できなければ indexOf で先を探す
// - 見出し語: 固有名詞と、2 字以上がすべて大文字の語は、表記（半角にそろえたもの）をそのまま使う。それ以外は winkNLP の見出し語
// - 先頭だけ大文字の固有名詞は、見直しの対象にする。文の最初の単語は、1 字目を小文字にして解析し直した結果も持つ（spec 9.4.1）

import type winkNLP from "wink-nlp";
import type { ItemSentence, ItemToken, Tokens } from "wink-nlp";
import { enPos, KIND, type PosInfo } from "./pos";
import { EN_STOPWORDS } from "./stopwords";
import { toHalfWidthAlnum } from "./text-utils";
import type { RawToken } from "./token-table";

export type EnNlp = ReturnType<typeof winkNLP>;
type ReviewAlt = NonNullable<RawToken["review"]>["alt"];

/**
 * winkNLP の its の関数で取り出す。its.lemma の型が out() の引数の型と合わない（winkNLP 2.4.0 の型定義）ので、ここで型をそろえる
 */
function outAll(tokens: Tokens, its: unknown): string[] {
  return (tokens.out as (f: unknown) => string[])(its);
}
function outOne(token: ItemToken, its: unknown): string {
  return (token.out as (f: unknown) => string)(its);
}

/** 区間の間に入れる区切り（winkNLP では SPACE のトークンになり、文がつながらない） */
const SPAN_GLUE = "\n\n";
const TITLE_CASE = /^\p{Lu}\p{Ll}+$/u;
const NOT_WORD_TAGS = new Set(["PUNCT", "SYM", "SPACE"]);

/** 2 字以上がすべて大文字の語（US・AI）。小文字を含まず、大文字が 2 字以上 */
function isAllCaps(s: string): boolean {
  if (/\p{Ll}/u.test(s)) return false;
  let n = 0;
  for (const _ of s.matchAll(/\p{Lu}/gu)) if (++n >= 2) return true;
  return false;
}

function lemmaOf(tag: string, norm: string, winkLemma: string): string {
  return tag === "PROPN" || isAllCaps(norm) ? norm : winkLemma;
}

function kindOf(info: PosInfo, lemma: string): RawToken["kind"] {
  const kind = info.kind as RawToken["kind"];
  return kind === KIND.content && EN_STOPWORDS.has(lemma.toLowerCase()) ? KIND.function : kind;
}

/** text の英語の区間 spans（位置の昇順）をまとめて解析し、記号以外の単語を out に加える */
export function tokenizeEn(nlp: EnNlp, text: string, spans: [number, number][], out: RawToken[]): void {
  if (spans.length === 0) return;
  const its = nlp.its;
  /** 区間ごとの、まとめた文字列の上での開始位置 */
  const joinedStarts: number[] = [];
  let length = 0;
  const parts = spans.map(([s, e], k) => {
    if (k > 0) length += SPAN_GLUE.length;
    joinedStarts.push(length);
    length += e - s;
    return toHalfWidthAlnum(text.slice(s, e));
  });
  const joined = parts.join(SPAN_GLUE);
  const doc = nlp.readDoc(joined);
  const tokens = doc.tokens();
  const values = tokens.out() as string[];
  const tags = outAll(tokens, its.pos);
  const lemmas = outAll(tokens, its.lemma);
  const spaces = outAll(tokens, its.precedingSpaces);

  // まとめた文字列の上でのトークンの位置
  const starts = new Int32Array(values.length).fill(-1);
  let pos = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    pos += spaces[i]!.length;
    const at = joined.startsWith(v, pos) ? pos : joined.indexOf(v, pos);
    if (at < 0) continue;
    starts[i] = at;
    pos = at + v.length;
  }

  // 文の最初の単語（区間の最初の単語も含める）と、その見直しの結果（spec 9.4.1）
  const reviews = new Map<number, RawToken["review"]>();
  const firstWords = new Set<number>();
  doc.sentences().each((sentence: ItemSentence) => {
    const st = sentence.tokens();
    for (let k = 0; k < st.length(); k++) {
      const index = st.itemAt(k).index();
      if (!NOT_WORD_TAGS.has(tags[index]!)) {
        firstWords.add(index);
        break;
      }
    }
  });
  {
    // 区間の最初の単語（winkNLP が改行 2 つで文を区切らなかったときのため）
    let k = 0;
    let lastSpan = -1;
    for (let i = 0; i < values.length; i++) {
      if (starts[i]! < 0 || NOT_WORD_TAGS.has(tags[i]!)) continue;
      while (k + 1 < joinedStarts.length && starts[i]! >= joinedStarts[k + 1]!) k++;
      if (k !== lastSpan) {
        firstWords.add(i);
        lastSpan = k;
      }
    }
  }
  // 先頭だけ大文字の固有名詞はすべて、同じページの小文字の表記に合わせる対象にする（見出しや文献名の Language など）。
  // 解析し直す（alt）のは文の最初の単語だけ
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (tags[i] !== "PROPN" || !TITLE_CASE.test(v) || starts[i]! < 0) continue;
    reviews.set(i, { lower: v.toLowerCase(), alt: firstWords.has(i) ? reanalyze(nlp, joined, starts[i]!, i, values) : null });
  }

  // 元のテキストの位置に戻して加える
  let k = 0;
  for (let i = 0; i < values.length; i++) {
    const at = starts[i]!;
    if (at < 0) continue;
    while (k + 1 < joinedStarts.length && at >= joinedStarts[k + 1]!) k++;
    const v = values[i]!;
    const tag = tags[i]!;
    const info = enPos(tag, v);
    if (info.kind === "symbol") continue;
    const origStart = spans[k]![0] + (at - joinedStarts[k]!);
    const lemma = lemmaOf(tag, v, lemmas[i]!);
    const token: RawToken = {
      start: origStart,
      end: origStart + v.length,
      surface: text.slice(origStart, origStart + v.length),
      lemma,
      label: info.label,
      kind: kindOf(info, lemma),
      lang: 1,
    };
    const review = reviews.get(i);
    if (review) token.review = review;
    out.push(token);
  }
}

/**
 * 文頭の 1 字を小文字にした文を解析し直し、その語の見出し語・品詞を返す（spec 9.4.1）。
 * 文は、その語から次の改行 2 つ（区間の区切り）か文末の句読点までとする
 */
function reanalyze(nlp: EnNlp, joined: string, at: number, index: number, values: string[]): ReviewAlt {
  const its = nlp.its;
  let end = joined.indexOf(SPAN_GLUE, at);
  if (end < 0) end = joined.length;
  const m = /[.!?](?=\s|$)/.exec(joined.slice(at, end));
  if (m) end = at + m.index + 1;
  const sentence = joined[at]!.toLowerCase() + joined.slice(at + 1, end);
  const first = nlp.readDoc(sentence).tokens().itemAt(0);
  if (!first || (first.out() as string).toLowerCase() !== values[index]!.toLowerCase()) return null;
  const tag = outOne(first, its.pos);
  const info = enPos(tag, values[index]!);
  if (info.kind === "symbol") return null;
  const lemma = lemmaOf(tag, values[index]!, outOne(first, its.lemma));
  return { lemma, label: info.label, kind: kindOf(info, lemma) };
}
