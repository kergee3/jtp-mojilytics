// Markdown の相対パスの画像（viewer-spec 4.2）。拡張機能（パネルが手元の Markdown の画像を読んでビューアーに渡す。spec 3.7）と
// ビューアー（画像を表示する）の両方が使う。このファイルは拡張機能の API に依存しない（ビューアーのビルドにも入る）

/** 画像として扱う拡張子 */
export const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;

/** Markdown のファイルの拡張子 */
export const MARKDOWN_FILE = /\.(md|markdown)$/i;

/** スキームで始まる URL（https:・data: など）と、// で始まる URL */
const ABSOLUTE_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** 画像の src（相対パス）を区切りにする。? と # の後を除き、%xx を戻す。区切りは / と \ */
export function srcSegments(src: string): string[] {
  let path = src.replace(/[?#].*$/, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    // %xx が壊れていればそのまま
  }
  return path.split(/[\\/]+/).filter((s) => s !== "" && s !== ".");
}

/** 相対パスの画像の src か（画像の拡張子で終わり、スキームで始まらない） */
export const isImagePath = (src: string) => !ABSOLUTE_URL.test(src.trim()) && IMAGE_EXTENSIONS.test(srcSegments(src).at(-1) ?? "");

/**
 * 同じ画像を指す src を比べるための形（区切りを / にし、%xx を戻し、小文字にする）。Markdown に書いた src と、
 * Markdown を HTML にしたときの src（%xx に直したもの）が同じになる
 */
export const imageKey = (src: string) => srcSegments(src.trim()).join("/").toLowerCase();

/** 渡す画像の数の上限（spec 3.7） */
export const MAX_MARKDOWN_IMAGES = 500;

/** Markdown の画像の書き方（![代替](src "題")・![代替](<src>)） */
const INLINE_IMAGE = /!\[(?:[^\]\\\n]|\\.)*\]\(\s*(?:<([^>\n]+)>|([^\s)]+))/g;
/** 参照の定義（[名前]: src）。画像の拡張子のものだけ使う */
const REFERENCE = /^ {0,3}\[[^\]\n]+\]:[ \t]*(?:<([^>\n]+)>|(\S+))/gm;
/** HTML の画像（<img src="…">） */
const HTML_IMAGE = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

/**
 * Markdown の文字から、相対パスの画像の src を取り出す（書いた順。重ならない）。Markdown として解釈はしない（コードの中の
 * 画像の書き方も拾う）ので、表示しない画像も入ることがある。渡しすぎても、ビューアーは表示する画像にしか使わない
 */
export function relativeImageSrcs(markdown: string): string[] {
  const found = new Map<string, string>();
  for (const re of [INLINE_IMAGE, REFERENCE, HTML_IMAGE]) {
    for (const m of markdown.matchAll(re)) {
      const src = (m[1] ?? m[2] ?? m[3] ?? "").trim();
      if (src && isImagePath(src) && !found.has(imageKey(src))) found.set(imageKey(src), src);
    }
  }
  return [...found.values()].slice(0, MAX_MARKDOWN_IMAGES);
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
};

/** 画像の MIME タイプ（拡張子から。SVG は MIME タイプがないと表示されない） */
export function imageMimeType(src: string): string {
  const ext = /\.([a-z0-9]+)$/i.exec(srcSegments(src).at(-1) ?? "")?.[1]?.toLowerCase();
  return (ext && IMAGE_TYPES[ext]) || "application/octet-stream";
}

/** パソコンの中の Markdown のタブの URL か（file:// で、.md・.markdown で終わる） */
export function isLocalMarkdownUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "file:" && MARKDOWN_FILE.test(u.pathname);
  } catch {
    return false;
  }
}
