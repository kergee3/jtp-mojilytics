// PDF の字の書体（spec 3.6 の「書体」。src/core/pdf-style.ts と、pdf-text.ts の書体の引き継ぎ）

import { describe, expect, it } from "vitest";
import { buildPdfText, type PdfPageText, type PdfRule, type PdfRun, type PdfTextItem } from "@/src/core/pdf-text";
import { fontStyle } from "@/src/core/pdf-style";

const VIEW: PdfPageText["view"] = [0, 0, 595, 842];
const SIZE = 10;

/** 断片（字の幅は大きさと同じ）。font はフォントの id */
function item(str: string, x: number, y: number, { size = SIZE, font = "f1", eol = true } = {}): PdfTextItem {
  return { str, x, y, width: [...str].length * size, height: size, hasEOL: eol, font };
}

const FONTS: PdfPageText["fonts"] = {
  f1: { name: "ABCDEF+MS-Mincho", family: "monospace" },
  f2: { name: "ABCDEF+Meiryo-Bold", family: "sans-serif" },
  f3: { name: "Meiryo-Italic", family: "sans-serif" },
};

/** 書体の区切りを「文字[印]」にする（b 太字・i 斜体・u 下線・大きさ・s 明朝 g ゴシック m 等幅） */
const marks = (runs: PdfRun[]) =>
  runs.map((r) => {
    const s = r.style;
    const tags = [s.bold && "b", s.italic && "i", s.underline && "u", s.family?.[0] === "s" ? (s.family === "serif" ? "s" : "g") : s.family === "monospace" ? "m" : "", `${s.size}`]
      .filter(Boolean)
      .join("");
    return `${r.text}[${tags}]`;
  });

const build = (pages: PdfPageText[]) => {
  const styled = buildPdfText(pages, { includeHeaderFooter: false, styles: true });
  // 書体を付けても、テキストは付けないときと同じ
  expect(styled.text).toBe(buildPdfText(pages, { includeHeaderFooter: false }).text);
  return styled;
};
const linesOf = (pages: PdfPageText[]) => build(pages).blocks[0]!.map((b) => (typeof b === "object" && "runs" in b ? marks(b.runs) : b));

describe("fontStyle: フォントの名前", () => {
  it("太字・斜体と、明朝・ゴシック・等幅の別", () => {
    expect(fontStyle("BCDFEE+Meiryo-Bold")).toEqual({ bold: true, italic: false, family: "sans-serif" });
    expect(fontStyle("NVCAGG+HiraKakuPro-W6")).toMatchObject({ bold: true, family: "sans-serif" });
    expect(fontStyle("NVCAGG+HiraKakuPro-W3")).toMatchObject({ bold: false });
    expect(fontStyle("HGPGothicE").bold).toBe(true);
    expect(fontStyle("MS-Gothic,Bold").bold).toBe(true);
    expect(fontStyle("BCDLEE+Meiryo-Italic")).toMatchObject({ bold: false, italic: true });
    // pdf.js は MS 明朝を等幅にするが、名前で明朝にする
    expect(fontStyle("JKAJDQ+MS-Mincho", "monospace").family).toBe("serif");
    expect(fontStyle("HFUQAS+ZenOldMincho-Regular").family).toBe("serif");
    expect(fontStyle("MicrosoftSansSerif").family).toBe("sans-serif");
    expect(fontStyle("CourierNewPSMT").family).toBe("monospace");
    // 名前で分からなければ pdf.js の種類。等幅は名前で分かるときだけ
    expect(fontStyle("F1", "serif").family).toBe("serif");
    expect(fontStyle("F1", "monospace").family).toBeUndefined();
    // 太さの名前でない語の中の文字は太字にしない
    expect(fontStyle("ClubSans").bold).toBe(false);
  });
});

