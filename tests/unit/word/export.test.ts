// 一覧のコピー（TSV）と CSV 保存（spec 12 章）。

import { describe, expect, it } from "vitest";
import type { Row } from "@/src/core/word/aggregate";
import { csvFileName, csvTabLabel, exportRows, toCsv, toTsv } from "@/src/core/word/export";

const wordRows: Row[] = [
  {
    rank: 1,
    key: "dog",
    keyId: 0,
    count: 5,
    pos: "名詞",
    lang: "en",
    firstStart: 0,
    breakdown: [
      { surfaceId: 0, surface: "dogs", count: 3 },
      { surfaceId: 1, surface: "dog", count: 2 },
    ],
  },
  {
    rank: 2,
    key: "気候",
    keyId: 1,
    count: 2,
    pos: "名詞",
    lang: "ja",
    firstStart: 5,
    insideCount: 3,
    inside: [
      { keyId: 3, key: "気候変動", keyText: "複合語	気候 変動", count: 2, rank: 3 },
      { keyId: 4, key: "気候変化", keyText: "複合語	気候 変化", count: 1, rank: 5 },
    ],
  },
  { rank: 3, key: "気候変動", keyId: 3, keyText: "複合語	気候 変動", count: 2, pos: "複合語", lang: "ja", firstStart: 9 },
  { rank: 4, key: "AI", keyId: 5, keyText: "辞書	AI", count: 1, pos: "用語", lang: "en", firstStart: 20, merged: ["子ども", "子供"] },
];

const phraseRows: Row[] = [
  {
    rank: 1,
    key: "影響を受ける",
    keyId: 0,
    keyText: "影響 を 受ける",
    count: 2,
    pos: "その他",
    lang: "ja",
    firstStart: 0,
    breakdown: [
      { surfaceId: 0, surface: "影響を受ける", count: 1 },
      { surfaceId: 1, surface: "影響を受けた", count: 1 },
    ],
  },
];

describe("exportRows", () => {
  it("単語: 順位, 単語, 種類, 品詞, 言語, 回数, 割合, 表記の内訳, 複合語・用語の中の回数・内訳", () => {
    expect(exportRows(wordRows, "words", 10)).toEqual([
      ["順位", "単語", "種類", "品詞", "言語", "回数", "割合", "表記の内訳", "複合語・用語の中の回数", "複合語・用語の中の内訳"],
      ["1", "dog", "単語", "名詞", "英語", "5", "50.0%", "dogs:3 dog:2", "0", ""],
      ["2", "気候", "単語", "名詞", "日本語", "2", "20.0%", "", "3", "気候変動:2 気候変化:1"],
      ["3", "気候変動", "複合語", "複合語", "日本語", "2", "20.0%", "", "0", ""],
      ["4", "AI", "辞書", "用語", "英語", "1", "10.0%", "", "0", ""],
    ]);
  });

  it("表記ゆれをまとめるときは「まとめた見出し語」の列を加える", () => {
    const table = exportRows(wordRows, "words", 10, true);
    expect(table[0]!.at(-1)).toBe("まとめた見出し語");
    expect(table[4]!.at(-1)).toBe("子ども 子供");
    expect(table[1]!.at(-1)).toBe("");
  });

  it("フレーズ: 順位, フレーズ, 見出し語の並び, 言語, 回数, 割合, 表記の内訳", () => {
    expect(exportRows(phraseRows, "phrases", 4)).toEqual([
      ["順位", "フレーズ", "見出し語の並び", "言語", "回数", "割合", "表記の内訳"],
      ["1", "影響を受ける", "影響 を 受ける", "日本語", "2", "50.0%", "影響を受ける:1 影響を受けた:1"],
    ]);
  });
});

describe("toTsv", () => {
  it("タブ区切り・改行は LF。値の中のタブ・改行は空白にする", () => {
    expect(toTsv([["a", "b"], ["c\td", "e\nf"]])).toBe("a\tb\nc d\te f");
  });

  it("先頭が = + - @ の値は ' を付けて、式として扱われないようにする", () => {
    expect(toTsv([["=1+1", "+x", "-ness", "@home", "a=b"]])).toBe("'=1+1\t'+x\t'-ness\t'@home\ta=b");
  });
});

describe("toCsv", () => {
  it("BOM 付き、CRLF。カンマ・引用符・改行を含む値は引用符で囲む（RFC 4180）", () => {
    expect(toCsv([["順位", "表記"], ["1", 'a,"b"'], ["2", "x\ny"]])).toBe('\uFEFF順位,表記\r\n1,"a,""b"""\r\n2,"x\ny"\r\n');
  });

  it("先頭が = + - @ の値は ' を付ける", () => {
    expect(toCsv([["=HYPERLINK(\"x\")", "-1"]])).toBe('\uFEFF"\'=HYPERLINK(""x"")",\'-1\r\n');
  });
});

describe("csvFileName", () => {
  const date = new Date(2026, 11, 3, 9, 5);
  it.each([
    ["https://ja.wikipedia.org/wiki/x", "words", "mojilytics-ja.wikipedia.org-単語-20261203-0905.csv"],
    ["http://127.0.0.1:8080/a.html", "words", "mojilytics-127.0.0.1-単語-20261203-0905.csv"],
    ["file:///C:/docs/a.html", "words", "mojilytics-file-単語-20261203-0905.csv"],
    ["not a url", "words", "mojilytics-page-単語-20261203-0905.csv"],
    ["https://example.com/", "phrases", "mojilytics-example.com-フレーズ3語-20261203-0905.csv"],
  ] as const)("%s", (url, mode, expected) => {
    expect(csvFileName(url, csvTabLabel(mode), date)).toBe(expected);
  });
  it("フレーズは語数をファイル名に入れる", () => {
    expect(csvFileName("https://example.com/", csvTabLabel("phrases", 2), date)).toBe("mojilytics-example.com-フレーズ2語-20261203-0905.csv");
  });
  it("ワードクラウドの画像は拡張子 png（spec 17 章）", () => {
    expect(csvFileName("https://example.com/", csvTabLabel("words"), date, "png")).toBe("mojilytics-example.com-単語-20261203-0905.png");
  });
});
