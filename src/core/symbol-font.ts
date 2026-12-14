// 記号フォント（Symbol・Wingdings）の字を、見た目の近い普通の字にする（viewer-spec 4.4・4.7、spec 3.6）。
// Word と、Word から作った PDF は、箇条書きの記号などを記号フォントの私用領域の字（U+F0B7・U+F09F など）で持つ。
// そのまま表示すると別の字か豆腐になり、mojilytics も私用領域の字として数えるので、普通の字にする。
// ビューアーの Word の文書（viewer/loaders/docx-format.ts）と、PDF の取り出し（src/shared/pdf-read.ts）が使う。

/** 記号フォントの字の表（フォントの名前ごと。字の番号 0x00〜0xFF → 普通の字）。どの字も BMP の 1 字（UTF-16 の長さを変えない） */
const SYMBOL_FONT_CHARS: Record<string, Record<number, string>> = {
  symbol: { 0xb7: "•", 0xa8: "♦", 0xa7: "♣", 0xa9: "♥", 0xaa: "♠", 0x2d: "−", 0xae: "→", 0xac: "←", 0xd7: "·", 0xb0: "°", 0xb4: "×" },
  wingdings: {
    0x6c: "●",
    0x6e: "■",
    0x6f: "□",
    0x71: "❑",
    0x75: "◆",
    0x76: "❖",
    0x77: "⬥",
    0xa7: "▪",
    0xa8: "◻",
    0x9f: "•",
    0xd8: "➢",
    0xe0: "→",
    0xe8: "➔",
    0xf0: "⇨",
    0xfb: "✗",
    0xfc: "✓",
    0xfe: "☑",
    0x4a: "☺",
    0x46: "☞",
    0xa1: "○",
    0xa4: "◉",
  },
  "wingdings 2": { 0x97: "●", 0x98: "○", 0xa2: "■", 0xa3: "□", 0x50: "✓", 0x4f: "✗", 0x52: "☑", 0x54: "☒" },
  "wingdings 3": { 0x7d: "▶", 0x75: "▶", 0x84: "▶", 0xc6: "➝", 0x67: "▶" },
};

/** 記号フォントの私用領域の字（U+F000〜U+F0FF） */
export const SYMBOL_PUA = /[-]/u;

export const isSymbolFont = (font: string | undefined) => !!font && font.trim().toLowerCase() in SYMBOL_FONT_CHARS;

/**
 * 記号フォントの字を普通の字にする（Word の文書）。私用領域（U+F000〜U+F0FF）の字と、記号フォントで書いた ASCII の字が対象。
 * 分からない字は「•」。記号フォントでなければ、私用領域の字だけを Symbol の字として置き換える
 */
export function symbolText(text: string, font: string | undefined): string {
  const table = SYMBOL_FONT_CHARS[(font ?? "").trim().toLowerCase()];
  if (!table) return text.replace(/[-]/gu, (c) => SYMBOL_FONT_CHARS.symbol![c.charCodeAt(0) - 0xf000] ?? "•");
  return [...text]
    .map((c) => {
      let code = c.codePointAt(0)!;
      if (code >= 0xf000 && code <= 0xf0ff) code -= 0xf000;
      if (code > 0xff) return c;
      return table[code] ?? (code <= 0x20 ? c : "•");
    })
    .join("");
}

/**
 * PDF のフォントの PostScript の名前（「MBACEF+Wingdings-Regular」「SymbolMT」「Wingdings3」など）から、記号フォントの名前。
 * 部分のフォントの印（6 文字と +）と、書体・形式の付け足しを除いて見る。記号フォントでなければ undefined
 */
export function pdfSymbolFont(name: string | undefined): string | undefined {
  const base = (name ?? "").replace(/^[A-Z]{6}\+/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (base.startsWith("wingdings3")) return "wingdings 3";
  if (base.startsWith("wingdings2")) return "wingdings 2";
  if (base.startsWith("wingdings")) return "wingdings";
  if (base.startsWith("symbol")) return "symbol";
  return undefined;
}

/**
 * PDF の文字の、記号フォントの私用領域の字（U+F000〜U+F0FF）を普通の字にする。字の数（UTF-16 の長さ）は変えない。
 * ほかの字はそのまま（PDF の文字の対応表で Unicode になった字は正しいとみなす。Symbol の「(」「+」なども ASCII の位置にある）
 */
export function pdfSymbolText(text: string, fontName: string | undefined): string {
  if (!SYMBOL_PUA.test(text)) return text;
  const font = pdfSymbolFont(fontName);
  return text.replace(/[-]/gu, (c) => symbolText(c, font));
}
