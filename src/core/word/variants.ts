// 異体字の対応表と異体字セレクタ（spec 4.3.1）。解析の前処理（ja-tokenizer.ts）で使う。
// 対応表は mojilytics の「日本の異体字」の対応表（src/data/ja-variants.json）。代表の字は、まとまりの中の JIS X 0208 の字

import variantsJson from "@/src/data/jp-variants.json";

/** 異体字 → 代表の字（コードポイント単位の文字列） */
export const VARIANTS: ReadonlyMap<string, string> = new Map(Object.entries((variantsJson as { map: Record<string, string> }).map));

/** text の pos にある異体字セレクタ（VS1〜16・VS17〜256）の長さ（なければ 0） */
export function vsLengthAt(text: string, pos: number): number {
  const c = text.charCodeAt(pos);
  if (c >= 0xfe00 && c <= 0xfe0f) return 1;
  if (c === 0xdb40) {
    const d = text.charCodeAt(pos + 1);
    if (d >= 0xdd00 && d <= 0xddef) return 2;
  }
  return 0;
}

/** 異体字セレクタを取り除く */
export function stripVs(s: string): string {
  return s.replace(/[︀-️]|\uDB40[\uDD00-\uDDEF]/g, "");
}
