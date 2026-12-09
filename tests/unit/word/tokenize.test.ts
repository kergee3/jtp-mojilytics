/// <reference types="node" />
// 単語の分割（spec 4 章）。kuromoji.js と winkNLP を実際に動かして確かめる。

import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { analyzeSteps, analyzeText, PROGRESS_STEP_CHARS } from "@/src/core/word/analyze";
import { analyze, brief, loadAnalyzers, words } from "./analyzers";

beforeAll(async () => {
  await loadAnalyzers();
});

describe("日本語（spec 4.3）", () => {
  it("表記・見出し語・品詞。助詞・助動詞は機能語", async () => {
    expect(await brief("教育政策を進めた")).toEqual(["教育/教育/名詞", "政策/政策/名詞", "を/を/機能語(function)", "進め/進める/動詞", "た/た/機能語(function)"]);
  });

  it("既定の除外語（する・いる など）と、非自立の動詞は機能語", async () => {
    expect(await brief("活用する")).toEqual(["活用/活用/名詞", "する/する/動詞(function)"]);
    expect(await brief("走っている")).toEqual(["走っ/走る/動詞", "て/て/機能語(function)", "いる/いる/機能語(function)"]);
  });

  it("数は数、記号・絵文字は数えない", async () => {
    expect(await brief("2026年に★3つ")).toEqual(["2026/2026/数(number)", "年/年/機能語(function)", "に/に/機能語(function)", "3/3/数(number)", "つ/つ/機能語(function)"]);
  });

  it("IVS 付きの字: 表記は IVS 付きのまま、見出し語はセレクタなし。位置に IVS を含める", async () => {
    const text = "葛\u{E0100}飾区と葛飾区";
    const ws = await analyze(text);
    const [ivs, plain] = ws.filter((w) => w.lemma === "葛飾");
    expect(ivs).toMatchObject({ surface: "葛\u{E0100}飾", start: 0, end: 4, pos: "固有名詞" });
    expect(plain).toMatchObject({ surface: "葛飾", start: 6, end: 8 });
  });

  it("異体字の対応表にないサロゲートペアの漢字は名詞の未知語（spec 4.3）", async () => {
    expect(await brief("𩸽を食べた")).toEqual(["𩸽/𩸽/名詞", "を/を/機能語(function)", "食べ/食べる/動詞", "た/た/機能語(function)"]);
  });

  it("対応表にある異体字は代表の字にしてから解析する。𠮷野家 は 1 語（spec 4.3.1）", async () => {
    expect(await brief("𠮷野家で食べた")).toEqual(["𠮷野家/吉野家/固有名詞", "で/で/機能語(function)", "食べ/食べる/動詞", "た/た/機能語(function)"]);
  });

  it("BMP の外の字が続いても、後ろの文字を落とさない", async () => {
    expect((await analyze("絵文字😀🇯🇵の国旗")).map((w) => w.surface)).toEqual(["絵文字", "の", "国旗"]);
    expect((await analyze("𠮷𠮷の国旗と😀👍🏽の顔")).map((w) => w.surface)).toEqual(["𠮷", "𠮷", "の", "国旗", "と", "の", "顔"]);
  });
});

describe("英語（spec 4.4）", () => {
  it("単数・複数、活用、大文字・小文字", async () => {
    expect(await brief("dog dogs Dog")).toEqual(["dog/dog/名詞", "dogs/dog/名詞", "Dog/dog/名詞"]);
    expect(await brief("children ran")).toEqual(["children/child/名詞", "ran/run/動詞"]);
  });

  it("品詞で見出し語を選ぶ（saw）", async () => {
    expect(await brief("I saw a saw.")).toEqual(["I/i/機能語(function)", "saw/see/動詞", "a/a/機能語(function)", "saw/saw/名詞"]);
  });

  it("US（固有名詞）と us（代名詞）を区別する。すべて大文字の語は表記のまま", async () => {
    expect(await brief("The US and us.")).toEqual(["The/the/機能語(function)", "US/US/固有名詞", "and/and/機能語(function)", "us/us/機能語(function)"]);
    expect(await brief("AI tools")).toEqual(["AI/AI/名詞", "tools/tool/名詞"]);
  });

  it("短縮形（Phase 0 で確かめた分割）", async () => {
    expect(await brief("I don't know. I'm here. It’s fine.")).toEqual([
      "I/i/機能語(function)",
      "do/do/動詞(function)",
      "n't/not/機能語(function)",
      "know/know/動詞",
      "I'm/I'm/固有名詞(function)",
      "here/here/副詞",
      "It/it/機能語(function)",
      "’s/be/動詞(function)",
      "fine/fine/形容詞",
    ]);
  });

  it("ハイフン・数字を含む語、全角の英字", async () => {
    expect(await brief("e-learning COVID-19 ＡＩとAI")).toEqual(["e-learning/e-learning/動詞", "COVID-19/COVID-19/固有名詞", "ＡＩ/AI/名詞", "と/と/機能語(function)", "AI/AI/名詞"]);
  });

  it("数は数", async () => {
    expect(await brief("The economy grew 3.5% in 2026.")).toEqual(["The/the/機能語(function)", "economy/economy/名詞", "grew/grow/動詞", "3.5/3.5/数(number)", "in/in/機能語(function)", "2026/2026/数(number)"]);
  });

  it("URL とメールアドレスは数えない", async () => {
    expect((await analyze("Visit https://example.com/a or mail foo@example.com today")).map((w) => w.surface)).toEqual(["Visit", "or", "mail", "today"]);
  });
});

