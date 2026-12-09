// ワードクラウドの配色と、画像に保存する SVG（spec 12 章）。DOM に依存しない。
//
// 配色は 4 つ。どの配色でも、語の色は背景とのコントラスト比を 4.5:1 以上にする（単体テストで確かめる）。
// - colorful（既定）: 白地。8 色を順位の順にくり返して割り当てる
// - night: 濃紺の地。明るい 8 色を順位の順にくり返して割り当てる
// - gradient: 白地。回数が多いほど濃い色（青 → 紫）
// - pos: 白地。品詞ごとの 6 色と、フレーズ・複合語・辞書の用語の 1 色（凡例を出す）

import type { ListMode, Row } from "./aggregate";
import type { CloudLayout } from "./cloud-layout";

export type CloudPalette = "colorful" | "night" | "gradient" | "pos";

/** 配色の選択肢の順と名前 */
export const CLOUD_PALETTES: [CloudPalette, string][] = [
  ["colorful", "カラフル"],
  ["night", "夜空"],
  ["gradient", "グラデーション"],
  ["pos", "品詞"],
];

export const DEFAULT_CLOUD_PALETTE: CloudPalette = "colorful";

/** 配色ごとの背景 */
export const PALETTE_BACKGROUND: Record<CloudPalette, string> = {
  colorful: "#ffffff",
  night: "#1a1d2e",
  gradient: "#ffffff",
  pos: "#ffffff",
};

/** カラフル: 白地で 4.9〜7.0:1。隣の順位の語が似た色にならないよう、暖色と寒色を交互に並べる */
export const COLORFUL = ["#d6004c", "#1d4ed8", "#15803d", "#c2410c", "#7e22ce", "#0e7490", "#be185d", "#a16207"];
/** 夜空: 濃紺の地で 6.1〜16.7:1 */
export const NIGHT = ["#ffd166", "#4cc9f0", "#ff6b8b", "#06d6a0", "#ff9f5a", "#c49bff", "#9be564", "#ffffff"];
/** グラデーション: 最も少ない語の色（白地で 4.7:1）と、最も多い語の色（11.0:1） */
export const GRADIENT_FROM = "#2a74c9";
export const GRADIENT_TO = "#4c1d95";

/** 品詞の配色の区分。unit はフレーズ・複合語・辞書の用語 */
export type ColorGroup = "名詞" | "固有名詞" | "動詞" | "形容詞" | "副詞" | "そのほか" | "unit";

/** 品詞の配色: 白地で 5.4〜7.0:1 */
export const POS_COLORS: Record<ColorGroup, string> = {
  名詞: "#0a5aa0",
  固有名詞: "#b02e2e",
  動詞: "#1d7a35",
  形容詞: "#9a5200",
  副詞: "#7a3fa8",
  そのほか: "#5f6670",
  unit: "#00727c",
};
/** 凡例の順 */
export const GROUP_ORDER: ColorGroup[] = ["名詞", "固有名詞", "動詞", "形容詞", "副詞", "そのほか", "unit"];

export function colorGroup(mode: ListMode, row: Pick<Row, "pos">): ColorGroup {
  if (mode === "phrases" || row.pos === "用語" || row.pos === "複合語") return "unit";
  if (row.pos === "名詞" || row.pos === "固有名詞" || row.pos === "動詞" || row.pos === "形容詞" || row.pos === "副詞") return row.pos;
  return "そのほか";
}

export function groupLabel(mode: ListMode, group: ColorGroup): string {
  return group === "unit" ? (mode === "phrases" ? "フレーズ" : "用語・複合語") : group;
}

function hexRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** 2 色の間の色（t = 0 で a、1 で b。sRGB で直線に混ぜる） */
export function mixColor(a: string, b: string, t: number): string {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  return `#${ca.map((v, i) => Math.round(v + (cb[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** コントラスト比（WCAG 2） */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = hexRgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 行（回数の多い順）ごとの語の色 */
export function wordColors(palette: CloudPalette, mode: ListMode, rows: readonly Pick<Row, "pos" | "count">[]): string[] {
  if (palette === "pos") return rows.map((r) => POS_COLORS[colorGroup(mode, r)]);
  if (palette === "colorful") return rows.map((_, i) => COLORFUL[i % COLORFUL.length]!);
  if (palette === "night") return rows.map((_, i) => NIGHT[i % NIGHT.length]!);
  // グラデーション: 回数の平方根で（文字の大きさと同じ）
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) {
    const s = Math.sqrt(r.count);
    if (s < lo) lo = s;
    if (s > hi) hi = s;
  }
  return rows.map((r) => mixColor(GRADIENT_FROM, GRADIENT_TO, hi === lo ? 0.5 : (Math.sqrt(r.count) - lo) / (hi - lo)));
}

/** XML の文字列・属性値に入れられるようにする */
function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** 画像に保存する SVG（配色の背景、太字。ハイライト・キーボードの位置は描かない）。fills は layout.words と同じ順 */
export function cloudSvgMarkup(layout: CloudLayout, fills: readonly string[], background: string, fontFamily: string): string {
  const texts = layout.words
    .map(
      (w, i) =>
        `<text x="${w.x}" y="${w.y}" font-size="${w.fontSize}" fill="${fills[i]}" text-anchor="middle" dominant-baseline="central">${escapeXml(w.text)}</text>`,
    )
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" ` +
    `font-family="${escapeXml(fontFamily)}" font-weight="bold"><rect width="100%" height="100%" fill="${background}"/>${texts}</svg>`
  );
}
