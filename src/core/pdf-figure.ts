// PDF の図の見分け（spec 3.6。2.2.0 から）。ページに貼られた画像（pdf.js の描画命令から取り出した置き場所）から、
// ビューアーが本文の間に描く図を決める。図の中の文字は画像の一部なので、テキストには何も足さない（数は変わらない）。
// pdf.js にも拡張機能の API にも依存しない純粋な関数にする（src/core/pdf-text.ts が使う）。
//
// 1. まとめる: 接するか重なる画像は 1 つの図にする（1 枚の絵を帯に切って貼った PDF がある）
// 2. 外す: 小さな画像（アイコン・箇条書きの印）、ページのほとんどを覆う画像（背景・スキャンしたページ）、
//    多くのページの同じ位置にある画像（ロゴ・飾り）
// 図形（線・塗り）で描いた図は見分けない（表のセルの色付けと分けられない。図の中の文字は本文の行になる）

import type { PdfBox, PdfPageText } from "./pdf-text";

/** 接しているとみなす隙間（pt） */
const TOUCH = 2;
/** これより短い辺のある図は外す（pt。アイコン・箇条書きの印） */
const MIN_SIDE = 24;
/** ページの面積に対する、図の面積の下限（これより小さい図は外す） */
const MIN_AREA_SHARE = 0.01;
/** 幅も高さもページのこの割合以上を覆う図は外す（背景・スキャンしたページ） */
const BACKGROUND_SHARE = 0.8;
/** 同じ位置の図がこの割合以上のページにあれば外す（ロゴ・飾り）。3 ページ未満の PDF では見ない */
const REPEAT_PAGE_SHARE = 0.4;
const REPEAT_MIN_PAGES = 3;
/** これより画像の多いページでは図を探さない（細かい画像を敷き詰めたページ。まとめる手間が数の 2 乗で増える） */
const MAX_IMAGES = 1000;

/** ページごとの図（PDF の座標の外枠。上から並べ、横に並んだ図は左から） */
export function findFigures(pages: PdfPageText[]): PdfBox[][] {
  const candidates = pages.map((page) => {
    const images = page.images ?? [];
    if (images.length > MAX_IMAGES) return [];
    const [vx0, vy0, vx1, vy1] = page.view;
    const width = vx1 - vx0;
    const height = vy1 - vy0;
    const covers = ([x0, y0, x1, y1]: PdfBox) => x1 - x0 >= width * BACKGROUND_SHARE && y1 - y0 >= height * BACKGROUND_SHARE;
    // 背景は、まとめる前に外す（ページの図をみな背景にまとめてしまう）。まとめてページを覆ったもの（帯に切ったスキャン）も外す
    return merge(images.filter((b) => !covers(b))).filter((b) => {
      const w = b[2] - b[0];
      const h = b[3] - b[1];
      return w >= MIN_SIDE && h >= MIN_SIDE && w * h >= width * height * MIN_AREA_SHARE && !covers(b);
    });
  });
  const repeated = new Set<string>();
  if (pages.length >= REPEAT_MIN_PAGES) {
    const counts = new Map<string, number>();
    for (const boxes of candidates) for (const key of new Set(boxes.map(keyOf))) counts.set(key, (counts.get(key) ?? 0) + 1);
    for (const [key, n] of counts) if (n >= pages.length * REPEAT_PAGE_SHARE) repeated.add(key);
  }
  return candidates.map((boxes) => boxes.filter((b) => !repeated.has(keyOf(b))).sort(byReadingOrder));
}

/** 上から順。上下が半分以上重なる図（横に並んだ図）は左から */
function byReadingOrder(a: PdfBox, b: PdfBox): number {
  const overlap = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (overlap * 2 >= Math.min(a[3] - a[1], b[3] - b[1])) return a[0] - b[0];
  return b[3] - a[3];
}

/** 同じ位置の図とみなすための鍵（2pt ごとに丸める） */
const keyOf = (b: PdfBox) => b.map((v) => Math.round(v / 2)).join(",");

/** 接するか重なる外枠をまとめる（まとめた外枠がほかの外枠に接するようになれば、それもまとめる） */
function merge(boxes: PdfBox[]): PdfBox[] {
  const out: PdfBox[] = boxes.filter(([x0, y0, x1, y1]) => x1 > x0 && y1 > y0).map((b) => [...b]);
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]!;
        const b = out[j]!;
        if (b[0] > a[2] + TOUCH || a[0] > b[2] + TOUCH || b[1] > a[3] + TOUCH || a[1] > b[3] + TOUCH) continue;
        out[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
        out.splice(j, 1);
        changed = true;
        j = i;
      }
    }
  }
  return out;
}
