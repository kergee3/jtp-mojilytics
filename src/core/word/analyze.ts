// 単語の分割の流れ（spec 4.1）: ブロックに区切り、日本語・英語の区間に分け、それぞれの解析器で単語にし、単語の表を作る。
// Worker が途中で進捗を送り、新しい要求が来たら打ち切れるよう、ブロックの区切りで止まるジェネレーターにする（spec 4.8）。

import { blocks, splitBlock } from "./lang-split";
import { readingOf, tokenizeJa, type JaTokenizer } from "./ja-tokenizer";
import { tokenizeEn, type EnNlp } from "./en-tokenizer";
import { buildTokenTable, reviewProperNouns, type RawToken, type TokenTable } from "./token-table";

export interface Analyzers {
  ja: JaTokenizer;
  en: EnNlp;
}

export interface Progress {
  /** 解析を終えた文字数 */
  done: number;
  total: number;
}

/** 進捗を返す間隔（文字数）。この文字数を解析するごとに 1 回止まる */
export const PROGRESS_STEP_CHARS = 20_000;

/** text を解析する。ブロックの区切りで、PROGRESS_STEP_CHARS 文字ごとに進捗を yield し、最後に単語の表を返す */
export function* analyzeSteps(text: string, analyzers: Analyzers, extractionId = 0): Generator<Progress, TokenTable> {
  const tokens: RawToken[] = [];
  let nextStop = PROGRESS_STEP_CHARS;
  for (const [start, end] of blocks(text)) {
    const en: [number, number][] = [];
    for (const span of splitBlock(text, start, end)) {
      if (span.lang === "ja") tokenizeJa(analyzers.ja, text, span.start, span.end, tokens);
      else en.push([span.start, span.end]);
    }
    tokenizeEn(analyzers.en, text, en, tokens);
    if (end >= nextStop) {
      yield { done: end, total: text.length };
      nextStop = end + PROGRESS_STEP_CHARS;
    }
  }
  reviewProperNouns(tokens);
  const table = buildTokenTable(tokens, extractionId, text);
  fillLemmaReadings(table, analyzers.ja);
  return table;
}

/** 日本語の見出し語の読みを入れる（spec 4.11）。英語の見出し語は "" のまま */
function fillLemmaReadings(table: TokenTable, ja: JaTokenizer): void {
  const done = new Uint8Array(table.lemmas.length);
  for (let i = 0; i < table.lemma.length; i++) {
    const id = table.lemma[i]!;
    if (table.lang[i] !== 0 || done[id]) continue;
    done[id] = 1;
    table.lemmaReadings[id] = readingOf(ja, table.lemmas[id]!);
  }
}

/** text を一度に解析する（テスト用） */
export function analyzeText(text: string, analyzers: Analyzers, extractionId = 0): TokenTable {
  const steps = analyzeSteps(text, analyzers, extractionId);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
