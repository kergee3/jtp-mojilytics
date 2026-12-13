// Markdown の相対パスの画像（spec 3.7・viewer-spec 4.2・4.5）。パネルが手元の Markdown から画像を探し、ビューアーが受け取った画像を表示する

import { describe, expect, it } from "vitest";
import { imageKey, imageMimeType, isImagePath, isLocalMarkdownUrl, MAX_MARKDOWN_IMAGES, relativeImageSrcs } from "@/src/bridge/markdown-images";
import { matchHandedImages } from "@/viewer/loaders/local-images";

describe("relativeImageSrcs", () => {
  it("Markdown の画像・参照の定義・HTML の画像から、相対パスの画像を書いた順に取り出す", () => {
    const md = [
      "# 見出し",
      "![図1](../png/fig1.png)",
      '![図2](<./images/図 2.png> "題")',
      "![外](https://example.com/a.png) ![データ](data:image/png;base64,AAAA)",
      "[リンク](other.md) ![参照][r]",
      "",
      "[r]: assets/ref.svg",
      "[doc]: notes.md",
      '<img src="html.gif" alt=""> <img alt="x" src=\'single.jpg\'>',
      "![重複](../png/fig1.png) ![別の書き方](..\\png\\FIG1.png)",
    ].join("\n");
    expect(relativeImageSrcs(md)).toEqual(["../png/fig1.png", "./images/図 2.png", "assets/ref.svg", "html.gif", "single.jpg"]);
  });

  it(`多すぎる画像は ${MAX_MARKDOWN_IMAGES} 個まで`, () => {
    const md = Array.from({ length: MAX_MARKDOWN_IMAGES + 10 }, (_, i) => `![](p/${i}.png)`).join("\n");
    expect(relativeImageSrcs(md)).toHaveLength(MAX_MARKDOWN_IMAGES);
  });
});

it("isImagePath と imageKey: 相対パスの画像か。区切り・%xx・大文字小文字・./ の違いを同じにする", () => {
  expect(isImagePath("../png/a.png")).toBe(true);
  expect(isImagePath("https://example.com/a.png")).toBe(false);
  expect(isImagePath("a.md")).toBe(false);
  expect(imageKey("./png/%E5%9B%B3.PNG")).toBe(imageKey("png\\図.png"));
  expect(imageKey("../a.png")).not.toBe(imageKey("a.png"));
});

it("imageMimeType: 拡張子から（SVG は image/svg+xml）", () => {
  expect(imageMimeType("a/b.svg")).toBe("image/svg+xml");
  expect(imageMimeType("b.JPG?x=1")).toBe("image/jpeg");
  expect(imageMimeType("b.unknown")).toBe("application/octet-stream");
});

it("isLocalMarkdownUrl: file:// の .md・.markdown だけ", () => {
  expect(isLocalMarkdownUrl("file:///C:/webapp/note/kanji-digital-1.md")).toBe(true);
  expect(isLocalMarkdownUrl("file:///home/me/README.markdown")).toBe(true);
  expect(isLocalMarkdownUrl("file:///C:/a.txt")).toBe(false);
  expect(isLocalMarkdownUrl("https://example.com/a.md")).toBe(false);
  expect(isLocalMarkdownUrl(undefined)).toBe(false);
});

it("matchHandedImages: 受け取った画像を、HTML にした src（%xx に直したもの）に結び付ける", () => {
  const fig = new Blob(["1"]);
  const ref = new Blob(["2"]);
  const found = matchHandedImages(
    [
      { src: "../png/図1.png", file: fig },
      { src: "assets/ref.svg", file: ref },
    ],
    ["../png/%E5%9B%B31.png", "./assets/ref.svg", "missing.png"],
  );
  expect([...found]).toEqual([
    ["../png/%E5%9B%B31.png", fig],
    ["./assets/ref.svg", ref],
  ]);
});
