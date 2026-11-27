// 字形表示テスト（開発用）。Google Fonts を text= 付きで読み込み、代表字と異体字が描き分けられるか確認する。

import { useEffect, useState } from "preact/hooks";
import { GLYPH_FONT_FAMILY, type GlyphStyle } from "@/src/core/font-style";
import { ensureGlyphs } from "@/src/shared/glyph-font";

/** [基底字, VS の番号, 説明]（spec 5.2 の例） */
const SAMPLES: [string, number | null, string][] = [
  ["葛", null, "葛 U+845B（代表字）"],
  ["葛", 0, "葛 + U+E0100（異体字）"],
  ["辻", null, "辻 U+8FBB（代表字）"],
  ["辻", 0, "辻 + U+E0100（異体字）"],
  ["父", null, "父 U+7236（代表字）"],
  ["父", 1, "父 + U+E0101（異体字）"],
];
const sampleText = ([base, vs]: (typeof SAMPLES)[number]) => (vs === null ? base : base + String.fromCodePoint(0xe0100 + vs));

export function GlyphTest({ style }: { style: GlyphStyle }) {
  const [status, setStatus] = useState<"loading" | "ok" | "failed">("loading");
  useEffect(() => {
    setStatus("loading");
    ensureGlyphs(style, SAMPLES.map(sampleText).join("")).then((ok) => setStatus(ok ? "ok" : "failed"));
  }, [style]);

  return (
    <details class="glyph-test">
      <summary>字形表示テスト（開発用）</summary>
      <p class="note">
        {GLYPH_FONT_FAMILY[style]} を text= 付きで読み込んでいます：
        {status === "loading" ? "読み込み中…" : status === "ok" ? "読み込み完了" : "読み込みに失敗しました"}
      </p>
      <ul class="glyphs" style={{ fontFamily: `"${GLYPH_FONT_FAMILY[style]}"` }}>
        {SAMPLES.map((s) => (
          <li key={s[2]}>
            <span class="glyph">{sampleText(s)}</span>
            <span class="label">{s[2]}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
