// ファイルビューアーの Markdown の、日本語の文字どうしの間の改行の扱い（docs/viewer-spec.md 4.2）。
// 整形（marked・DOMPurify）は DOM が要るので、E2E（tests/e2e/viewer/）で確かめる

import { describe, expect, it } from "vitest";
import { isMarkdownName, joinJapaneseBreaks } from "@/viewer/loaders/markdown";

describe("joinJapaneseBreaks", () => {
  it("日本語の文字どうしの間の改行を取り除く。行末・行頭の空白も一緒に除く", () => {
    expect(joinJapaneseBreaks(["日本語の文章をシス\nテムで数える。"])).toEqual(["日本語の文章をシステムで数える。"]);
    expect(joinJapaneseBreaks(["改行の前  \n  後ろ"])).toEqual(["改行の前後ろ"]);
    expect(joinJapaneseBreaks(["句点の後。\n次の文"])).toEqual(["句点の後。次の文"]);
  });

  it("どちらかが日本語でなければ改行を残す（英語の語の間は空白として表示される）", () => {
    expect(joinJapaneseBreaks(["English\ntext"])).toEqual(["English\ntext"]);
    expect(joinJapaneseBreaks(["日本語\nEnglish"])).toEqual(["日本語\nEnglish"]);
    expect(joinJapaneseBreaks(["ABC\n日本語"])).toEqual(["ABC\n日本語"]);
  });

  it("前後の文字が別のかけら（強調・リンクの中）にあっても見る", () => {
    // 「**強調**\n次の行」→ <strong>強調</strong> の後の "\n次の行"
    expect(joinJapaneseBreaks(["前の", "強調", "\n次の行"])).toEqual(["前の", "強調", "次の行"]);
    // 改行だけのかけら
    expect(joinJapaneseBreaks(["あ", "\n", "い"])).toEqual(["あ", "", "い"]);
    expect(joinJapaneseBreaks(["word", "\n", "い"])).toEqual(["word", "\n", "い"]);
  });

  it("先頭・末尾の改行は残す", () => {
    expect(joinJapaneseBreaks(["\n日本語\n"])).toEqual(["\n日本語\n"]);
  });
});

it("isMarkdownName", () => {
  expect(isMarkdownName("README.md")).toBe(true);
  expect(isMarkdownName("notes.MARKDOWN")).toBe(true);
  expect(isMarkdownName("memo.txt")).toBe(false);
  expect(isMarkdownName("md")).toBe(false);
});
