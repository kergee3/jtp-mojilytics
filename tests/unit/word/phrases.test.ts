// Phase 11・18: フレーズ（spec 15 章。もとの N-gram）と、複数の語で 1 つの単位の集計（units.ts）。

import { beforeAll, describe, expect, it } from "vitest";
import { aggregate, DEFAULT_COUNT_OPTIONS, type CountOptions, type TokenMode } from "@/src/core/word/aggregate";
import { analyzeText } from "@/src/core/word/analyze";
import { exportRows } from "@/src/core/word/export";
import { buildPhrases, ELEMENT_COUNT_OPTIONS, type PhraseSize } from "@/src/core/word/phrases";
import { spellingMerge } from "@/src/core/word/spelling";
import { buildTerms, matchTerms, parseDictionary } from "@/src/core/word/terms";
import type { TokenTable } from "@/src/core/word/token-table";
import { aggregateUnits, tokenUnits, unitOccurrences, type UnitList } from "@/src/core/word/units";
import { loadAnalyzers } from "./analyzers";

let table: (text: string) => TokenTable;
beforeAll(async () => {
  const analyzers = await loadAnalyzers();
  table = (text) => analyzeText(text, analyzers);
});

const ALL: CountOptions = { includeFunction: true, includeNumbers: true, lang: "all" };

/** フレーズの単位（要素は、複合語をまとめた単語のタブの単位。アプリと同じ作り方） */
function phraseUnits(t: TokenTable, text: string, n: PhraseSize = 3, opts = DEFAULT_COUNT_OPTIONS, dictText = "", merge: Int32Array | null = null): UnitList {
  const dict = parseDictionary(dictText);
  const elements = buildTerms(t, dict, matchTerms(t, text, dict), ELEMENT_COUNT_OPTIONS, { autoCompounds: true, lemmaMerge: merge });
  return buildPhrases(t, text, n, opts, elements);
}

/** フレーズの行を「見出し:回数」の形で（1 回のものも含める） */
function phrases(text: string, n: PhraseSize = 3, opts = DEFAULT_COUNT_OPTIONS, dictText = ""): string[] {
  const t = table(text);
  return aggregateUnits(t, phraseUnits(t, text, n, opts, dictText), { display: "sub" }).rows.map((r) => `${r.key}:${r.count}`);
}

describe("複数の語で 1 つの単位の集計（units.ts）", () => {
  it("1 語を 1 単位にすると、見出し語などの集計（aggregate.ts）と同じ結果になる", () => {
    const t = table("dogs dog dogs. A dog and dogs. 計画を進めた。計画を進める。教育DXでは learning analytics を活用する。");
    for (const mode of ["surface", "lemma"] as TokenMode[]) {
      for (const opts of [DEFAULT_COUNT_OPTIONS, ALL, { ...ALL, lang: "ja" as const }]) {
        const a = aggregate(t, mode, opts);
        const u = aggregateUnits(t, tokenUnits(t, mode, opts), { display: "key" });
        const pick = (r: (typeof a.rows)[number]) => ({ rank: r.rank, key: r.key, keyId: r.keyId, count: r.count, pos: r.pos, lang: r.lang, firstStart: r.firstStart });
        expect(u.rows.map(pick)).toEqual(a.rows.map(pick));
        expect(u.summary).toEqual(a.summary);
        if (mode === "lemma") expect(u.rows.map((r) => r.breakdown)).toEqual(a.rows.map((r) => r.breakdown));
      }
    }
  });
});

