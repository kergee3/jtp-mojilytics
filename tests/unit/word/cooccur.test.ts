// Phase 12: 共起語（spec 16 章）。

import { beforeAll, describe, expect, it } from "vitest";
import { aggregate, DEFAULT_COUNT_OPTIONS, type CountOptions, type TokenMode } from "@/src/core/word/aggregate";
import { analyzeText } from "@/src/core/word/analyze";
import { cooccurOccurrences, cooccurrences, diceText, sentenceIds, tokenItems, type CooccurOrder } from "@/src/core/word/cooccur";
import { csvCooccurLabel, csvFileName, exportCooccur } from "@/src/core/word/export";
import type { TokenTable } from "@/src/core/word/token-table";
import { loadAnalyzers } from "./analyzers";

let table: (text: string) => TokenTable;
beforeAll(async () => {
  const analyzers = await loadAnalyzers();
  table = (text) => analyzeText(text, analyzers);
});

/** 対象の語の共起語を「語:共起回数:関連度」の形で */
function cooccur(text: string, target: string, mode: TokenMode = "lemma", order: CooccurOrder = "count", opts: CountOptions = DEFAULT_COUNT_OPTIONS) {
  const t = table(text);
  const { rows } = aggregate(t, mode, opts);
  const keyId = (mode === "surface" ? t.surfaces : t.lemmas).indexOf(target);
  expect(keyId).toBeGreaterThanOrEqual(0);
  const result = cooccurrences(tokenItems(t, sentenceIds(t), mode, opts, null), keyId, rows, order);
  return { targetSentences: result.targetSentences, rows: result.rows.map((c) => `${c.row.key}:${c.co}:${diceText(c.dice)}`), result };
}

describe("文の分け方", () => {
  it("文末（。！？.!?）とブロックの境界（改行）で文を分ける。読点・記号では分けない", () => {
    const t = table("政策、推進。予算\n計画「案」です! Next step");
    const ids = sentenceIds(t);
    /** 表記 s の最初の単語の文の番号 */
    const sentenceOf = (s: string) => ids[[...t.surface].findIndex((id) => t.surfaces[id] === s)];
    expect(sentenceOf("政策")).toBe(sentenceOf("推進"));
    expect(sentenceOf("予算")).toBe(sentenceOf("推進")! + 1);
    expect(sentenceOf("計画")).toBe(sentenceOf("予算")! + 1);
    expect(sentenceOf("案")).toBe(sentenceOf("計画"));
    expect(sentenceOf("Next")).toBe(sentenceOf("計画")! + 1);
  });
});

