// Word の文書（.docx）の、DOM に依存しない部品（docs/viewer-spec.md 4.7。単体テストの対象）。
// 形式の見分け（名前・MIME タイプ・先頭のバイト列）、段落番号・脚注の番号の書式、記号フォントの字の置き換え

/** Word の文書（Office Open XML）として開く拡張子。マクロ付き・テンプレートも同じ形（マクロは無視する） */
const WORD_EXTENSIONS = [".docx", ".docm", ".dotx", ".dotm"];
/** 古い Word の文書の拡張子（開けない） */
const LEGACY_WORD_EXTENSIONS = [".doc", ".dot"];

const WORD_MIME_TYPES = [
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  "application/vnd.ms-word.document.macroenabled.12",
  "application/vnd.ms-word.template.macroenabled.12",
];
const LEGACY_WORD_MIME_TYPES = ["application/msword"];

const hasExtension = (name: string, extensions: string[]) => extensions.some((ext) => name.toLowerCase().endsWith(ext));

/** ZIP（docx・xlsx・pptx も）の先頭 */
export const isZipBytes = (bytes: Uint8Array) => [0x50, 0x4b, 0x03, 0x04].every((b, i) => bytes[i] === b);
/** 古い Office の文書の入れ物（OLE。doc・xls・ppt と、パスワード付きの docx） */
export const isOleBytes = (bytes: Uint8Array) => [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((b, i) => bytes[i] === b);

export const DOCX_MESSAGES = {
  legacy: "古い Word の文書（.doc）は開けません。Word で開き、Word の文書（.docx）として保存し直してから開いてください。",
  encrypted: "パスワード付きの Word の文書は開けません。Word でパスワードを外して保存し直してから開いてください。",
  broken: "Word の文書を読み込めませんでした（ファイルが壊れているか、Word の文書ではありません）。",
} as const;

/**
 * Word の文書として開くか。docx は名前か MIME タイプが Word で中身が ZIP のもの。zip は名前で分からない ZIP（中を見て決める）。
 * legacy・encrypted・broken は開けないもの（DOCX_MESSAGES）。null は Word の文書ではない
 */
export function wordFormat(name: string, mimeType: string, bytes: Uint8Array): "docx" | "zip" | keyof typeof DOCX_MESSAGES | null {
  const word = hasExtension(name, WORD_EXTENSIONS) || WORD_MIME_TYPES.includes(mimeType.toLowerCase());
  const legacy = hasExtension(name, LEGACY_WORD_EXTENSIONS) || LEGACY_WORD_MIME_TYPES.includes(mimeType.toLowerCase());
  if (isZipBytes(bytes)) return word ? "docx" : "zip";
  if (isOleBytes(bytes)) return word ? "encrypted" : legacy ? "legacy" : null;
  return word ? "broken" : null;
}

const ROMAN: [number, string][] = [
  [1000, "M"],
  [900, "CM"],
  [500, "D"],
  [400, "CD"],
  [100, "C"],
  [90, "XC"],
  [50, "L"],
  [40, "XL"],
  [10, "X"],
  [9, "IX"],
  [5, "V"],
  [4, "IV"],
  [1, "I"],
];

function roman(n: number): string {
  let s = "";
  for (const [value, letters] of ROMAN) {
    while (n >= value) {
      s += letters;
      n -= value;
    }
  }
  return s;
}

/** A〜Z の次は AA・BB…（Word と同じく、同じ字を重ねる） */
const letter = (n: number) => String.fromCharCode(65 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);

const KANJI_DIGITS = "〇一二三四五六七八九";

/** 一・十・百・千の位（1〜9999）。one は位の前の「一」を書くか（「一千」ではなく「千」） */
function kanjiUnder10000(n: number, digits: string, units: string[], one: boolean[]): string {
  let s = "";
  [1000, 100, 10, 1].forEach((place, i) => {
    const d = Math.floor(n / place) % 10;
    if (!d) return;
    s += (d === 1 && place > 1 && !one[i] ? "" : digits[d]!) + units[i]!;
  });
  return s;
}

/** 漢数字（十・百・千・万。japaneseCounting・chineseCounting） */
function kanjiCounting(n: number): string {
  if (n === 0) return "〇";
  const units = ["千", "百", "十", ""];
  const one = [false, false, false, true];
  const parts: string[] = [];
  for (const [value, unit] of [
    [1e8, "億"],
    [1e4, "万"],
    [1, ""],
  ] as const) {
    const chunk = Math.floor(n / value) % 1e4;
    if (chunk) parts.push(kanjiUnder10000(chunk, KANJI_DIGITS, units, value > 1 ? [true, false, false, true] : one) + unit);
  }
  return parts.join("");
}

/** 大字（壱・弐・参・拾。japaneseLegal） */
function kanjiLegal(n: number): string {
  if (n === 0) return "零";
  const digits = "〇壱弐参四伍六七八九";
  const units = ["阡", "百", "拾", ""];
  const parts: string[] = [];
  for (const [value, unit] of [
    [1e4, "萬"],
    [1, ""],
  ] as const) {
    const chunk = Math.floor(n / value) % 1e4;
    if (chunk) parts.push(kanjiUnder10000(chunk, digits, units, [true, true, true, true]) + unit);
  }
  return parts.join("");
}

/** 数字を 1 字ずつ漢字にする（ideographDigital・japaneseDigitalTenThousand。10 → 一〇） */
const kanjiDigits = (n: number) => [...String(n)].map((d) => KANJI_DIGITS[Number(d)]).join("");

const toFullWidth = (s: string) => s.replace(/[0-9]/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0));

