// ツールバーのファイル名（docs/viewer-spec.md 3.1）。入りきらないときに残す終わりの部分（拡張子と、その前の 6 文字）

import { describe, expect, it } from "vitest";
import { splitFileName } from "@/viewer/file-name";

describe("splitFileName", () => {
  it("拡張子と、その前の 6 文字を終わりの部分にする。2 つをつなぐと元の名前になる", () => {
    const name = "eb67b481-小学校学習指導要領総則解説.pdf";
    expect(splitFileName(name)).toEqual(["eb67b481-小学校学習指導", "要領総則解説.pdf"]);
    expect(splitFileName(name).join("")).toBe(name);
    expect(splitFileName("very-long-report-name-2026.docx")).toEqual(["very-long-report-nam", "e-2026.docx"]);
  });

  it("短い名前は分けない", () => {
    expect(splitFileName("a.txt")).toEqual(["a.txt", ""]);
    expect(splitFileName("報告書.docx")).toEqual(["報告書.docx", ""]);
    // 終わりの部分（10 字）より 4 字までしか長くない名前は分けない
    expect(splitFileName("long-head.pdf")).toEqual(["long-head.pdf", ""]);
    expect(splitFileName("long-header.pdf")).toEqual(["long-", "header.pdf"]);
  });

  it("拡張子とみなさないもの（空白を含む・長すぎる・「.」で始まる）は、終わりの 6 文字だけを残す。絵文字などは 1 字に数える", () => {
    expect(splitFileName("貼り付けた内容（12:34）")).toEqual(["貼り付けた内容（", "12:34）"]);
    expect(splitFileName("報告書 v1.2 final draft")).toEqual(["報告書 v1.2 final", " draft"]);
    expect(splitFileName(".config-file-name")).toEqual([".config-fil", "e-name"]);
    expect(splitFileName("😀😀😀😀😀😀😀😀😀😀😀.md")).toEqual(["😀😀😀😀😀", "😀😀😀😀😀😀.md"]);
  });
});
