// 異体字の候補カード（spec 8.2）。サイドパネルと異体字ポップアップの両方で使う。
// カードをクリックすると、その字形をクリップボードにコピーする（spec 8.3）。

import { useEffect, useRef, useState } from "preact/hooks";
import { GLYPH_FONT_FAMILY, type GlyphStyle } from "@/src/core/font-style";
import { codePointsOf, glyphTextOf, type VariantCandidate, type VariantSet } from "@/src/core/variants";
import { ensureGlyphs } from "@/src/shared/glyph-font";
import { copyText } from "@/src/shared/clipboard";
import "./variant-cards.css";

const TOAST_MS = 2000;

function badges(set: VariantSet): string[] {
  const list: string[] = [];
  if (set.grade > 0) list.push(`教育 ${set.grade}年`);
  else if (set.joyo) list.push("常用");
  else list.push("常用外");
  list.push(set.jis > 0 ? `JIS 第${set.jis}水準` : "JIS 外");
  return list;
}

export function VariantCards({ set, style }: { set: VariantSet; style: GlyphStyle }) {
  const [font, setFont] = useState<"loading" | "ok" | "failed">("loading");
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const glyphText = glyphTextOf(set);
  useEffect(() => {
    let alive = true;
    setFont("loading");
    ensureGlyphs(style, glyphText).then((ok) => alive && setFont(ok ? "ok" : "failed"));
    return () => {
      alive = false;
    };
  }, [style, glyphText]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (c: VariantCandidate) => {
    const ok = await copyText(c.copyText);
    setToast({ ok, text: ok ? `${c.copyText}（${c.codePoints}）をコピーしました` : "コピーできませんでした" });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  };

  return (
    <div class="variants" role="group" aria-label={`「${set.source}」の字形の候補`} data-testid="variants" data-base={set.base}>
      <div class="variants-head">
        <span class="variants-title">「{set.source}」の字形</span>
        {badges(set).map((b) => (
          <span class="badge" key={b}>
            {b}
          </span>
        ))}
      </div>
      {font === "failed" && <p class="variants-note" role="status">字形を読み込めませんでした。コードポイントと CID だけを表示しています。</p>}
      <ul class="variant-cards">
        {set.candidates.map((c) => (
          <li key={c.vs}>
            <button
              class={`variant-card ${c.kind}${c.selected ? " selected" : ""}`}
              onClick={() => copy(c)}
              title={`クリックで ${c.codePoints} をコピー`}
              aria-label={`${c.kind === "rep" ? "代表字" : "異体字"} ${c.codePoints}、CID ${c.cid}${c.standalone ? `、単独 ${codePointsOf(c.standalone)}` : ""}${
                c.selected ? "、選んだ字" : ""
              }、ページに ${c.pageCount} 回。クリックでコピー`}
              data-testid="variant-card"
              data-kind={c.kind}
              data-copy={c.codePoints}
            >
              <span class={`vglyph${font === "loading" ? " loading" : ""}`} style={{ fontFamily: `"${GLYPH_FONT_FAMILY[style]}"` }}>
                {font === "failed" ? "—" : c.glyph}
              </span>
              <span class="vkind">{c.kind === "rep" ? "代表字" : "異体字"}</span>
              <span class="vcp">{c.codePoints}</span>
              <span class="vmeta">
                CID+{c.cid}
                {c.standalone && ` ・ 単独 ${codePointsOf(c.standalone)}`}
              </span>
              <span class="vuse">
                {c.selected && <span class="vsel">選んだ字</span>}
                {c.pageCount > 0 ? `ページに ${c.pageCount.toLocaleString("ja-JP")} 回` : "ページにない"}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p class="variants-note">クリックでコピー。代表字は基底字だけ、異体字は IVS シーケンスでコピーします。</p>
      {toast && (
        <div class={`toast${toast.ok ? "" : " failed"}`} role="status" data-testid="toast">
          {toast.text}
        </div>
      )}
    </div>
  );
}