const AIUEO = "アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン";
const AIUEO_HALF = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜｦﾝ";
const IROHA = "イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセス";
const IROHA_HALF = "ｲﾛﾊﾆﾎﾍﾄﾁﾘﾇﾙｦﾜｶﾖﾀﾚｿﾂﾈﾅﾗﾑｳｲﾉｵｸﾔﾏｹﾌｺｴﾃｱｻｷﾕﾒﾐｼｴﾋﾓｾｽ";
const TRADITIONAL = "甲乙丙丁戊己庚辛壬癸";
const ZODIAC = "子丑寅卯辰巳午未申酉戌亥";

/** 並びの n 番目（1 から。並びを超えたら初めに戻る） */
const cycle = (chars: string, n: number) => {
  const list = [...chars];
  return list[(n - 1) % list.length]!;
};

/** 囲み数字（①〜⑳・⑴〜⒇・⒈〜⒛）。範囲を超えたら数字 */
const enclosed = (first: number, n: number, max = 20) => (n >= 1 && n <= max ? String.fromCodePoint(first + n - 1) : String(n));

/**
 * 段落番号・脚注の番号を、Word の番号の書式（w:numFmt）で書く。分からない書式は数字（decimal）にする。
 * bullet と none は番号を使わない（空。箇条書きの記号は番号の文字列 w:lvlText のまま）
 */
export function formatNumber(n: number, format: string): string {
  switch (format) {
    case "decimal":
      return String(n);
    case "decimalZero":
      return n < 10 ? `0${n}` : String(n);
    case "decimalFullWidth":
    case "decimalFullWidth2":
      return toFullWidth(String(n));
    case "decimalHalfWidth":
      return String(n);
    case "upperRoman":
      return roman(n);
    case "lowerRoman":
      return roman(n).toLowerCase();
    case "upperLetter":
      return letter(n);
    case "lowerLetter":
      return letter(n).toLowerCase();
    case "ordinal": {
      const tens = n % 100;
      const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
      return `${n}${suffix}`;
    }
    case "decimalEnclosedCircle":
    case "decimalEnclosedCircleChinese":
    case "ideographEnclosedCircle":
      return enclosed(0x2460, n);
    case "decimalEnclosedParen":
      return enclosed(0x2474, n);
    case "decimalEnclosedFullstop":
      return enclosed(0x2488, n);
    case "japaneseCounting":
    case "chineseCounting":
    case "chineseCountingThousand":
    case "taiwaneseCounting":
    case "taiwaneseCountingThousand":
      return kanjiCounting(n);
    case "japaneseLegal":
      return kanjiLegal(n);
    case "ideographDigital":
    case "japaneseDigitalTenThousand":
    case "taiwaneseDigital":
      return kanjiDigits(n);
    case "aiueo":
      return cycle(AIUEO_HALF, n);
    case "aiueoFullWidth":
      return cycle(AIUEO, n);
    case "iroha":
      return cycle(IROHA_HALF, n);
    case "irohaFullWidth":
      return cycle(IROHA, n);
    case "ideographTraditional":
      return cycle(TRADITIONAL, n);
    case "ideographZodiac":
      return cycle(ZODIAC, n);
    case "bullet":
    case "none":
      return "";
    default:
      return String(n);
  }
}

/**
 * 段落番号の文字列（w:lvlText の %1〜%9 を、各段階の番号で置き換える）。counters は段階ごとの今の番号、formats は段階ごとの書式。
 * legal（w:isLgl）なら、上の段階の番号も数字で書く
 */
export function numberLabel(text: string, counters: readonly number[], formats: readonly string[], legal = false): string {
  return text.replace(/%([1-9])/g, (_, d: string) => {
    const i = Number(d) - 1;
    const n = counters[i] ?? 1;
    return formatNumber(n, legal && i < counters.length - 1 ? "decimal" : (formats[i] ?? "decimal"));
  });
}

/**
 * 記号フォント（Symbol・Wingdings）の字。Word は箇条書きの記号などを、記号フォントの私用領域の字（U+F0B7 など）で持つ。
 * そのまま表示すると別の字（か豆腐）になり、mojilytics も私用領域の字として数えるので、見た目の近い普通の字にする
 */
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

export const isSymbolFont = (font: string | undefined) => !!font && font.trim().toLowerCase() in SYMBOL_FONT_CHARS;

/**
 * 記号フォントの字を普通の字にする。私用領域（U+F000〜U+F0FF）の字と、記号フォントで書いた ASCII の字が対象。分からない字は「•」。
 * 記号フォントでなければ、私用領域の字だけを Symbol の字として置き換える
 */
export function symbolText(text: string, font: string | undefined): string {
  const table = SYMBOL_FONT_CHARS[(font ?? "").trim().toLowerCase()];
  if (!table) return text.replace(/[-]/g, (c) => SYMBOL_FONT_CHARS.symbol![c.charCodeAt(0) - 0xf000] ?? "•");
  return [...text]
    .map((c) => {
      let code = c.codePointAt(0)!;
      if (code >= 0xf000 && code <= 0xf0ff) code -= 0xf000;
      if (code > 0xff) return c;
      return table[code] ?? (code <= 0x20 ? c : "•");
    })
    .join("");
}

/** 箇条書きの記号（w:lvlText）。記号フォントの字を置き換え、Courier New の「o」（Word の 2 段目の記号）は「○」にする */
export function bulletText(text: string, font: string | undefined): string {
  if ((font ?? "").trim().toLowerCase() === "courier new" && text === "o") return "○";
  return symbolText(text, font);
}