describe("フレーズの数え方（spec 15 章）", () => {
  it("区切りなく続く n 要素を数える。記号・句点・改行をまたがない", () => {
    expect(phrases("政策の推進。政策の推進、政策の\n推進")).toEqual(["政策の推進:2"]);
  });

  it("数えない語（機能語）が先頭か末尾にある並びは数えない。間にあるものは数える", () => {
    expect(phrases("政策の推進。政策の推進。", 3)).toEqual(["政策の推進:2"]);
    expect(phrases("政策の推進。政策の推進。", 2)).toEqual([]);
    // 機能語を含めると、「の推進」「政策の」も数える
    expect(phrases("政策の推進。政策の推進。", 2, ALL)).toEqual(["政策の:2", "の推進:2"]);
  });

  it("複合語は 1 つの要素。複合語の途中で始まる・終わる並びはできない", () => {
    const text = "地球温暖化の影響。地球温暖化の影響。";
    expect(phrases(text, 3)).toEqual(["地球温暖化の影響:2"]);
    const t = table(text);
    const [row] = aggregateUnits(t, phraseUnits(t, text, 3), { display: "sub" }).rows;
    expect(row!.keyText).toBe("地球+温暖+化 の 影響");
  });

  it("名詞だけの並び（単語のタブの複合語と重なる）は数えない", () => {
    // 教育政策 は 1 回だけなので複合語にならず、教育・政策 の 2 要素になるが、名詞だけなので数えない
    expect(phrases("教育政策を進める。", 2, ALL).filter((r) => r.startsWith("教育政策:"))).toEqual([]);
    // 複合語に動詞が続く並びは数える
    expect(phrases("natural language processing helps. natural language processing helps.", 2)).toEqual(["natural language processing helps:2"]);
  });

  it("最後が日本語の動詞なら、見出しはその語を見出し語にし、範囲は後ろの助動詞まで含める", () => {
    const text = "影響を受けた。影響を受ける。";
    const t = table(text);
    const units = phraseUnits(t, text, 3);
    const { rows } = aggregateUnits(t, units, { display: "sub" });
    expect(rows.map((r) => `${r.key}:${r.count}`)).toEqual(["影響を受ける:2"]);
    expect(rows[0]!.breakdown!.map((b) => b.surface).sort()).toEqual(["影響を受けた", "影響を受ける"]);
    const iv = unitOccurrences(t, units, rows[0]!.keyId);
    expect([text.slice(iv[0], iv[1]), text.slice(iv[2], iv[3])]).toEqual(["影響を受けた", "影響を受ける"]);
  });

  it("否定・受け身・使役・希望の助動詞が続くときは別の行にし、見出しは本文の文字列（足りる と 足りない を混ぜない）", () => {
    const text = "資金が足りない。資金が足りなかった。資金が足りる。資金が足りた。";
    const t = table(text);
    const { rows } = aggregateUnits(t, phraseUnits(t, text, 3), { display: "sub" });
    expect(rows.map((r) => `${r.key}:${r.count}`)).toEqual(["資金が足りない:2", "資金が足りる:2"]);
    expect(rows.map((r) => r.keyText)).toEqual(["資金 が 足りる ない", "資金 が 足りる"]);
    expect(rows[0]!.breakdown!.map((b) => b.surface)).toEqual(["資金が足りない", "資金が足りなかった"]);
    expect(phrases("人間によって引き起こされた。人間によって引き起こされる。", 3)).toEqual(["人間によって引き起こされた:2"]);
  });

  it("見出し語の並びでまとめ、表記の内訳に本文の文字列を出す（英語は空白 1 つでつなぐ）", () => {
    const t = table("Growth of  Revenue matters. growth of revenue helps. growth of revenue works.");
    const { rows } = aggregateUnits(t, phraseUnits(t, "Growth of  Revenue matters. growth of revenue helps. growth of revenue works.", 3), { display: "sub" });
    const row = rows.find((r) => r.keyText === "growth of revenue")!;
    expect(row).toMatchObject({ key: "growth of revenue", count: 3, lang: "en" });
    expect(row.breakdown!.map((b) => `${b.surface}:${b.count}`)).toEqual(["growth of revenue:2", "Growth of Revenue:1"]);
  });

  it("言語の絞り込み: 日本語の要素を含む並びは日本語、英語だけなら英語", () => {
    const text = "教育DXの推進。教育DXの推進。growth of revenue. growth of revenue.";
    expect(phrases(text, 3, { ...DEFAULT_COUNT_OPTIONS, lang: "ja" })).toEqual(["教育DXの推進:2"]);
    expect(phrases(text, 3, { ...DEFAULT_COUNT_OPTIONS, lang: "en" })).toEqual(["growth of revenue:2"]);
  });

  it("辞書の用語も 1 つの要素", () => {
    expect(phrases("人工知能の研究。AI の研究。", 3, DEFAULT_COUNT_OPTIONS, "AI, 人工知能")).toEqual(["人工知能の研究:2"]);
  });

  it("「表記ゆれをまとめる」では、まとめた見出し語の並びで数える", () => {
    const text = "子どもの教育。子供の教育。";
    const t = table(text);
    const plain = aggregateUnits(t, phraseUnits(t, text, 3), { display: "sub" }).rows;
    expect(plain.map((r) => `${r.key}:${r.count}`)).toEqual(["子どもの教育:1", "子供の教育:1"]);
    const merged = aggregateUnits(t, phraseUnits(t, text, 3, DEFAULT_COUNT_OPTIONS, "", spellingMerge(t)), { display: "sub" }).rows;
    expect(merged.map((r) => `${r.key}:${r.count}`)).toEqual(["子どもの教育:2"]);
  });

  it("2 回以上の絞り込みで、1 回だけの並びを出さない。異なり数は表示する行の数", () => {
    const text = "政策の推進。政策の推進。学校の推進。";
    const t = table(text);
    const units = phraseUnits(t, text, 3);
    const all = aggregateUnits(t, units, { display: "sub" });
    const two = aggregateUnits(t, units, { display: "sub", minCount: 2 });
    expect(all.rows.map((r) => r.key)).toEqual(["政策の推進", "学校の推進"]);
    expect(two.rows.map((r) => r.key)).toEqual(["政策の推進"]);
    expect(two.summary).toMatchObject({ total: 3, distinct: 1 });
  });

  it("延べ語数（ヘッダー）は、単語のタブと同じ単語の数", () => {
    const text = "政策の推進を進めた。growth of revenue.";
    const t = table(text);
    expect(phraseUnits(t, text, 3).summary).toMatchObject({ ja: aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS).summary.ja, en: 2 });
  });
});

describe("出現の位置とコピー（spec 15 章）", () => {
  it("出現の位置は、最初の要素の先頭から最後の要素の末尾まで", () => {
    const text = "政策の推進を進めた。growth of revenue と政策の推進。";
    const t = table(text);
    const units = phraseUnits(t, text, 3);
    const row = aggregateUnits(t, units, { display: "sub" }).rows.find((r) => r.key === "政策の推進")!;
    const iv = unitOccurrences(t, units, row.keyId);
    expect([text.slice(iv[0], iv[1]), text.slice(iv[2], iv[3])]).toEqual(["政策の推進", "政策の推進"]);
  });

  it("コピーの列: 順位, フレーズ, 見出し語の並び, 言語, 回数, 割合, 表記の内訳", () => {
    const text = "政策の推進。政策の推進。";
    const t = table(text);
    const res = aggregateUnits(t, phraseUnits(t, text, 3), { display: "sub" });
    expect(exportRows(res.rows, "phrases", res.summary.total)).toEqual([
      ["順位", "フレーズ", "見出し語の並び", "言語", "回数", "割合", "表記の内訳"],
      ["1", "政策の推進", "政策 の 推進", "日本語", "2", "100.0%", "政策の推進:2"],
    ]);
  });
});
