// 書記素クラスタの文字種を判定する（spec 4.2）。

/** 集計の対象になる文字種（表示順） */
export const CHAR_TYPES = ["hiragana", "katakana", "kanji", "symbol", "digit", "latin", "emoji", "other"] as const;
export type CountedCharType = (typeof CHAR_TYPES)[number];
/** "space" は空白・制御文字で、総文字数に含めない */
export type CharType = CountedCharType | "space";

export const CHAR_TYPE_LABELS: Record<CharType, string> = {
  hiragana: "ひらがな",
  katakana: "カタカナ",
  kanji: "漢字",
  symbol: "記号",
  digit: "数字",
  latin: "英字",
  emoji: "絵文字",
  other: "その他",
  space: "空白・制御",
};

const RE_SPACE = /^[\p{White_Space}\p{Cc}\p{Cf}]/u;
const RE_EMOJI = /^\p{RGI_Emoji}$/v;
const RE_HAN = /^\p{Script=Han}/u;
const RE_HIRAGANA = /^\p{Script=Hiragana}/u;
const RE_KATAKANA = /^\p{Script=Katakana}/u;
const RE_DIGIT = /^\p{Nd}/u;
const RE_LATIN = /^(?=\p{Script=Latin})\p{L}/u;
const RE_SYMBOL = /^[\p{P}\p{S}\p{No}\p{Nl}]/u;

/** Script=Common だが漢字として数える文字: 〆（U+3006） */
const KANJI_COMMON = new Set([0x3006]);
/** Script=Common だがカタカナとして数える文字: ー（U+30FC）、ｰ（U+FF70）、ﾞ（U+FF9E）、ﾟ（U+FF9F） */
const KATAKANA_COMMON = new Set([0x30fc, 0xff70, 0xff9e, 0xff9f]);

/** 書記素クラスタ g の文字種。判定は先頭のコードポイントで行う（絵文字だけはクラスタ全体で判定） */
export function charTypeOf(g: string): CharType {
  const cp = g.codePointAt(0);
  if (cp === undefined || RE_SPACE.test(g)) return "space";
  // 単独の BMP 文字で U+2000 未満なら絵文字ではない（© ® や数字は VS16 などが付いたときだけ絵文字）
  if ((g.length > 1 || cp >= 0x2000) && RE_EMOJI.test(g)) return "emoji";
  if (RE_HAN.test(g) || KANJI_COMMON.has(cp)) return "kanji";
  if (RE_HIRAGANA.test(g)) return "hiragana";
  if (RE_KATAKANA.test(g) || KATAKANA_COMMON.has(cp)) return "katakana";
  if (RE_DIGIT.test(g)) return "digit";
  if (RE_LATIN.test(g)) return "latin";
  if (RE_SYMBOL.test(g)) return "symbol";
  return "other";
}
