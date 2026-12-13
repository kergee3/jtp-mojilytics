// ファイルビューアーの貼り付け（docs/viewer-spec.md 4.6）の、Markdown らしさの判定。
// HTML の無害化と表示は DOM が要るので、E2E（tests/e2e/viewer/paste.spec.ts）で確かめる

import { describe, expect, it } from "vitest";
import { looksLikeMarkdown, pastedName } from "@/viewer/loaders/paste";

describe("looksLikeMarkdown", () => {
  it("見出し・コードブロック・表の区切り・リンクのどれかがあれば Markdown", () => {
    expect(looksLikeMarkdown("# 使い方\n\n本文です。")).toBe(true);
    expect(looksLikeMarkdown("前置き\n\n### 3 つ目の見出し")).toBe(true);
    expect(looksLikeMarkdown("例:\n```js\nconst a = 1;\n```")).toBe(true);
    expect(looksLikeMarkdown("| 名前 | 数 |\n|---|---:|\n| 葛 | 3 |")).toBe(true);
    expect(looksLikeMarkdown("名前 | 数\n:--- | ---\n葛 | 3")).toBe(true);
    expect(looksLikeMarkdown("詳しくは[利用の手引き](https://example.com/guide)を見てください。")).toBe(true);
  });

  it("リスト・引用・強調は、2 種類以上あるときだけ Markdown", () => {
    expect(looksLikeMarkdown("- りんご\n- みかん")).toBe(false);
    expect(looksLikeMarkdown("> 引用した文")).toBe(false);
    expect(looksLikeMarkdown("これは **大事** です。")).toBe(false);
    expect(looksLikeMarkdown("- りんご\n- **みかん**")).toBe(true);
    expect(looksLikeMarkdown("> 引用\n\n1. 一つ目")).toBe(true);
  });

  it("普通の文章は Markdown としない", () => {
    expect(looksLikeMarkdown("日本語の文章です。\n二行目です。")).toBe(false);
    expect(looksLikeMarkdown("#1 の番号の付いた行\n#タグ")).toBe(false); // # の後に空白がない
    expect(looksLikeMarkdown("・箇条書き\n・中黒の行")).toBe(false);
    expect(looksLikeMarkdown("```だけの行")).toBe(false); // コードブロックは閉じていない
    expect(looksLikeMarkdown("[注] 角かっこ（リンクではない）")).toBe(false);
    expect(looksLikeMarkdown("5 * 3 = 15、2 * 4 = 8")).toBe(false);
  });

  it("改行が CRLF でも見る", () => {
    expect(looksLikeMarkdown("本文\r\n## 見出し\r\n")).toBe(true);
  });
});

describe("pastedName", () => {
  it("貼り付けた時刻を付ける", () => {
    expect(pastedName(new Date(2026, 11, 13, 9, 5))).toBe("貼り付けた内容（09:05）");
  });
});
