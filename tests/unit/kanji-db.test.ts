import { describe, expect, it } from "vitest";
import { kanjiInfo } from "@/src/core/kanji-db";
import { kanjiTierOf } from "@/src/core/stats";

const VS17 = "\u{E0100}";
const VS18 = "\u{E0101}";
const VS19 = "\u{E0102}";

describe("kanjiInfo: 教育・常用・JIS", () => {
  it.each([
    // [字, 学年, 常用, JIS 水準, 階層]
    ["一", 1, true, 1, "edu"],
    ["区", 3, true, 1, "edu"],
    ["崎", 4, true, 1, "edu"], // 平成29年改訂で追加された都道府県名の漢字
    ["城", 4, true, 1, "edu"], // 平成29年改訂で第6学年から第4学年へ移動
    ["胃", 6, true, 1, "edu"], // 平成29年改訂で第4学年から第6学年へ移動
    ["飾", 0, true, 1, "joyo"],
    ["𠮟", 0, true, 3, "joyo"], // 常用漢字の通用字体（JIS 第3水準）
    ["叱", 0, true, 1, "joyo"], // 許容字体も常用として数える
    ["鷗", 0, false, 3, "jis34"],
    ["﨑", 0, false, 3, "jis34"],
    ["𠮷", 0, false, 0, "outside"],
    // 繰返し記号等: JIS X 0213 の非漢字領域にある字
    ["々", 0, false, 0, "marks"],
    ["〆", 0, false, 0, "marks"],
    ["〇", 0, false, 0, "marks"],
    ["仝", 0, false, 0, "marks"],
    ["〻", 0, false, 0, "marks"],
  ] as const)("%s", (c, grade, joyo, jis, tier) => {
    const info = kanjiInfo(c);
    expect({ grade: info.grade, joyo: info.joyo, jis: info.jis, tier: kanjiTierOf(info) }).toEqual({ grade, joyo, jis, tier });
  });

  it("分類は IVS を除いた基底字で判定する", () => {
    const info = kanjiInfo("葛" + VS17);
    expect({ grade: info.grade, joyo: info.joyo, jis: info.jis }).toEqual({ grade: 0, joyo: true, jis: 1 });
  });
});

describe("kanjiInfo: Adobe-Japan1 異体字", () => {
  it("IVS なしの基底字は代表字", () => {
    expect(kanjiInfo("葛").aj1).toBe("rep");
  });
  it("代表 CID の IVS は代表字（葛は E0101 が代表）", () => {
    const info = kanjiInfo("葛" + VS18);
    expect(info.aj1).toBe("rep");
    expect(info.member?.cid).toBe(7652);
  });
  it("代表 CID 以外の IVS は異体字", () => {
    const info = kanjiInfo("葛" + VS17);
    expect(info.aj1).toBe("variant");
    expect(info.member?.cid).toBe(1481);
  });
  it("AJ1 に登録されていない IVS は代表字として扱う", () => {
    const info = kanjiInfo("葛" + VS19);
    expect(info.aj1).toBe("rep");
    expect(info.member).toBeUndefined();
  });
  it("単独コードポイント（侮 U+FA30）は結び付いたメンバーで判定する", () => {
    const info = kanjiInfo("\u{FA30}");
    expect(info.aj1).toBe("variant");
    expect(info.group?.base).toBe("侮");
    expect(info.member?.vs).toBe(0xe0101);
  });
  it("グループを持たない字は none", () => {
    expect(kanjiInfo("区").aj1).toBe("none");
    expect(kanjiInfo("崎").aj1).toBe("none");
  });
  it("﨑 U+FA11 はそれ自体が基底字のグループを持つ", () => {
    expect(kanjiInfo("﨑").group?.base).toBe("﨑");
  });
});