describe("buildPdfText: 書体", () => {
  it("フォントの名前で太字・斜体・書体の種類を、断片の大きさで字の大きさを付ける。本文の大きさはいちばん多いもの", () => {
    const items = [
      item("第一章総則", 50, 760, { size: 16, font: "f2" }),
      item("この法律は、", 50, 730, { eol: false }),
      item("教育の目的", 110, 730, { font: "f2", eol: false }),
      item("を定める。", 160, 730),
      item("教育は、人格の完成を目指し、平和で民主的な国家を作る。", 50, 715),
      item("注記です。", 50, 690, { size: 8, font: "f3" }),
    ];
    const pages = [{ view: VIEW, items, fonts: FONTS }];
    expect(linesOf(pages)).toEqual([
      ["第一章総則[bg16]"],
      ["この法律は、[s10]", "教育の目的[bg10]", "を定める。[s10]"],
      ["教育は、人格の完成を目指し、平和で民主的な国家を作る。[s10]"],
      ["注記です。[ig8]"],
    ]);
    expect(build(pages).bodyStyle).toEqual({ size: 10, family: "serif" });
  });

  it("つないだ行・字間の空白を除いた行でも、字ごとの書体を引き継ぐ。傾けた字は斜体", () => {
    const FULL = "あ".repeat(48) + "い";
    const items = [
      { ...item(FULL.slice(0, 45), 50, 760, { eol: false }) },
      { ...item(FULL.slice(45), 500, 760, { font: "f2" }) },
      { ...item("システム", 50, 744, { eol: false }), skewed: true },
      item("の導入", 90, 744),
      // 字間を空けた見出し（pdf.js が字の間に空白を入れる）
      item("教 育 目 標", 50, 700, { font: "f2" }),
    ];
    expect(linesOf([{ view: VIEW, items, fonts: FONTS }])).toEqual([
      ["あ".repeat(45) + "[s10]", "あああい[bg10]", "システム[is10]", "の導入[s10]"],
      ["教育目標[bg10]"],
    ]);
  });

  it("縁取りして太く見せた字（Tr 2）は、描いた文字の並びと突き合わせて、断片の一部でも太字にする", () => {
    const items = [item("これは重要な点です。", 50, 760), item("次の行は、前の行より長い行です。", 50, 740)];
    const strokes = [
      { text: "これは", stroked: false },
      { text: "重要", stroked: true },
      { text: "な点です。", stroked: false },
      { text: "次の行は、前の行より長い行です。", stroked: false },
    ];
    expect(linesOf([{ view: VIEW, items, fonts: FONTS, strokes }])).toEqual([["これは[s10]", "重要[bs10]", "な点です。[s10]"], ["次の行は、前の行より長い行です。[s10]"]]);
  });

  it("字のすぐ下の横線は下線。表の罫線（縦の線に接する）・字からはみ出す線・短い線は下線にしない", () => {
    const items = [item("ここに下線があります。", 50, 760), item("表のセルの文字", 50, 700), item("長い線の上の見出し", 50, 640), item("記号", 50, 600)];
    const rules: PdfRule[] = [
      // 「下線」の 2 字の下
      { horizontal: true, at: 758, from: 80, to: 100 },
      // セルの下の罫線（縦の線に接する）
      { horizontal: true, at: 698, from: 50, to: 120 },
      { horizontal: false, at: 50, from: 698, to: 720 },
      // 字からはみ出す長い飾り線
      { horizontal: true, at: 638, from: 50, to: 545 },
      // 字の幅より短い線（記号の一部）
      { horizontal: true, at: 598, from: 52, to: 56 },
    ];
    expect(linesOf([{ view: VIEW, items, rules, fonts: FONTS }])).toEqual([
      ["ここに[s10]", "下線[us10]", "があります。[s10]"],
      ["表のセルの文字[s10]"],
      ["長い線の上の見出し[s10]"],
      ["記号[s10]"],
    ]);
  });

  it("表のセルの行にも書体を付ける（セルをまたいだ断片も、字ごとの書体を分けて引き継ぐ）", () => {
    const XS = [50, 150, 250];
    const YS = [700, 680, 660];
    const rules: PdfRule[] = [
      ...YS.map((y) => ({ horizontal: true, at: y, from: XS[0]!, to: XS[2]! })),
      ...XS.map((x) => ({ horizontal: false, at: x, from: YS[2]!, to: YS[0]! })),
    ];
    const items = [
      item("区分", 55, 685, { font: "f2", eol: false }),
      item("春", 155, 685, { eol: false }),
      item("国語", 55, 665, { eol: false }),
      item("306", 155, 665, { font: "f3", eol: false }),
    ];
    const result = build([{ view: VIEW, items, rules, fonts: FONTS }]);
    const table = result.blocks[0]!.find((b) => typeof b === "object" && "rows" in b);
    expect(table && "rows" in table && table.rows.map((row) => row.map((c) => c.runs!.map(marks).join("|")))).toEqual([
      ["区分[bg10]", "春[s10]"],
      ["国語[s10]", "306[ig10]"],
    ]);
  });
});
