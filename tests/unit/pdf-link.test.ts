// PDF のリンク（spec 3.6 の「リンク」。src/core/pdf-style.ts の注釈の範囲の字と、pdf-text.ts の引き継ぎ・文の中の URL）と、
// ビューアーのページの中のリンクの行き先（viewer/links.ts の blockAt）

import { describe, expect, it } from "vitest";
import { buildPdfText, urlContinues, type PdfBox, type PdfLink, type PdfPageText, type PdfRun, type PdfTextItem } from "@/src/core/pdf-text";
import { blockAt } from "@/viewer/links";

const VIEW: PdfPageText["view"] = [0, 0, 595, 842];
const SIZE = 10;

/** 断片（字の幅は大きさと同じ） */
function item(str: string, x: number, y: number, { eol = true } = {}): PdfTextItem {
  return { str, x, y, width: [...str].length * SIZE, height: SIZE, hasEOL: eol };
}

/** 字 from〜to（0 から。to は含まない）を囲むリンクの範囲（断片は x から始まり、基準線は y） */
const around = (x: number, y: number, from: number, to: number): PdfBox => [
  x + from * SIZE - 0.5,
  y - 2,
  x + to * SIZE + 0.5,
  y + SIZE,
];

const describeLink = (l: PdfLink | undefined) => (!l ? "" : "url" in l ? `→${l.url}` : `→p${l.page + 1}${l.top === undefined ? "" : `@${l.top}`}`);
/** リンクの区切りを「文字[→行き先]」にする（リンクのない所は文字だけ） */
const marks = (runs: PdfRun[]) => runs.map((r) => (r.style.link ? `${r.text}[${describeLink(r.style.link)}]` : r.text));

const build = (pages: PdfPageText[]) => {
  const styled = buildPdfText(pages, { includeHeaderFooter: false, styles: true });
  // リンクを付けても、テキストは付けないときと同じ
  expect(styled.text).toBe(buildPdfText(pages, { includeHeaderFooter: false }).text);
  return styled;
};
const linesOf = (pages: PdfPageText[], page = 0) => build(pages).blocks[page]!.map((b) => (typeof b === "object" && "runs" in b ? marks(b.runs) : b));
/** 1 行ずつ別のページに置いた行（行をつながない） */
const eachLine = (items: PdfTextItem[]) => items.map((it) => linesOf([{ view: VIEW, items: [it] }])[0]);