describe("dataSummary", () => {
  it("分類ごとの字数と異体字の数（spec 5.1・5.2）", async () => {
    const { dataSummary, DATA_VERSION } = await import("@/src/core/kanji-db");
    expect(dataSummary()).toEqual({ edu: 1026, joyo: 2140, jis: { 1: 2965, 2: 3390, 3: 1259, 4: 2436 }, aj1Groups: 1207, aj1Variants: 1372 });
    expect(DATA_VERSION.ivd).toBe("IVD 2026-08-03");
  });
});

describe("繰返し記号等", () => {
  it("mark が真になり、JIS 水準別では「非漢字」の行に入る", async () => {
    const { jisRowOf } = await import("@/src/core/stats");
    for (const c of ["々", "〆", "〇", "仝", "〻"]) {
      expect(kanjiInfo(c).mark, c).toBe(true);
      expect(jisRowOf(kanjiInfo(c)), c).toBe("nonKanji");
    }
    expect(kanjiInfo("𠮷").mark).toBe(false);
    expect(jisRowOf(kanjiInfo("𠮷"))).toBe(0);
    expect(jisRowOf(kanjiInfo("鷗"))).toBe(3);
  });

  it("教育外・常用外・JIS X 0213 外のハイライトには含めない", async () => {
    const { matchesClass } = await import("@/src/core/highlight-classes");
    for (const c of ["々", "〻"]) {
      const info = kanjiInfo(c);
      expect(matchesClass(info, { id: "nonEdu" }), c).toBe(false);
      expect(matchesClass(info, { id: "nonEdu", grade: 3 }), c).toBe(false);
      expect(matchesClass(info, { id: "nonJoyo" }), c).toBe(false);
      expect(matchesClass(info, { id: "jisOutside" }), c).toBe(false);
    }
    expect(matchesClass(kanjiInfo("鷗"), { id: "nonJoyo" })).toBe(true);
  });
});

describe("ハイライトの分類: 教育外", () => {
  it("学年を指定しなければ、教育漢字でない漢字すべて（常用外の字も含む）", async () => {
    const { matchesClass } = await import("@/src/core/highlight-classes");
    expect(matchesClass(kanjiInfo("一"), { id: "nonEdu" })).toBe(false); // 1年
    expect(matchesClass(kanjiInfo("区"), { id: "nonEdu" })).toBe(false); // 3年
    expect(matchesClass(kanjiInfo("飾"), { id: "nonEdu" })).toBe(true); // 常用漢字（教育漢字以外）
    expect(matchesClass(kanjiInfo("鷗"), { id: "nonEdu" })).toBe(true); // 常用外
    expect(matchesClass(kanjiInfo("𠮷"), { id: "nonEdu" })).toBe(true); // JIS X 0213 外
  });

  it("学年を指定すると、その学年までに習わない漢字", async () => {
    const { matchesClass } = await import("@/src/core/highlight-classes");
    expect(matchesClass(kanjiInfo("一"), { id: "nonEdu", grade: 2 })).toBe(false); // 1年
    expect(matchesClass(kanjiInfo("遠"), { id: "nonEdu", grade: 2 })).toBe(false); // 2年
    expect(matchesClass(kanjiInfo("区"), { id: "nonEdu", grade: 2 })).toBe(true); // 3年
    expect(matchesClass(kanjiInfo("飾"), { id: "nonEdu", grade: 2 })).toBe(true);
    expect(matchesClass(kanjiInfo("区"), { id: "nonEdu", grade: 3 })).toBe(false);
  });

  it("重なったときは範囲の狭い分類を優先する（常用外は教育外より優先）", async () => {
    const { highlightPriority, HIGHLIGHT_CLASS_IDS } = await import("@/src/core/highlight-classes");
    expect(highlightPriority("edu")).toBeGreaterThan(highlightPriority("joyo"));
    expect(highlightPriority("nonJoyo")).toBeGreaterThan(highlightPriority("nonEdu"));
    const priorities = HIGHLIGHT_CLASS_IDS.map(highlightPriority);
    expect(new Set(priorities).size).toBe(HIGHLIGHT_CLASS_IDS.length);
    expect(Math.min(...priorities)).toBeGreaterThanOrEqual(1);
  });
});
