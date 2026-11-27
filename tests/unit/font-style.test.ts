import { describe, expect, it } from "vitest";
import { detectGlyphStyle, parseFontFamily } from "@/src/core/font-style";

describe("parseFontFamily", () => {
  it("引用符と空白を取り除く", () => {
    expect(parseFontFamily(`"Hiragino Mincho ProN", 'Yu Mincho' , serif`)).toEqual([
      "Hiragino Mincho ProN",
      "Yu Mincho",
      "serif",
    ]);
  });
});

describe("detectGlyphStyle", () => {
  it.each([
    [`"Yu Mincho", 游明朝, serif`, "serif"],
    [`"Noto Serif JP", serif`, "serif"],
    [`Georgia, serif`, "serif"],
    [`"BIZ UDPMincho"`, "serif"],
    [`"Hiragino Kaku Gothic ProN", Meiryo, sans-serif`, "sans"],
    [`"Microsoft Sans Serif"`, "sans"],
    [`"Noto Sans JP", sans-serif`, "sans"],
    [`system-ui`, "sans"],
    [`"Unknown Font", serif`, "serif"], // 判定できない名前は飛ばす
    [`"Unknown Font"`, "sans"], // 最後まで判定できなければゴシック系
    [``, "sans"],
  ])("%s → %s", (input, expected) => {
    expect(detectGlyphStyle(input)).toBe(expected);
  });
});
