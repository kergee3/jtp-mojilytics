import { describe, expect, it } from "vitest";
import { blocks, splitBlock } from "@/src/core/word/lang-split";

/** 区間を「言語:文字列」の一覧にする */
function spans(text: string): string[] {
  return blocks(text).flatMap(([s, e]) => splitBlock(text, s, e).map((x) => `${x.lang}:${text.slice(x.start, x.end)}`));
}

describe("blocks", () => {
  it("改行で区切り、空のブロックは除く", () => {
    expect(blocks("ab\ncd\n\nef\r\ng")).toEqual([
      [0, 2],
      [3, 5],
      [7, 9],
      [11, 12],
    ]);
  });
});

describe("splitBlock（spec 9.2）", () => {
  it.each([
    [
      "教育DXでは learning analytics を活用する。Schools use learning analytics.",
      ["ja:教育", "en:DX", "ja:では ", "en:learning analytics", "ja: を活用する。", "en:Schools use learning analytics."],
    ],
    ["教育政策を進めた", ["ja:教育政策を進めた"]],
    ["The U.S. economy grew 3.5% in 2026.", ["en:The U.S. economy grew 3.5% in 2026."]],
    // 英単語の後の数字は、日本語の文字に接していれば日本語の区間に入れる
    ["Apple 3個とバナナ", ["en:Apple", "ja: 3個とバナナ"]],
    ["in 2026 年", ["en:in 2026", "ja: 年"]],
    // 英単語の前の数字は日本語の区間
    ["3 dogs", ["ja:3 ", "en:dogs"]],
    // 全角の英字は英語、日本語の句読点はつながない
    ["ＡＩとAI", ["en:ＡＩ", "ja:と", "en:AI"]],
    ["Hello、World。", ["en:Hello", "ja:、", "en:World", "ja:。"]],
    // 短縮形・ハイフン・括弧・NBSP・曲がった引用符
    ["I don’t know (e-learning) “tools”.", ["en:I don’t know (e-learning) “tools”."]],
    ["COVID-19の流行", ["en:COVID-19", "ja:の流行"]],
    // 数字だけの並びは日本語
    ["2026年12月3日", ["ja:2026年12月3日"]],
    ["１２３と123", ["ja:１２３と123"]],
  ])("%s", (text, expected) => {
    expect(spans(text)).toEqual(expected);
  });

  it("URL とメールアドレスはどちらの区間にも入れない（spec 9.2）", () => {
    expect(spans("詳細は https://example.com/a?b=c を参照。foo@example.com まで")).toEqual(["ja:詳細は ", "ja: を参照。", "ja: まで"]);
    expect(spans("See https://example.com/docs). Thanks")).toEqual(["en:See", "ja:). ", "en:Thanks"]);
  });

  it("位置は元のテキストの位置（ブロックの開始位置を足したもの）", () => {
    const text = "一行目\nabc です";
    const [s, e] = blocks(text)[1]!;
    expect(splitBlock(text, s, e)).toEqual([
      { lang: "en", start: 4, end: 7 },
      { lang: "ja", start: 7, end: 10 },
    ]);
  });
});
