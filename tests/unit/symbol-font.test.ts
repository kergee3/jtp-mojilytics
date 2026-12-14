// 記号フォントの字の置き換え（src/core/symbol-font.ts）。Word の文書の置き換え（symbolText）は viewer-docx.test.ts で確かめる

import { describe, expect, it } from "vitest";
import { pdfSymbolFont, pdfSymbolText } from "@/src/core/symbol-font";

describe("PDF の記号フォントの名前", () => {
  it("部分のフォントの印と書体・形式の付け足しを除いて見分ける", () => {
    expect(pdfSymbolFont("MBACEF+Wingdings-Regular")).toBe("wingdings");
    expect(pdfSymbolFont("Wingdings2")).toBe("wingdings 2");
    expect(pdfSymbolFont("ABCDEF+Wingdings3")).toBe("wingdings 3");
    expect(pdfSymbolFont("SymbolMT")).toBe("symbol");
    expect(pdfSymbolFont("MS-Mincho")).toBeUndefined();
    expect(pdfSymbolFont(undefined)).toBeUndefined();
  });
});

describe("PDF の記号フォントの字", () => {
  it("Wingdings・Symbol の私用領域の字を普通の字にする（Word から作った PDF の箇条書きの印）", () => {
    expect(pdfSymbolText("", "MBACEF+Wingdings-Regular")).toBe("•");
    expect(pdfSymbolText("", "MBACEF+Wingdings-Regular")).toBe("➢");
    expect(pdfSymbolText("", "SymbolMT")).toBe("•");
  });

  it("私用領域の字だけを置き換え、字の数（UTF-16 の長さ）は変えない", () => {
    const text = " 本文の項目（A+B）";
    const out = pdfSymbolText(text, "Wingdings-Regular");
    expect(out).toBe("• 本文の項目（A+B）");
    expect(out.length).toBe(text.length);
    // Symbol の ASCII の位置の字（PDF の文字の対応表で Unicode になったもの）は変えない
    expect(pdfSymbolText("(x+1)", "SymbolMT")).toBe("(x+1)");
  });

  it("記号フォントでなければ Symbol の字として置き換え、分からない字は •。U+F100 からの私用領域の字は変えない", () => {
    expect(pdfSymbolText("", "MS-Mincho")).toBe("•");
    expect(pdfSymbolText("", undefined)).toBe("•");
    expect(pdfSymbolText("", "MS-Mincho")).toBe("");
  });
});
