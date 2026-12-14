// 文字でないファイル（画像・音声・動画・圧縮ファイル・Office の文書など）を見分ける（docs/viewer-spec.md 4.1）。
// ビューアーは PDF でないファイルを文字として開くので、見分けずに開くと字がすべて化ける
// （ビューアーの図を別のビューアーのウィンドウにドラッグすると、図の PNG がドロップされる）

/** 文字でないファイルの種類。image は画像 */
export type BinaryKind = "image" | "other";

export const BINARY_MESSAGES: Record<BinaryKind, string> = {
  image: "画像のファイルは開けません。開けるのはテキスト・Markdown・PDF・Word（.docx）のファイルです。",
  other: "このファイルは文字のファイルではないため、開けません。開けるのはテキスト・Markdown・PDF・Word（.docx）のファイルです。",
};

/**
 * 先頭のバイト列（at の位置から。null はどの値でもよい）と種類。文字だけの短い印（MP3 の「ID3」・WAV の「RIFF」など）は、同じ字で始まる文章があるので使わない
 * （そうしたファイルも、制御文字の割合で見分ける）
 */
const SIGNATURES: [at: number, bytes: (number | null)[], kind: BinaryKind][] = [
  [0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image"], // PNG
  [0, [0xff, 0xd8, 0xff], "image"], // JPEG
  [0, [0x47, 0x49, 0x46, 0x38, null, 0x61], "image"], // GIF87a・GIF89a
  [0, [0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50], "image"], // RIFF....WEBP
  [0, [0x49, 0x49, 0x2a, 0x00], "image"], // TIFF（リトルエンディアン）
  [0, [0x4d, 0x4d, 0x00, 0x2a], "image"], // TIFF（ビッグエンディアン）
  [0, [0x00, 0x00, 0x01, 0x00], "image"], // ICO
  [4, [0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], "image"], // ftypavif
  [4, [0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], "image"], // ftypheic
  [4, [0x66, 0x74, 0x79, 0x70], "other"], // ftyp（MP4・MOV など）
  [0, [0x50, 0x4b, 0x03, 0x04], "other"], // ZIP（xlsx・pptx も。Word の文書（docx）は、ここより前に見分けて開く）
  [0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], "other"], // 古い Office の文書（doc・xls・ppt）
  [0, [0x1f, 0x8b], "other"], // gzip
  [0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], "other"], // 7z
  [0, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07], "other"], // RAR
  [0, [0x1a, 0x45, 0xdf, 0xa3], "other"], // WebM・MKV
];

/** 先頭のどれだけを見て、制御文字の割合を数えるか */
const SAMPLE = 8192;
/** 制御文字（改行・タブなどを除く）がこの割合を超えたら、文字のファイルではない（圧縮したデータは、でたらめなバイト列と同じく 10% ほど） */
const CONTROL_RATIO = 0.05;

/**
 * 文字でないファイルなら種類、文字のファイル（か分からない）なら null。MIME タイプ（image/・audio/・video/。SVG は文字）、
 * 先頭のバイト列、制御文字の割合で決める。BOM のない UTF-16 の文字（ASCII の字の上か下のバイトが 0）は制御文字に数えない
 */
export function binaryKind(bytes: Uint8Array, mimeType = ""): BinaryKind | null {
  if (mimeType.startsWith("image/") && mimeType !== "image/svg+xml") return "image";
  if (mimeType.startsWith("audio/") || mimeType.startsWith("video/")) return "other";
  for (const [at, sig, kind] of SIGNATURES) {
    if (bytes.length >= at + sig.length && sig.every((b, i) => b === null || bytes[at + i] === b)) return kind;
  }
  const n = Math.min(bytes.length, SAMPLE);
  if (!n) return null;
  let control = 0;
  const zeros = [0, 0];
  for (let i = 0; i < n; i++) {
    const b = bytes[i]!;
    if (b === 0) zeros[i % 2]!++;
    else if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c && b !== 0x1b) control++;
  }
  // 0 のバイトが偶数か奇数の位置だけにあれば、BOM のない UTF-16 の文字とみなす
  const utf16 = (zeros[0] === 0) !== (zeros[1] === 0);
  return (control + (utf16 ? 0 : zeros[0]! + zeros[1]!)) / n > CONTROL_RATIO ? "other" : null;
}