describe("共起回数と関連度（spec 16.1）", () => {
  it("同じ文に何回出ても 1 と数える（対象の語も相手の語も）", () => {
    const { targetSentences, rows } = cooccur("政策と政策で推進と推進。政策を見直す。", "政策");
    expect(targetSentences).toBe(2);
    expect(rows).toEqual(["推進:1:0.67", "見直す:1:0.67"]);
  });

  it("ブロックの境界（改行）で文が分かれるので、改行をまたいだ語は共起しない", () => {
    expect(cooccur("政策\n推進。", "政策").rows).toEqual([]);
    expect(cooccur("政策、推進。", "政策").rows).toEqual(["推進:1:1.00"]);
  });

  it("関連度はダイス係数（政策を含む文 10、推進を含む文 6、両方 5 なら 2 × 5 ÷ 16 = 0.63）", () => {
    const text = "政策を推進する。".repeat(5) + "政策を見直す。".repeat(5) + "推進する。";
    const { targetSentences, rows, result } = cooccur(text, "政策");
    expect(targetSentences).toBe(10);
    const suishin = result.rows.find((c) => c.row.key === "推進")!;
    expect(suishin).toMatchObject({ co: 5, sentences: 6 });
    expect(suishin.dice).toBeCloseTo(0.625);
    expect(diceText(suishin.dice)).toBe("0.63");
    // 回数が同じなら関連度の高い順（見直す: 2 × 5 ÷ 15 = 0.67）
    expect(rows).toEqual(["見直す:5:0.67", "推進:5:0.63"]);
  });

  it("関連度順では、共起回数が 1 の語を表示しない", () => {
    const text = "政策を推進する。政策を推進する。政策と予算。";
    expect(cooccur(text, "政策", "lemma", "count").rows).toEqual(["推進:2:0.80", "予算:1:0.50"]);
    expect(cooccur(text, "政策", "lemma", "dice").rows).toEqual(["推進:2:0.80"]);
  });

  it("関連度順は関連度の高い順（共起回数が多くても、ほかの文にもよく出る語は下）", () => {
    const text = "政策と計画。政策と計画。政策と計画。政策と予算。政策と予算。計画。計画。計画。計画。";
    expect(cooccur(text, "政策", "lemma", "count").rows).toEqual(["計画:3:0.50", "予算:2:0.57"]);
    expect(cooccur(text, "政策", "lemma", "dice").rows).toEqual(["予算:2:0.57", "計画:3:0.50"]);
  });

  it("表記別では表記、見出し語別では見出し語を単位にする", () => {
    const text = "政策を進める。政策を進めた。";
    expect(cooccur(text, "政策", "lemma").rows).toEqual(["進める:2:1.00"]);
    expect(cooccur(text, "政策", "surface").rows).toEqual(["進める:1:0.67", "進め:1:0.67"]);
  });

  it("数える語は一覧と同じ（機能語の設定と言語の絞り込み）", () => {
    const text = "政策を進める。Policy matters.政策 policy です。";
    expect(cooccur(text, "政策").rows).toEqual(["進める:1:0.67", "policy:1:0.50"]);
    expect(cooccur(text, "政策", "lemma", "count", { ...DEFAULT_COUNT_OPTIONS, lang: "ja" }).rows).toEqual(["進める:1:0.67"]);
    expect(cooccur(text, "政策", "lemma", "count", { ...DEFAULT_COUNT_OPTIONS, includeFunction: true }).rows).toContain("を:1:0.67");
  });
});

describe("共起語のハイライト（spec 16.3）", () => {
  it("両方の語を含む文の中の、両方の語の出現（位置の昇順）と、その文の数", () => {
    const text = "政策と政策で推進。政策だけ。推進だけ。推進と政策。";
    const t = table(text);
    const policy = t.lemmas.indexOf("政策");
    const promote = t.lemmas.indexOf("推進");
    const { intervals, sentences } = cooccurOccurrences(tokenItems(t, sentenceIds(t), "lemma", DEFAULT_COUNT_OPTIONS, null), policy, promote);
    expect(sentences).toBe(2);
    const words: string[] = [];
    for (let i = 0; i < intervals.length; i += 2) words.push(`${text.slice(intervals[i], intervals[i + 1])}@${intervals[i]}`);
    expect(words).toEqual(["政策@0", "政策@3", "推進@6", "推進@19", "政策@22"]);
  });
});

describe("共起語のコピー・CSV（spec 12 章）", () => {
  it("列: 順位, 語, 品詞, 言語, 共起回数, 関連度, 対象の語", () => {
    const { result } = cooccur("政策を推進する。政策を推進する。政策と予算。", "政策");
    expect(exportCooccur(result.rows, "政策")).toEqual([
      ["順位", "語", "品詞", "言語", "共起回数", "関連度", "対象の語"],
      ["1", "推進", "名詞", "日本語", "2", "0.80", "政策"],
      ["2", "予算", "名詞", "日本語", "1", "0.50", "政策"],
    ]);
  });

  it("ファイル名: mojilytics-<ホスト名>-共起語-<対象の語>-<日時>.csv。ファイル名に使えない文字は _ にする", () => {
    const date = new Date(2026, 11, 4, 9, 5);
    expect(csvFileName("https://example.com/a", csvCooccurLabel("政策"), date)).toBe("mojilytics-example.com-共起語-政策-20261204-0905.csv");
    expect(csvCooccurLabel('A/B\\C:D*E?F"G<H>I|J')).toBe("共起語-A_B_C_D_E_F_G_H_I_J");
    expect([...csvCooccurLabel("語".repeat(60))].length).toBe("共起語-".length + 40);
  });
});
