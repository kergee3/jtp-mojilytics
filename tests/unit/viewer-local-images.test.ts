// 手元の Markdown の相対パスの画像を、選んだフォルダーから探す（viewer/loaders/local-images.ts。docs/viewer-spec.md 4.2）

import { describe, expect, it } from "vitest";
import { matchImages, srcSegments, type FolderEntry } from "@/viewer/loaders/local-images";

const entry = (path: string, size = -1): FolderEntry => ({ path: path.split("/"), size, file: async () => new File([], path) });
const pathsOf = (found: Map<string, FolderEntry>) => Object.fromEntries([...found].map(([src, e]) => [src, e.path.join("/")]));

describe("srcSegments", () => {
  it("%xx を戻し、? と # の後・. を除いて区切る", () => {
    expect(srcSegments("../png/%E8%A1%8C%E6%94%BF.png?v=2#x")).toEqual(["..", "png", "行政.png"]);
    expect(srcSegments("./img\\a.png")).toEqual(["img", "a.png"]);
    expect(srcSegments("bad%E8.png")).toEqual(["bad%E8.png"]);
  });
});

describe("matchImages", () => {
  // note/published/a.md から ../png/ の画像を参照する（note を選んだ）
  const note = [
    entry("published/a.md", 100),
    entry("published/b.md", 50),
    entry("png/GJ100.png"),
    entry("png-headers/GJ100.png"),
    entry("png/行政.png"),
    entry("drafts/png/only-here.png"),
  ];

  it("フォルダーの中に開いた Markdown があれば、その場所から相対パスをたどる", () => {
    const found = matchImages(note, { name: "a.md", size: 100 }, ["../png/GJ100.png", "../png/%E8%A1%8C%E6%94%BF.png", "../png/none.png"]);
    expect(pathsOf(found)).toEqual({ "../png/GJ100.png": "png/GJ100.png", "../png/%E8%A1%8C%E6%94%BF.png": "png/行政.png" });
  });

  it("Markdown がなければ（画像のフォルダーそのものを選んだ）、パスの後ろの区切りが多く一致する、同じ名前の画像", () => {
    const png = [entry("GJ100.png"), entry("sub/x.png")];
    expect(pathsOf(matchImages(png, { name: "a.md", size: 100 }, ["../png/GJ100.png", "./x.png"]))).toEqual({
      "../png/GJ100.png": "GJ100.png",
      "./x.png": "sub/x.png",
    });
    // 名前と大きさの違う Markdown は、開いたものとみなさない。png の方が png-headers より多く一致する
    expect(pathsOf(matchImages(note, { name: "a.md", size: 1 }, ["../png/GJ100.png"]))).toEqual({ "../png/GJ100.png": "png/GJ100.png" });
    // 大文字と小文字は区別しない（Windows のファイル名）
    expect(pathsOf(matchImages(note, { name: "A.MD", size: 100 }, ["../PNG/gj100.PNG"]))).toEqual({ "../PNG/gj100.PNG": "png/GJ100.png" });
  });

  it("画像でない名前・見つからない画像は返さない", () => {
    expect(matchImages(note, { name: "a.md", size: 100 }, ["../published/b.md", "nothing.png", ""]).size).toBe(0);
  });
});
