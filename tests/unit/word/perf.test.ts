/// <reference types="node" />
// Phase 2 の完了条件: 10 万文字のサンプル文字列の解析が Node.js で 1 秒以内に終わる。Phase 12: 共起語の一覧が 50 ms 以内。Phase 13: 用語の照合が 100 ms 以内。
// サンプルは日英混在の仕様書（docs/*.md）を 10 万文字になるまでくり返したもの。

import { beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyzeText } from "@/src/core/word/analyze";
import { aggregate, DEFAULT_COUNT_OPTIONS } from "@/src/core/word/aggregate";
import { cooccurrences, sentenceIds, tokenItems } from "@/src/core/word/cooccur";
import { buildTerms, matchTerms, parseDictionary } from "@/src/core/word/terms";
import { loadAnalyzers } from "./analyzers";

beforeAll(async () => {
  await loadAnalyzers();
});

it("10 万文字の解析と集計が 1 秒以内", async () => {
  const src = readFileSync("docs/spec.md", "utf8") + readFileSync("docs/development.md", "utf8");
  let text = "";
  while (text.length < 100_000) text += src;
  text = text.slice(0, 100_000);
  const analyzers = await loadAnalyzers();
  analyzeText(text.slice(0, 5000), analyzers); // 準備運転

  const t0 = performance.now();
  const table = analyzeText(text, analyzers);
  const analyzeMs = performance.now() - t0;
  const t1 = performance.now();
  aggregate(table, "surface", DEFAULT_COUNT_OPTIONS);
  aggregate(table, "lemma", DEFAULT_COUNT_OPTIONS);
  const aggregateMs = performance.now() - t1;

  // Phase 12 の完了条件: 共起語の一覧（最も多い見出し語の共起語。文の分け方を含む）が 50 ms 以内
  const lemmaRows = aggregate(table, "lemma", DEFAULT_COUNT_OPTIONS).rows;
  const t2 = performance.now();
  const co = cooccurrences(tokenItems(table, sentenceIds(table), "lemma", DEFAULT_COUNT_OPTIONS, null), lemmaRows[0]!.keyId, lemmaRows, "count");
  const cooccurMs = performance.now() - t2;

  console.info(
    `解析 ${analyzeMs.toFixed(0)} ms（${table.start.length} 語）、集計（2 種類）${aggregateMs.toFixed(0)} ms、` +
      `共起語「${lemmaRows[0]!.key}」${cooccurMs.toFixed(1)} ms（${co.rows.length} 語）`,
  );
  expect(analyzeMs).toBeLessThan(1000);
  expect(aggregateMs).toBeLessThan(100);
  expect(cooccurMs).toBeLessThan(50);

  // Phase 13 の完了条件: 用語辞書 1,000 表記と 10 万文字の照合が 100 ms 以内（spec 15 章）。
  // 辞書は、本文の見出し語 500 個と、本文にない作った表記 500 個（半分は本文の語で始まる）
  const lemmas = lemmaRows.slice(0, 500).map((r) => r.key);
  const made = Array.from({ length: 500 }, (_, i) => (i % 2 ? `${lemmas[i]} 拡張${i}` : `用語${i} term${i}`));
  const dictText = [...lemmas, ...made].map((f, i) => (i % 3 === 0 ? `${f}, ${f}の別表記` : f)).join("\n");
  const dict = parseDictionary(dictText);
  const t3 = performance.now();
  const matches = matchTerms(table, text, dict);
  const matchMs = performance.now() - t3;
  const t4 = performance.now();
  const units = buildTerms(table, dict, matches, DEFAULT_COUNT_OPTIONS, { autoCompounds: true });
  const termsMs = performance.now() - t4;
  console.info(`用語の照合 ${matchMs.toFixed(1)} ms（辞書の表記 ${dict.formCount}、一致 ${matches.length}）、用語の単位への区切り ${termsMs.toFixed(1)} ms（${units.key.length} 単位）`);
  expect(dict.formCount).toBeGreaterThanOrEqual(1000);
  expect(matchMs).toBeLessThan(100);
});
