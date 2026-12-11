// テキストのファイルの文字コードの判定と変換（docs/viewer-spec.md）。DOM に依存しない（単体テストの対象）。
// BOM があればそれに従う。なければ UTF-8 として厳密に読み（不正なバイト列があれば失敗）、だめなら Shift_JIS・EUC-JP を試す。
// Chrome がパソコンの中の Shift_JIS のファイルを取り違えることがあるので、ビューアーで読み直せるようにする

export type TextEncoding = "utf-8" | "utf-16le" | "utf-16be" | "shift_jis" | "euc-jp";

/** 表示する名前（手動の切り替えの選択肢） */
export const ENCODING_LABELS: Record<TextEncoding, string> = {
  "utf-8": "UTF-8",
  "utf-16le": "UTF-16LE",
  "utf-16be": "UTF-16BE",
  shift_jis: "Shift_JIS",
  "euc-jp": "EUC-JP",
};

export interface DecodedText {
  text: string;
  encoding: TextEncoding;
  /** BOM で決めたか（BOM は text に含めない） */
  bom: boolean;
  /** 指定した文字コードで読めないバイト列があった（U+FFFD に置き換えた） */
  replaced: boolean;
}

const BOMS: [number[], TextEncoding][] = [
  [[0xef, 0xbb, 0xbf], "utf-8"],
  [[0xff, 0xfe], "utf-16le"],
  [[0xfe, 0xff], "utf-16be"],
];

function bomOf(bytes: Uint8Array): TextEncoding | null {
  for (const [bom, encoding] of BOMS) if (bom.every((b, i) => bytes[i] === b)) return encoding;
  return null;
}

/** 厳密に読む。不正なバイト列があれば null */
function strict(bytes: Uint8Array, encoding: TextEncoding): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** 日本語の文章らしさ（かな・よく使う漢字・ASCII の割合）。Shift_JIS と EUC-JP のどちらでも読めたときに比べる */
function japaneseScore(text: string): number {
  let score = 0;
  for (const c of text) {
    if (/[぀-ヿ一-鿿　-〿！-～\s\x20-\x7e]/u.test(c)) score++;
  }
  return text.length ? score / [...text].length : 0;
}

/**
 * 文字コードを判定して読む。encoding を指定すると、その文字コードで読む（読めないバイト列は U+FFFD にする）。
 * BOM があれば、指定がない限り BOM に従う
 */
export function decodeText(bytes: Uint8Array, encoding?: TextEncoding): DecodedText {
  const bom = bomOf(bytes);
  if (encoding) {
    const skip = bom === encoding ? BOMS.find(([, e]) => e === encoding)![0].length : 0;
    const text = new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes.subarray(skip));
    return { text, encoding, bom: skip > 0, replaced: text.includes("�") && strict(bytes.subarray(skip), encoding) === null };
  }
  if (bom) {
    const length = BOMS.find(([, e]) => e === bom)![0].length;
    return { ...decodeText(bytes.subarray(length), bom), bom: true };
  }
  const utf8 = strict(bytes, "utf-8");
  if (utf8 !== null) return { text: utf8, encoding: "utf-8", bom: false, replaced: false };
  const candidates = (["shift_jis", "euc-jp"] as const)
    .map((e) => ({ encoding: e, text: strict(bytes, e) }))
    .filter((c): c is { encoding: "shift_jis" | "euc-jp"; text: string } => c.text !== null);
  if (candidates.length) {
    const best = candidates.reduce((a, b) => (japaneseScore(b.text) > japaneseScore(a.text) ? b : a));
    return { text: best.text, encoding: best.encoding, bom: false, replaced: false };
  }
  // どれでも読めないときは UTF-8 として読み、読めない部分を U+FFFD にする
  return decodeText(bytes, "utf-8");
}
