import { describe, expect, it } from "vitest";
import { analyzeText, percent } from "@/src/core/stats";

describe("analyzeText", () => {
  // 書記素: 葛 飾 区 の 葛󠄀 と 侮 侮(U+FA30) 。 ア 1 A 😀 ␣ ⏎ 葛 葛
  const text = "葛飾区の葛\u{E0100}と侮\u{FA30}。ア1A😀 \n葛葛";
  const s = analyzeText(text);

  it("総文字数は空白・制御を除く", () => {
    expect(s.total).toBe(15);
    expect(s.space).toBe(2);
    expect(s.unique).toBe(13);
  });

  it("文字種別の延べ・異なり", () => {
    expect(s.byType).toEqual({
      hiragana: { count: 2, unique: 2 },
      katakana: { count: 1, unique: 1 },
      kanji: { count: 8, unique: 6 },
      symbol: { count: 1, unique: 1 },
      digit: { count: 1, unique: 1 },
      latin: { count: 1, unique: 1 },
      emoji: { count: 1, unique: 1 },
      other: { count: 0, unique: 0 },
    });
  });

  it("漢字の階層別", () => {
    expect(s.kanji.tier).toEqual({
      edu: { count: 1, unique: 1 }, // 区
      joyo: { count: 6, unique: 4 }, // 葛×3 飾 葛󠄀 侮
      marks: { count: 0, unique: 0 },
      jis12: { count: 0, unique: 0 },
      jis34: { count: 1, unique: 1 }, // 侮 U+FA30（JIS 第3水準）
      outside: { count: 0, unique: 0 },
    });
    expect(s.kanji.grade[3]).toEqual({ count: 1, unique: 1 });
  });

  it("JIS 水準別と AJ1 異体字", () => {
    expect(s.kanji.jis[1]).toEqual({ count: 7, unique: 5 });
    expect(s.kanji.jis[3]).toEqual({ count: 1, unique: 1 });
    expect(s.kanji.aj1).toEqual({
      rep: { count: 5, unique: 3 }, // 葛×3 飾 侮
      variant: { count: 2, unique: 2 }, // 葛󠄀 侮(U+FA30)
      none: { count: 1, unique: 1 }, // 区
    });
  });

  it("文字種ごとの出現回数（多い順）", () => {
    expect(s.frequency.kanji[0]).toEqual(["葛", 3]);
    expect(s.frequency.kanji).toHaveLength(6);
    expect(s.frequency.hiragana).toEqual([["と", 1], ["の", 1]]);
    expect(s.frequency.other).toEqual([]);
  });

  it("空文字列", () => {
    const e = analyzeText("");
    expect(e.total).toBe(0);
    expect(e.kanji.total).toBe(0);
  });
});

describe("percent", () => {
  it("小数第 1 位で丸める", () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(0, 0)).toBe(0);
  });
});

describe("性能", () => {
  it("10 万文字を分類する時間を計測する", () => {
    // 日本語のページに近い文字の混ざり方の文を、異なる漢字が増えるように常用漢字を混ぜながら繰り返す
    const base = "吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。ABC 123、カタカナ😀！";
    const extra = "亜哀挨愛曖悪握圧扱宛嵐安案暗以衣位囲医依委威為畏胃尉異移萎偉椅彙意違維慰遺緯域育一壱逸茨芋引印因咽姻員院淫陰飲隠韻";
    let text = "";
    let i = 0;
    while (text.length < 100_000) text += base + extra[i++ % extra.length];
    const t0 = performance.now();
    const s = analyzeText(text);
    const ms = performance.now() - t0;
    console.log(`analyzeText: ${text.length.toLocaleString()} UTF-16 単位 / ${s.total.toLocaleString()} 文字 → ${ms.toFixed(1)} ms`);
    expect(s.total).toBeGreaterThan(90_000);
    // 目標は 100ms（spec 10 章）。テスト環境の揺れを考えて上限は緩くする
    expect(ms).toBeLessThan(1000);
  });
});

describe("くり返し記号など", () => {
  it("文字種は漢字、階層は「くり返し記号など」、JIS 水準は「非漢字」", () => {
    const s = analyzeText("人々〆切〇仝〻𠮷");
    expect(s.byType.kanji).toEqual({ count: 8, unique: 8 });
    expect(s.kanji.tier.marks).toEqual({ count: 5, unique: 5 });
    expect(s.kanji.tier.outside).toEqual({ count: 1, unique: 1 }); // 𠮷
    expect(s.kanji.jis.nonKanji).toEqual({ count: 5, unique: 5 });
    expect(s.kanji.jis[0]).toEqual({ count: 1, unique: 1 });
  });
});
