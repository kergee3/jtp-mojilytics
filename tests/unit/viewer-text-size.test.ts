// ビューアーの文字サイズの段階と、欄に入れた大きさの読み方（viewer/text-size.ts。viewer-spec 3.4）
import { describe, expect, it } from "vitest";
import { parseTextSize, stepTextSize } from "../../viewer/text-size";

describe("文字サイズ", () => {
  it("「+」「−」は 80・90・100・115・130・150・175・200% の段階で、両端で止まる", () => {
    expect(stepTextSize(100, 1)).toBe(115);
    expect(stepTextSize(115, 1)).toBe(130);
    expect(stepTextSize(100, -1)).toBe(90);
    expect(stepTextSize(200, 1)).toBe(200);
    expect(stepTextSize(80, -1)).toBe(80);
    // 欄に入れた段階の間の大きさからは、次の段階へ
    expect(stepTextSize(120, 1)).toBe(130);
    expect(stepTextSize(120, -1)).toBe(115);
  });

  it("欄の入力は % と全角を許し、80〜200% の整数に収める。数でなければ null", () => {
    expect(parseTextSize("120")).toBe(120);
    expect(parseTextSize("１２０％")).toBe(120);
    expect(parseTextSize(" 133.6 % ")).toBe(134);
    expect(parseTextSize("500")).toBe(200);
    expect(parseTextSize("10")).toBe(80);
    expect(parseTextSize("大")).toBeNull();
    expect(parseTextSize("0")).toBeNull();
  });
});