describe("文頭の固有名詞の見直し（spec 4.4.1）", () => {
  it("解析し直して見出し語が変われば、その結果を使う", async () => {
    expect(await brief("Schools use learning analytics.")).toContain("Schools/school/名詞");
    expect(await brief("Children play outside.")).toContain("Children/child/名詞");
  });

  it("見出し語が変わらなければ固有名詞のまま", async () => {
    expect(await brief("Tokyo is big.")).toContain("Tokyo/Tokyo/固有名詞");
    expect(await brief("Education policy matters.")).toContain("Education/Education/固有名詞");
  });

  it("同じページに小文字の表記があれば、それに合わせる", async () => {
    expect(await brief("Education policy matters. We study education.")).toContain("Education/education/名詞");
  });

  it("文の途中の先頭大文字の固有名詞も、同じページの小文字の表記に合わせる（見出し・文献名）", async () => {
    const ws = await brief("We study Natural Language Processing. Processing natural language is hard.");
    expect(ws).toContain("Language/language/名詞");
    expect(ws).toContain("Natural/natural/形容詞");
    // 文の途中の語は解析し直さないので、小文字の表記がなければ固有名詞のまま
    expect(await brief("We visited New York.")).toEqual(["We/we/機能語(function)", "visited/visit/動詞", "New/New/固有名詞", "York/York/固有名詞"]);
  });

  it("e.g.・i.e.・etc. は除外語（機能語）", async () => {
    expect((await analyze("Fruits, e.g. apples, i.e. red ones, etc.")).filter((w) => w.kind === "content").map((w) => w.surface)).toEqual(["Fruits", "apples", "red", "ones"]);
  });

  it("日本語の後の英語の区間の最初の単語も対象にする", async () => {
    expect(await brief("教育DXでは learning analytics を活用する。Schools use learning analytics.")).toContain("Schools/school/名詞");
  });
});

describe("日英混在（spec 4.2 の例）", () => {
  it("区間ごとに解析器を使い分け、位置の順に並べる", async () => {
    const ws = await analyze("教育DXでは learning analytics を活用する。Schools use learning analytics.");
    expect(ws.filter((w) => w.kind === "content").map((w) => `${w.surface}/${w.lemma}/${w.lang}`)).toEqual([
      "教育/教育/ja",
      "DX/DX/en",
      "learning/learn/en",
      "analytics/analytics/en",
      "活用/活用/ja",
      "Schools/school/en",
      "use/use/en",
      "learning/learn/en",
      "analytics/analytics/en",
    ]);
  });
});

describe("位置と進捗", () => {
  const corpus = readFileSync("docs/spec.md", "utf8") + readFileSync("docs/development.md", "utf8");

  it("すべての単語で、位置の文字列が表記と一致する", async () => {
    const table = analyzeText(corpus, await loadAnalyzers());
    const ws = words(table);
    expect(ws.length).toBeGreaterThan(5000);
    const mismatched = ws.filter((w) => corpus.slice(w.start, w.end) !== w.surface);
    expect(mismatched).toEqual([]);
    // 位置の昇順で、重なりがない
    for (let i = 1; i < ws.length; i++) expect(ws[i]!.start).toBeGreaterThanOrEqual(ws[i - 1]!.end);
  });

  it("PROGRESS_STEP_CHARS 文字ごとに進捗を返し、最後に単語の表を返す", async () => {
    const steps = analyzeSteps(corpus, await loadAnalyzers(), 7);
    const progress: number[] = [];
    let r = steps.next();
    while (!r.done) {
      progress.push(r.value.done);
      r = steps.next();
    }
    expect(progress.length).toBeGreaterThanOrEqual(Math.floor(corpus.length / PROGRESS_STEP_CHARS) - 1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(r.value.extractionId).toBe(7);
  });
});
