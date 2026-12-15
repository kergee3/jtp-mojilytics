// ビューアーのページ表示（docs/viewer-page-view.md）: 組み立ての位置の追跡（4 章）、字の置き場所（3.2）、拡大率（3.6）。
// 座標は PDF と同じく y が上ほど大きい。日本語の字の幅は文字の大きさと同じ、英数字は半分とする（tests/unit/pdf-text.test.ts と同じ）

import { describe, expect, it } from "vitest";
import { buildPdfText, type PdfPageText, type PdfStyledLine, type PdfTable, type PdfTextItem } from "@/src/core/pdf-text";
import { joinSpans, lineSpans, placeGlyphs, rotatedSize, rotationTransform, toPageBox, toPagePoint, topOffset } from "@/viewer/pdf-text-layer";
import { parseZoom, stepZoom, wheelZoom, zoomPercent, CSS_PER_PT } from "@/viewer/pdf-view";

const SIZE = 10;
const VIEW: PdfPageText["view"] = [0, 0, 595, 842];
const LEFT = 50;
const widthOf = (s: string, size = SIZE) => [...s].reduce((w, c) => w + (/[\x20-\x7e]/.test(c) ? size / 2 : size), 0);
const item = (str: string, x: number, y: number, extra: Partial<PdfTextItem> = {}): PdfTextItem => ({
  str,
  x,
  y,
  width: widthOf(str),
  height: SIZE,
  hasEOL: true,
  ...extra,
});
/** 端末のフォントの代わり: 英数字は 0.5、ほかは 1（1px のときの幅） */
const measure = (c: string) => (/[\x20-\x7e]/.test(c) ? 0.5 : 1);

const FULL_JA = "あ".repeat(47) + "シス";
const styledLines = (pages: PdfPageText[]) =>
  buildPdfText(pages, { includeHeaderFooter: false, styles: true, positions: true }).blocks.flat().filter((b): b is PdfStyledLine => typeof b !== "string" && "runs" in b);

describe("buildPdfText: 位置の追跡（positions）", () => {
  it("位置を付けても付けなくても、テキストは同じ", () => {
    const items = [item(FULL_JA, LEFT, 780), item("テムを使う。", LEFT, 764), item("The quick brown", LEFT, 700), item("fox jumps.", LEFT + 100, 700)];
    const pages = [{ view: VIEW, items }];
    const plain = buildPdfText(pages, { includeHeaderFooter: false, styles: true });
    const placed = buildPdfText(pages, { includeHeaderFooter: false, styles: true, positions: true });
    expect(placed.text).toBe(plain.text);
    expect(plain.blocks.flat().some((b) => typeof b !== "string" && "places" in b)).toBe(false);
  });

  it("つないだ行は、元の断片ごとに区切る。行の文字をすべて覆い、重ならない", () => {
    const a = item(FULL_JA, LEFT, 780);
    const b = item("テムを使う。", LEFT, 764);
    const [line] = styledLines([{ view: VIEW, items: [a, b] }]);
    expect(line!.text).toBe(`${FULL_JA}テムを使う。`);
    expect(line!.places!.map((p) => [p.start, p.end, p.item.str])).toEqual([
      [0, FULL_JA.length, FULL_JA],
      [FULL_JA.length, line!.text.length, "テムを使う。"],
    ]);
  });

  it("英語の行をつないだ空白は、前の断片に入る", () => {
    const a = "The students in the partner school asked many questions about our festivals and our town in";
    const items = [item(a, LEFT, 780), item("English.", LEFT, 764), item("x".repeat(99), LEFT, 700)];
    const [line] = styledLines([{ view: VIEW, items }]);
    expect(line!.text.startsWith(`${a} English.`)).toBe(true);
    expect(line!.places![0]).toMatchObject({ start: 0, end: a.length + 1 });
    expect(line!.places![1]!.item.str).toBe("English.");
  });

  it("表のセルの行とヘッダー・フッターにも付ける", () => {
    // 3 ページの同じ位置の「- n -」はページ番号
    const pages = [1, 2, 3].map((n) => ({ view: VIEW, items: [item(`本文の${n}ページ目の行です。`, LEFT, 500), item(`- ${n} -`, 290, 30)] }));
    const built = buildPdfText(pages, { includeHeaderFooter: false, styles: true, positions: true });
    expect(built.headerFooter[1]).toEqual(["- 2 -"]);
    expect(built.headerFooterPlaces![1]![0]![0]!.item.str).toBe("- 2 -");

    const rules = [
      { horizontal: true, at: 700, from: 50, to: 250 },
      { horizontal: true, at: 680, from: 50, to: 250 },
      { horizontal: true, at: 660, from: 50, to: 250 },
      { horizontal: false, at: 50, from: 660, to: 700 },
      { horizontal: false, at: 150, from: 660, to: 700 },
      { horizontal: false, at: 250, from: 660, to: 700 },
    ];
    const cells = [item("項目", 55, 685), item("内容", 155, 685), item("時間", 55, 665), item("十分", 155, 665)];
    const table = buildPdfText([{ view: VIEW, items: cells, rules }], { includeHeaderFooter: false, styles: true, positions: true })
      .blocks.flat()
      .find((b): b is PdfTable => typeof b !== "string" && "rows" in b)!;
    expect(table.rows[1]![1]!.places![0]![0]!.item.str).toBe("十分");
  });
});

