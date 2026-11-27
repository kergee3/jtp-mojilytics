// Google Fonts から、表示する文字だけを含むサブセットを読み込む（spec 8.4）。
// text= を付けないと配信ファイルに異体字セレクタが含まれず、IVS の字形が表示されない。

import { GLYPH_FONT_FAMILY, type GlyphStyle } from "@/src/core/font-style";

const loaded = new Map<GlyphStyle, Set<string>>(); // 書体ごとに取得済みのコードポイント

/** text に含まれる文字（VS を含む）のうち、まだ取得していないものを読み込む */
export async function ensureGlyphs(style: GlyphStyle, text: string): Promise<boolean> {
  const done = loaded.get(style) ?? new Set<string>();
  loaded.set(style, done);
  const missing = [...new Set(text)].filter((c) => !done.has(c));
  const family = GLYPH_FONT_FAMILY[style];
  if (missing.length > 0) {
    const url =
      "https://fonts.googleapis.com/css2?family=" +
      encodeURIComponent(family).replace(/%20/g, "+") +
      "&text=" +
      encodeURIComponent(missing.join(""));
    const ok = await new Promise<boolean>((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = url;
      link.onload = () => resolve(true);
      link.onerror = () => resolve(false);
      document.head.append(link);
    });
    if (!ok) return false;
    missing.forEach((c) => done.add(c));
  }
  try {
    const faces = await document.fonts.load(`32px "${family}"`, text);
    return faces.length > 0;
  } catch {
    return false;
  }
}
