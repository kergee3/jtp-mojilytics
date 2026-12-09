// 表記別・見出し語別の集計、絞り込み、出現の位置（spec 10 章・11 章）。

import { beforeAll, describe, expect, it } from "vitest";
import { aggregate, DEFAULT_COUNT_OPTIONS, filterRows, hasBreakdown, occurrences, type CountOptions } from "@/src/core/word/aggregate";
import { analyzeText } from "@/src/core/word/analyze";
import type { TokenTable } from "@/src/core/word/token-table";
import { loadAnalyzers } from "./analyzers";

let table: (text: string) => TokenTable;
beforeAll(async () => {
  const analyzers = await loadAnalyzers();
  table = (text) => analyzeText(text, analyzers);
});

const ALL: CountOptions = { includeFunction: true, includeNumbers: true, lang: "all" };

describe("表記別・見出し語別（spec 10.1）", () => {
  // spec の例: dog が 2 回、dogs が 3 回
  const text = "dogs dog dogs. A dog and dogs.";

  it("表記別は表記ごと、見出し語別は見出し語ごとに数える", () => {
    const t = table(text);
    const surface = aggregate(t, "surface", DEFAULT_COUNT_OPTIONS);
    expect(surface.rows.map((r) => `${r.rank}:${r.key}:${r.count}:${r.lemma}`)).toEqual(["1:dogs:3:dog", "2:dog:2:dog"]);
    const lemma = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS);
    expect(lemma.rows).toHaveLength(1);
    expect(lemma.rows[0]).toMatchObject({ key: "dog", count: 5, pos: "名詞", lang: "en" });
    expect(lemma.rows[0]!.breakdown!.map((b) => `${b.surface}:${b.count}`)).toEqual(["dogs:3", "dog:2"]);
  });

  it("活用形は見出し語にまとめる（進めた・進める・進めます）", () => {
    const t = table("計画を進めた。計画を進める。計画を進めます。");
    expect(aggregate(t, "surface", DEFAULT_COUNT_OPTIONS).rows.map((r) => `${r.key}:${r.count}`)).toEqual(["計画:3", "進め:2", "進める:1"]);
    expect(aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS).rows.map((r) => `${r.key}:${r.count}`)).toEqual(["計画:3", "進める:3"]);
  });

  it("内訳が見出し語と同じ表記 1 つだけの行は開けない（spec 10.1）", () => {
    const t = table("IVS IVS dogs dog 計画を進めた。計画を進めた。");
    const rows = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS).rows;
    const can = (key: string) => hasBreakdown(rows.find((r) => r.key === key)!);
    expect(can("IVS")).toBe(false); // 内訳は IVS だけ
    expect(can("計画")).toBe(false);
    expect(can("dog")).toBe(true); // dogs・dog の 2 つ
    expect(can("進める")).toBe(true); // 内訳は 進め だけだが、見出し語と違う
    // 表記別の行には内訳がない
    expect(aggregate(t, "surface", DEFAULT_COUNT_OPTIONS).rows.some(hasBreakdown)).toBe(false);
  });

  it("同じ回数なら、ページで先に出た語を上にする", () => {
    const t = table("政策 education 政策 education");
    expect(aggregate(t, "surface", DEFAULT_COUNT_OPTIONS).rows.map((r) => r.key)).toEqual(["政策", "education"]);
  });
});

describe("機能語・数字・言語の絞り込みと延べ語数（spec 9.5・10.3）", () => {
  const text = "2026年の教育政策。The policy of 2026.";

  it("既定では内容語だけを数える", () => {
    const { rows, summary } = aggregate(table(text), "surface", DEFAULT_COUNT_OPTIONS);
    expect(rows.map((r) => r.key)).toEqual(["教育", "政策", "policy"]);
    expect(summary).toEqual({ total: 3, ja: 2, en: 1, distinct: 3 });
  });

  it("機能語・数字を含める", () => {
    const { rows } = aggregate(table(text), "surface", ALL);
    expect(rows.map((r) => `${r.key}:${r.count}`)).toEqual(["2026:2", "年:1", "の:1", "教育:1", "政策:1", "The:1", "policy:1", "of:1"]);
  });

  it("言語の絞り込みは延べ語数（total）に反映し、言語ごとの内訳（ja・en）には反映しない", () => {
    const { rows, summary } = aggregate(table(text), "surface", { ...DEFAULT_COUNT_OPTIONS, lang: "en" });
    expect(rows.map((r) => r.key)).toEqual(["policy"]);
    expect(summary).toEqual({ total: 1, ja: 2, en: 1, distinct: 1 });
  });
});

describe("文字列の絞り込み（spec 10.2）", () => {
  it("部分一致で、英字の大文字・小文字を区別しない。順位は変えない", () => {
    const { rows } = aggregate(table("School schools 学校 school"), "surface", DEFAULT_COUNT_OPTIONS);
    // どれも 1 回なので、ページで先に出た順（School・schools・学校・school）
    expect(filterRows(rows, "SCHOOL").map((r) => `${r.rank}:${r.key}`)).toEqual(["1:School", "2:schools", "4:school"]);
    expect(filterRows(rows, "学").map((r) => r.key)).toEqual(["学校"]);
    expect(filterRows(rows, "  ")).toBe(rows);
  });

  it("見出し語別では表記の内訳も対象にする", () => {
    const { rows } = aggregate(table("children ran"), "lemma", DEFAULT_COUNT_OPTIONS);
    expect(filterRows(rows, "ran").map((r) => r.key)).toEqual(["run"]);
  });
});

describe("出現の位置（spec 11.1）", () => {
  const text = "dogs dog dogs. A dog and dogs.";

  it("行に数えた出現の位置を、位置の昇順で返す。件数は一覧の回数と一致する", () => {
    const t = table(text);
    const row = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS).rows[0]!;
    const occ = occurrences(t, "lemma", row.keyId, DEFAULT_COUNT_OPTIONS);
    expect(occ.length / 2).toBe(row.count);
    const found: string[] = [];
    for (let i = 0; i < occ.length; i += 2) found.push(text.slice(occ[i], occ[i + 1]));
    expect(found).toEqual(["dogs", "dog", "dogs", "dog", "dogs"]);
  });

  it("見出し語別の表記の内訳: その表記の出現だけ", () => {
    const t = table(text);
    const row = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS).rows[0]!;
    const dog = row.breakdown!.find((b) => b.surface === "dog")!;
    expect(occurrences(t, "lemma", row.keyId, DEFAULT_COUNT_OPTIONS, dog.surfaceId)).toEqual([5, 8, 17, 20]);
  });

  it("数えていない出現（機能語）はハイライトしない", () => {
    const t = table("the dog and the cat");
    const theId = t.surfaces.indexOf("the");
    expect(occurrences(t, "surface", theId, DEFAULT_COUNT_OPTIONS)).toEqual([]);
    expect(occurrences(t, "surface", theId, ALL)).toEqual([0, 3, 12, 15]);
  });
});