describe("placeGlyphs: 字の置き場所", () => {
  it("断片の幅を字の幅の比で分ける。y は上からの位置", () => {
    const it = item("ab日本", 100, 700, { width: 30 });
    const g = placeGlyphs("ab日本", it, VIEW, measure);
    // 幅の比 0.5:0.5:1:1 で 30pt を分ける
    expect(g.xs).toEqual([100, 105, 110, 120]);
    expect(g.ys).toEqual([142, 142, 142, 142]);
    expect(g.size).toBe(10);
    expect(g.spacing).toBe(0.8); // 境目の線が見えないよう、字の大きさの 8% を足す
    expect(g.rotate).toBe(0);
  });

  it("PDF の字が端末のフォントより広いときは、字間で字の箱を次の字まで広げる（字の大きさは変えない）", () => {
    const wide = placeGlyphs("ab日", item("ab日", 100, 700, { width: 40 }), VIEW, measure);
    // 幅の比 0.5:0.5:1 で 40pt を分ける（10・10・20pt）。端末のフォントの字は 5・5・10pt
    expect(wide.xs).toEqual([100, 110, 120]);
    expect(wide.size).toBe(10);
    expect(wide.spacing).toBe(10.8);
    const narrow = placeGlyphs("ab", item("ab", 100, 700, { width: 6 }), VIEW, measure);
    expect(narrow.spacing).toBe(-1.2);
  });

  it("組み立てで除いた空白は飛ばし、つなぎで足した空白は前の字の後ろに置く", () => {
    const it = item(" ab c", 100, 700); // 幅 25pt（5 字 × 5pt）
    const g = placeGlyphs("ab c ", it, VIEW, measure);
    expect(g.xs).toEqual([105, 110, 115, 120, 125]);
  });

  it("回した字は向きに沿って並べ、回す", () => {
    const it = item("ab", 100, 700, { angle: Math.PI / 2 });
    const g = placeGlyphs("ab", it, VIEW, measure);
    expect(g.xs).toEqual([100, 100]);
    expect(g.ys).toEqual([142, 137]);
    expect(g.rotate).toBe(-90);
  });

  it("縦書きの断片は上から下へ並べる", () => {
    const it = item("縦書", 100, 700, { vertical: true, width: 10, height: 20 });
    const g = placeGlyphs("縦書", it, VIEW, measure);
    expect(g.xs).toEqual([100, 100]);
    expect(g.ys).toEqual([150.8, 160.8]);
  });
});

