import { describe, expect, it } from "vitest";
import { codePointsOf, glyphTextOf, variantSetOf } from "@/src/core/variants";

const VS17 = "\u{E0100}";
const VS18 = "\u{E0101}";

const brief = (g: string, freq: [string, number][] = []) =>
  variantSetOf(g, freq)!.candidates.map((c) => ({ kind: c.kind, cp: c.codePoints, n: c.pageCount, sel: c.selected }));

describe("variantSetOf", () => {
  it("異体字グループに属さない字は null", () => {
    expect(variantSetOf("崎")).toBeNull(); // 﨑 U+FA11 とは IVD で結び付いていない（spec 5.2）
    expect(variantSetOf("あ")).toBeNull();
  });

  it("葛: 代表字（E0101）を先に、コピーは基底字だけ。異体字は IVS シーケンス", () => {
    const set = variantSetOf("葛")!;
    expect(set.base).toBe("葛");
    expect(set.joyo).toBe(true);
    expect(set.candidates.map((c) => [c.kind, c.cid, c.glyph, c.copyText])).toEqual([
      ["rep", 7652, "葛" + VS18, "葛"],
      ["variant", 1481, "葛" + VS17, "葛" + VS17],
    ]);
    expect(set.candidates.map((c) => c.codePoints)).toEqual(["U+845B", "U+845B U+E0100"]);
  });

  it("選んだ字形に印を付ける（IVS なし・代表 CID の IVS は代表字）", () => {
    expect(brief("葛").map((c) => c.sel)).toEqual([true, false]);
    expect(brief("葛" + VS18).map((c) => c.sel)).toEqual([true, false]);
    expect(brief("葛" + VS17).map((c) => c.sel)).toEqual([false, true]);
  });

  it("単独コードポイント（侮 U+FA30）は結び付いた異体字。コピーは IVS シーケンス", () => {
    const set = variantSetOf("侮")!;
    expect(set.base).toBe("侮");
    const variant = set.candidates.find((c) => c.kind === "variant")!;
    expect(variant.standalone).toBe("侮");
    expect(variant.copyText).toBe("侮" + VS18);
    expect(variant.selected).toBe(true);
  });

  it("ページでの出現回数を字形ごとに数える（登録されていない IVS は代表字として数える）", () => {
    const freq: [string, number][] = [
      ["葛", 3],
      ["葛" + VS18, 1],
      ["葛" + VS17, 2],
      ["葛\u{E0105}", 4], // AJ1 に登録されていない VS
      ["飾", 9],
    ];
    expect(brief("葛", freq).map((c) => c.n)).toEqual([8, 2]);
    expect(brief("侮", [["侮", 5], ["侮", 1]]).map((c) => c.n)).toEqual([1, 5]);
  });

  it("字形を読み込む文字と、コードポイント表記", () => {
    expect(glyphTextOf(variantSetOf("葛")!)).toBe("葛" + VS18 + "葛" + VS17);
    expect(codePointsOf("𠮟" + VS17)).toBe("U+20B9F U+E0100");
  });
});
