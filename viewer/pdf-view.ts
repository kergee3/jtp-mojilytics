// PDF の表示の選び方（docs/viewer-page-view.md 3.6・3.9）。テキスト表示とページ表示のどちらで開くかを覚え、
// ページ表示の拡大率を決める

import { storedChoice } from "./view-choice";
import { rotatedSize } from "./pdf-text-layer";
import type { PdfBox } from "@/src/core/pdf-text";

export type PdfViewMode = "page" | "text";

/** 選んだ表示を覚える（何も覚えていないときはページ表示。利用者と決めた。docs/viewer-page-view.md 10 章の Q1） */
const choice = storedChoice<PdfViewMode>("mojilytics-viewer-pdf-view", "pdfView", ["page", "text"], "page");
export const loadPdfViewMode = (): PdfViewMode => choice.load();
export const savePdfViewMode = (mode: PdfViewMode) => choice.apply(mode, true);

/** PDF の 1pt を CSS の何ピクセルで表示するか（拡大率 100%。Chrome の PDF ビューアーの 100% と同じ） */
export const CSS_PER_PT = 96 / 72;

/** 拡大率の段階（%。Chrome の PDF ビューアーと同じ） */
export const ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
export const MIN_ZOOM = 25;
export const MAX_ZOOM = 500;

/** 拡大の決め方: 幅に合わせる・ページに合わせる・拡大率（%） */
export type Zoom = { fit: "width" | "page" } | { percent: number };

/** ページを並べた領域の左右・上下の余白（px。style.css の .pv-pages と同じ） */
export const PAGE_MARGIN = 16;

/**
 * 拡大率（%）。幅に合わせるときは、いちばん幅の広いページが画面の幅に入る大きさ。ページに合わせるときは、さらに
 * いちばん高いページが、ツールバーの下の高さに入る大きさ
 */
export function zoomPercent(zoom: Zoom, boxes: { box: PdfBox; rotate: number }[], rotation: number, area: { width: number; height: number }): number {
  if ("percent" in zoom) return zoom.percent;
  let w = 0;
  let h = 0;
  for (const p of boxes) {
    const [pw, ph] = rotatedSize(p.box, (p.rotate + rotation) % 360);
    w = Math.max(w, pw);
    h = Math.max(h, ph);
  }
  if (!w || !h) return 100;
  let scale = (area.width - PAGE_MARGIN * 2) / w;
  if (zoom.fit === "page") scale = Math.min(scale, (area.height - PAGE_MARGIN * 2) / h);
  return clampZoom((scale / CSS_PER_PT) * 100);
}

export const clampZoom = (percent: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, percent));

/** 「+」「−」の次の段階 */
export function stepZoom(percent: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOM_STEPS.find((s) => s > percent + 0.5) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((s) => s < percent - 0.5) ?? MIN_ZOOM;
}

/** ホイールの 1 目盛りと見なす動き（px）。これより小さい動きはタッチパッドのピンチ（細かく続く） */
const WHEEL_NOTCH = 40;

/**
 * Ctrl + ホイールの後の拡大率。マウスのホイールは 1 目盛りで「+」「−」と同じ段階だけ変え、ピンチは動きに比例してなめらかに変える。
 * delta は下（縮小）が正（px）
 */
export function wheelZoom(percent: number, delta: number): number {
  if (!delta) return percent;
  if (Math.abs(delta) >= WHEEL_NOTCH) return stepZoom(percent, delta < 0 ? 1 : -1);
  return clampZoom(percent * Math.exp(-delta / 100));
}

/** サイドバーの幅（px。style.css の .pdf-sidebar と同じ） */
export const SIDEBAR_WIDTH = 200;

/** 拡大率の入力（「150」「150%」、全角の数字も）。数でなければ null */
export function parseZoom(input: string): number | null {
  const n = Number.parseFloat(input.normalize("NFKC").replace(/[%％\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? clampZoom(n) : null;
}
