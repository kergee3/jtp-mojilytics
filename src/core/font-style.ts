// body の font-family から、字形表示に使う書体（明朝系 / ゴシック系）を決める（spec 8.4）。

export type GlyphStyle = "serif" | "sans";

export const GLYPH_FONT_FAMILY: Record<GlyphStyle, string> = {
  serif: "Noto Serif JP",
  sans: "Noto Sans JP",
};

const SERIF_GENERIC = new Set(["serif"]);
const SANS_GENERIC = new Set(["sans-serif", "system-ui", "ui-sans-serif", "-apple-system", "blinkmacsystemfont"]);
const SERIF_NAMES = /mincho|明朝|ming|song|宋|times|georgia|garamond|palatino|century|cambria/i;
const SANS_NAMES = /gothic|ゴシック|sans|kaku|角|meiryo|メイリオ|arial|helvetica|verdana|segoe|roboto|tahoma/i;

/** font-family の値をフォント名の配列に分解する（引用符を外し、前後の空白を除く） */
export function parseFontFamily(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim().replace(/^(["'])(.*)\1$/, "$2").trim())
    .filter((s) => s.length > 0);
}

/** 1 つのフォント名を判定する。判定できなければ null */
export function classifyFontName(name: string): GlyphStyle | null {
  const lower = name.toLowerCase();
  if (SERIF_GENERIC.has(lower)) return "serif";
  if (SANS_GENERIC.has(lower)) return "sans";
  // 「Sans Serif」は名前に Serif を含むがゴシック系。ゴシック系の判定を先に行う
  if (SANS_NAMES.test(name)) return "sans";
  if (/serif/i.test(name) || SERIF_NAMES.test(name)) return "serif";
  return null;
}

/** 先頭から見て最初に判定できたフォントで決める。どれも判定できなければゴシック系 */
export function detectGlyphStyle(fontFamily: string): GlyphStyle {
  for (const name of parseFontFamily(fontFamily)) {
    const style = classifyFontName(name);
    if (style) return style;
  }
  return "sans";
}
