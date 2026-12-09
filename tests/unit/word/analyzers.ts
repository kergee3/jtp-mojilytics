/// <reference types="node" />
// 単体テストで使う解析器（kuromoji.js は Node.js 用の辞書の読み込みで、node_modules の辞書を読む）。
// 辞書の読み込みに約 0.3 秒かかるので、テストファイルごとに 1 回だけ読み込む。

import { TokenizerBuilder } from "@patdx/kuromoji";
import NodeDictionaryLoader from "@patdx/kuromoji/node";
import winkNLP from "wink-nlp";
import model from "wink-eng-lite-web-model";
import { analyzeText, type Analyzers } from "@/src/core/word/analyze";
import { POS_LABELS } from "@/src/core/word/pos";
import type { TokenTable } from "@/src/core/word/token-table";

let analyzers: Promise<Analyzers> | null = null;

export function loadAnalyzers(): Promise<Analyzers> {
  // オプション名は README の dicPath ではなく dic_path（@patdx/kuromoji 1.0.4）
  analyzers ??= new TokenizerBuilder({ loader: new NodeDictionaryLoader({ dic_path: "node_modules/@patdx/kuromoji/dict/" }) })
    .build()
    .then((ja) => ({ ja, en: winkNLP(model) }));
  return analyzers;
}

export interface Word {
  surface: string;
  lemma: string;
  pos: string;
  kind: "content" | "function" | "number";
  lang: "ja" | "en";
  start: number;
  end: number;
}

/** 単語の表を、確かめやすい形の一覧にする */
export function words(table: TokenTable): Word[] {
  return Array.from(table.start, (_, i) => ({
    surface: table.surfaces[table.surface[i]!]!,
    lemma: table.lemmas[table.lemma[i]!]!,
    pos: POS_LABELS[table.pos[i]!]!,
    kind: (["content", "function", "number"] as const)[table.kind[i]!]!,
    lang: table.lang[i] === 0 ? ("ja" as const) : ("en" as const),
    start: table.start[i]!,
    end: table.end[i]!,
  }));
}

export async function analyze(text: string): Promise<Word[]> {
  return words(analyzeText(text, await loadAnalyzers()));
}

/** 「表記/見出し語/品詞」の形で並べる（kind が content 以外は末尾に印を付ける） */
export async function brief(text: string): Promise<string[]> {
  return (await analyze(text)).map((w) => `${w.surface}/${w.lemma}/${w.pos}${w.kind === "content" ? "" : `(${w.kind})`}`);
}