describe("lineSpans: 文字の層の区切り", () => {
  it("区切りの文字をつなぐと行になり、空白だけの区切りは作らない", () => {
    const a = item("foo", 50, 700);
    const b = item("bar", 50, 680);
    const line = "foo bar";
    const spans = lineSpans(line, [{ start: 0, end: 3, item: a }, { start: 4, end: 7, item: b }], VIEW, measure);
    expect(spans.map((s) => s.text).join("")).toBe(line);
    // 大きさ・字間の同じ断片は 1 つの <tspan> にまとめ、字の位置の並びをつなぐ（見た目の行が変わっても）
    expect(spans).toHaveLength(1);
    expect(spans[0]!.xs).toHaveLength(7);
    expect(spans[0]!.ys!.slice(3)).toEqual([142, 162, 162, 162]);
  });

  it("字の大きさ・回転・字間の違う断片はまとめない。空白だけの区切りは作らない", () => {
    const a = item("foo", 50, 700);
    const b = item("bar", 50, 680, { height: 20, width: 30 });
    const spans = lineSpans("foo bar", [{ start: 0, end: 3, item: a }, { start: 4, end: 7, item: b }], VIEW, measure);
    expect(spans.map((s) => s.text)).toEqual(["foo ", "bar"]);
    expect(joinSpans([{ text: "a", xs: [0], ys: [0], size: 10, spacing: 0 }, { text: "b", xs: [5], ys: [0], size: 10, spacing: 3 }])).toHaveLength(2);
    expect(joinSpans([{ text: "a", xs: [0], ys: [0], size: 10, rotate: 90 }, { text: "b", xs: [5], ys: [0], size: 10 }])).toHaveLength(2);
    expect(joinSpans([{ text: "a" }, { text: "b", xs: [5], ys: [0], size: 10 }])).toHaveLength(2);
    expect(joinSpans([{ text: "a", xs: [0], ys: [0], size: 10, spacing: 0 }, { text: "b", xs: [5], ys: [0], size: 10, spacing: 1 }])).toEqual([
      { text: "ab", xs: [0, 5], ys: [0, 0], size: 10, spacing: 1 },
    ]);
  });

  it("位置の分からない字は、位置のない区切りにする", () => {
    const spans = lineSpans("abc", undefined, VIEW, measure);
    expect(spans).toEqual([{ text: "abc" }]);
  });
});

describe("ページの回転", () => {
  const box: PdfPageText["view"] = [0, 0, 600, 800];
  it("回したページの大きさと、点の位置", () => {
    expect(rotatedSize(box, 90)).toEqual([800, 600]);
    expect(toPagePoint(box, 0, 100, 700)).toEqual([100, 100]);
    expect(toPagePoint(box, 90, 100, 700)).toEqual([700, 100]);
    expect(toPagePoint(box, 180, 100, 700)).toEqual([500, 700]);
    expect(toPagePoint(box, 270, 100, 700)).toEqual([100, 500]);
    expect(toPageBox(box, 0, [100, 600, 200, 700])).toEqual([100, 100, 200, 200]);
    expect(rotationTransform(box, 0)).toBe("");
    expect(rotationTransform(box, 90)).toBe("translate(800 0) rotate(90)");
    expect(topOffset(box, 0, 700)).toBe(100);
    expect(topOffset(box, 180, 700)).toBe(700);
  });
});

describe("拡大率", () => {
  const pages = [{ box: [0, 0, 600, 800] as PdfPageText["view"], rotate: 0 }];
  it("幅に合わせる・ページに合わせる", () => {
    // 幅 632px（余白 16px ずつ）に 600pt → 1pt = 1px（75%）
    expect(zoomPercent({ fit: "width" }, pages, 0, { width: 632, height: 2000 })).toBeCloseTo(100 / CSS_PER_PT);
    // 高さ 432px に 800pt → 0.5px（37.5%）
    expect(zoomPercent({ fit: "page" }, pages, 0, { width: 632, height: 432 })).toBeCloseTo(50 / CSS_PER_PT);
    expect(zoomPercent({ percent: 150 }, pages, 0, { width: 632, height: 432 })).toBe(150);
  });

  it("「+」「−」の段階と、入れた拡大率", () => {
    expect(stepZoom(100, 1)).toBe(110);
    expect(stepZoom(100, -1)).toBe(90);
    expect(stepZoom(104, 1)).toBe(110);
    expect(stepZoom(500, 1)).toBe(500);
    expect(stepZoom(25, -1)).toBe(25);
    expect(parseZoom("150%")).toBe(150);
    expect(parseZoom("１２０")).toBe(120);
    expect(parseZoom("9999")).toBe(500);
    expect(parseZoom("abc")).toBeNull();
  });

  it("Ctrl + ホイール: マウスのホイールは 1 目盛りで 1 段階、ピンチは動きに比例して変える", () => {
    expect(wheelZoom(100, -100)).toBe(110);
    expect(wheelZoom(100, 120)).toBe(90);
    expect(wheelZoom(100, -10)).toBeCloseTo(100 * Math.exp(0.1));
    expect(wheelZoom(100, 10)).toBeLessThan(100);
    expect(wheelZoom(100, 0)).toBe(100);
    expect(wheelZoom(499, -30)).toBe(500);
  });
});