describe("buildPdfText: リンク", () => {
  it("リンクの注釈の範囲に入る字だけをリンクにする（断片の一部でも）", () => {
    const url: PdfLink = { url: "https://example.com/guide" };
    // 2 行目のほうが長い（1 行目は右端まで詰まっていないので、つながない）
    const items = [item("詳しくはこちらを参照してください。", 50, 760), item("次の段落は、前の段落より長い段落です。", 50, 740)];
    const links = [{ box: around(50, 760, 4, 7), link: url }];
    expect(linesOf([{ view: VIEW, items, links }])).toEqual([
      ["詳しくは", "こちら[→https://example.com/guide]", "を参照してください。"],
      ["次の段落は、前の段落より長い段落です。"],
    ]);
  });

  it("同じ PDF のページへのリンクは、ページと上端を持つ。行・表には上端を付ける", () => {
    const toc = [item("第1章はじめに", 50, 760), item("第2章おわりに", 50, 740)];
    const links = [
      { box: around(50, 760, 0, 7), link: { page: 1, top: 790 } },
      { box: around(50, 740, 0, 7), link: { page: 1 } },
    ];
    const body = [item("はじめに", 50, 780), item("おわりに", 50, 500)];
    const pages = [
      { view: VIEW, items: toc, links },
      { view: VIEW, items: body },
    ];
    expect(linesOf(pages)).toEqual([["第1章はじめに[→p2@790]"], ["第2章おわりに[→p2]"]]);
    expect(build(pages).blocks[1]!.map((b) => typeof b === "object" && "top" in b && b.top)).toEqual([790, 510]);
  });

  it("つないだ行のつなぎ目の空白は、リンクの終わりならリンクにしない。行をまたぐリンクの中の空白はリンクにする", () => {
    const guide: PdfLink = { url: "https://example.com/guide" };
    const items = [
      item("Please read the user guide", 50, 760),
      item("for details and the setup manual", 50, 744),
      item("here.", 50, 728),
    ];
    const manual: PdfLink = { url: "https://example.com/manual" };
    const links = [
      { box: around(50, 760, 21, 26), link: guide },
      // 行をまたぐリンク（範囲は 1 行ずつ）
      { box: around(50, 744, 26, 32), link: manual },
      { box: around(50, 728, 0, 4), link: manual },
    ];
    expect(linesOf([{ view: VIEW, items, links }])).toEqual([
      ["Please read the user ", "guide[→https://example.com/guide]", " for details and the setup ", "manual here[→https://example.com/manual]", "."],
    ]);
  });

  it("リンクのない所に書かれた URL もリンクにする。文の句読点・閉じ括弧は含めない", () => {
    const items = [
      item("詳細はhttps://example.com/a_b?x=1&y=2。", 50, 760),
      item("(see https://example.org/path) and www.example.jp.", 50, 740),
      item("全角の括弧（https://example.net/(1)）の中。", 50, 720),
      item("メールの a@www.example.com と例えばhttps://だけは除く。", 50, 700),
    ];
    expect(eachLine(items)).toEqual([
      ["詳細は", "https://example.com/a_b?x=1&y=2[→https://example.com/a_b?x=1&y=2]", "。"],
      ["(see ", "https://example.org/path[→https://example.org/path]", ") and ", "www.example.jp[→https://www.example.jp]", "."],
      ["全角の括弧（", "https://example.net/(1)[→https://example.net/(1)]", "）の中。"],
      ["メールの a@www.example.com と例えばhttps://だけは除く。"],
    ]);
  });

  it("行の終わりで切れた URL は、次の行とつないで 1 つのリンクにする（中央に寄せた図の説明で、行の間が広くても）", () => {
    const first = "図 1 出典: https://er.educause.edu/articles/2017/7/the-ngdle-";
    const items = [item(first, 120, 760), item("we-are-the-architects", 200, 738), item("次の段落です。", 50, 700)];
    const url = "https://er.educause.edu/articles/2017/7/the-ngdle-we-are-the-architects";
    expect(linesOf([{ view: VIEW, items }])).toEqual([["図 1 出典: ", `${url}[→${url}]`], ["次の段落です。"]]);
  });

  it("urlContinues: URL の途中らしい所で切れた行だけを次の行につなぐ", () => {
    // URL の終わりにまず来ない字で切れた
    expect(urlContinues("https://example.com/a-", false, "b-c")).toBe(true);
    expect(urlContinues("詳細は https://example.com/?x=1&", false, "y=2 を参照")).toBe(true);
    // / で切れたときは、次の行の頭が URL らしいときだけ
    expect(urlContinues("https://example.com/docs/", false, "2024/guide.pdf")).toBe(true);
    expect(urlContinues("see https://example.com/", false, "for details")).toBe(false);
    // 前の行から URL が続いている行は、行全体が URL
    expect(urlContinues("2017/7/the-ngdle-", true, "we-are")).toBe(true);
    expect(urlContinues("2017/7/the-ngdle-", false, "we-are")).toBe(false);
    // 次の行が新しい項目（別の URL・文献の番号・脚注の番号）
    expect(urlContinues("https://example.com/a/", false, "https://example.org/")).toBe(false);
    expect(urlContinues("https://example.com/a/", false, "[25]Liang")).toBe(false);
    expect(urlContinues("https://example.com/a-", false, "22")).toBe(false);
    // URL で終わらない行・URL の字で始まらない行・URL の完結した行
    expect(urlContinues("ハイフン-", false, "next")).toBe(false);
    expect(urlContinues("https://example.com/a-", false, "（続き）")).toBe(false);
    expect(urlContinues("https://example.com/index.html", false, "next-line")).toBe(false);
  });

  it("注釈のリンクのある字は、書かれた URL で上書きしない", () => {
    const link: PdfLink = { page: 2 };
    const items = [item("https://example.com/ の説明", 50, 760)];
    expect(linesOf([{ view: VIEW, items, links: [{ box: around(50, 760, 0, 20), link }] }])).toEqual([["https://example.com/[→p3]", " の説明"]]);
  });

  it("表のセルの行にもリンクを付ける。表には上端を付ける", () => {
    const XS = [50, 150, 400];
    const YS = [700, 680, 660];
    const rules = [
      ...YS.map((y) => ({ horizontal: true, at: y, from: XS[0]!, to: XS[2]! })),
      ...XS.map((x) => ({ horizontal: false, at: x, from: YS[2]!, to: YS[0]! })),
    ];
    const items = [
      item("仕様書", 55, 685, { eol: false }),
      item("版", 155, 685, { eol: false }),
      item("参照", 55, 665, { eol: false }),
      item("https://example.com/spec", 155, 665, { eol: false }),
    ];
    const link: PdfLink = { url: "https://example.com/spec-v2" };
    const blocks = build([{ view: VIEW, items, rules, links: [{ box: around(55, 685, 0, 3), link }] }]).blocks[0]!;
    const table = blocks.find((b) => typeof b === "object" && "rows" in b);
    expect(table && "rows" in table && table.rows.map((r) => r.map((c) => c.runs!.map(marks).join("|")))).toEqual([
      ["仕様書[→https://example.com/spec-v2]", "版"],
      ["参照", "https://example.com/spec[→https://example.com/spec]"],
    ]);
    expect(table && "top" in table && table.top).toBe(700);
  });
});

describe("blockAt: ページの中のリンクの行き先の行", () => {
  it("上端が行き先の上端（と少しの余裕）より下にある行のうち、いちばん上のもの", () => {
    const tops = [800, 780, 760, undefined, 700];
    expect(blockAt(tops, 785)).toBe(1);
    expect(blockAt(tops, 805)).toBe(0);
    // 行き先を行の上端の少し下に置く PDF（Word）
    expect(blockAt(tops, 776)).toBe(1);
    // 上端が行き先より 10pt を超えて上の行は選ばない
    expect(blockAt(tops, 768)).toBe(2);
    expect(blockAt(tops, 690)).toBe(4);
    expect(blockAt(tops, 600)).toBe(-1);
    // 同じ高さ（段組み）なら読む順の先
    expect(blockAt([700, 700, 650], 710)).toBe(0);
  });
});
