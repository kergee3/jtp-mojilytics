import { describe, expect, it } from "vitest";
import { charTypeOf, type CharType } from "@/src/core/char-type";
import { graphemes } from "@/src/core/segment";

const cases: [CharType, string[]][] = [
  ["hiragana", ["あ", "ゑ", "ゝ", "ゟ", "が", "が"]],
  ["katakana", ["ア", "ヶ", "ㇰ", "ｱ", "ー", "ｰ", "ﾞ", "ｶﾞ", "ヿ"]],
  ["kanji", ["漢", "𠮷", "﨑", "侮", "々", "〆", "〇", "〻", "葛\u{E0100}"]],
  ["digit", ["0", "9", "０", "٣"]],
  ["latin", ["a", "Z", "é", "é", "Ａ", "ß"]],
  ["symbol", ["。", "、", "「", "」", "・", "〜", "①", "Ⅻ", "©", "®", "゛", "゠", "+", "$", "〃", "☀"]],
  ["emoji", ["😀", "👨‍👩‍👧", "🇯🇵", "1️⃣", "©️", "☀️", "👍🏽", "⌚"]],
  ["other", ["α", "Я", "한", "ก", ""]],
  ["space", [" ", "\n", "\t", "　", " ", "​", "­", "﻿"]],
];

describe("charTypeOf", () => {
  for (const [type, samples] of cases) {
    it.each(samples)(`%s → ${type}`, (s) => {
      expect([...graphemes(s)].length, "1 つの書記素クラスタであること").toBe(1);
      expect(charTypeOf(s)).toBe(type);
    });
  }

  it("数字単独は絵文字ではない（キーキャップのときだけ絵文字）", () => {
    expect(charTypeOf("1")).toBe("digit");
    expect(charTypeOf("#")).toBe("symbol");
    expect(charTypeOf("#️⃣")).toBe("emoji");
  });
});
