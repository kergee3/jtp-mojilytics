// 拡張機能のアイコンを作る（spec 9 章）。下の SVG から public/icon/{16,32,48,128}.png を作る。ビューアーも同じ PNG を使う。
// 使い方: npm run icons   （Playwright の Chromium で SVG を描く。E2E テストと同じく npx playwright install chromium が済んでいること）
//
// 絵柄: 「文字」の「じ」。「し」の濁点を、分析を表す丸メガネで描く（2.2.0 で、手描きの元絵から描き直した）。
// - 紺の線、生成り（クリーム）の角丸の台。レンズに薄い青と光の筋（よく見る・調べる）
// - 128px は外側 16px を透明にし、内側 96px に台と絵柄を置く（Chrome ウェブストアのガイドライン）。48px 以下は台を枠いっぱいにする
// - 小さいサイズほど線を太らせる（LINE_SCALE）。32px 以下は、つぶれる細部（光の筋・つる）を省く

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "../../public/icon");

/** サイズごとの線の太さの倍率 */
const LINE_SCALE = { 128: 1, 48: 1.25, 32: 1.55, 16: 2.1 };
/** レンズの枠を太らせる上限（レンズの中を残す） */
const LENS_SCALE_MAX = 1.5;

const INK = "#22395c";
const PLATE = "#fbf3e2";
const PLATE_EDGE = "#e6d6b4";
const LENS = "#d6e8fb";

/** 「し」: 上から下りて、下で右に回り、右上へはね上がる */
const SHI = "M42 30 V70 C42 89 52 98 66 96 C77 94.5 84 88 89 79";

/** n px のアイコンの SVG（座標は 128 の正方形。台は 16〜112） */
export function iconSvg(n) {
  const k = LINE_SCALE[n] ?? 1;
  const lens = 3.4 * Math.min(k, LENS_SCALE_MAX);
  const small = n <= 32;
  const viewBox = n >= 128 ? "0 0 128 128" : "16 16 96 96";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${n}" height="${n}">
  <rect x="16" y="16" width="96" height="96" rx="20" fill="${PLATE}"/>
  <rect x="16.75" y="16.75" width="94.5" height="94.5" rx="19.5" fill="none" stroke="${PLATE_EDGE}" stroke-width="1.5"/>
  <path d="${SHI}" fill="none" stroke="${INK}" stroke-width="${9 * k}" stroke-linecap="round"/>
  <circle cx="65" cy="40" r="10" fill="${LENS}" stroke="${INK}" stroke-width="${lens}"/>
  <circle cx="91" cy="40" r="10" fill="${LENS}" stroke="${INK}" stroke-width="${lens}"/>
  ${small ? "" : `<path d="M59.5 38 A6 6 0 0 1 64 33.5 M85.5 38 A6 6 0 0 1 90 33.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`}
  <path d="M75 39 Q78 36 81 39" fill="none" stroke="${INK}" stroke-width="${3 * k}" stroke-linecap="round"/>
  ${small ? "" : `<path d="M55 38 L51.5 34.5 M101 38 L104.5 34.5" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/>`}
</svg>`;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: "chromium" });
  const page = await browser.newPage();
  for (const n of [16, 32, 48, 128]) {
    // SVG を実寸の canvas に描いて PNG にする（背景は透明）
    const dataUrl = await page.evaluate(
      async ([svg, size]) => {
        const img = new Image();
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        canvas.getContext("2d").drawImage(img, 0, 0, size, size);
        return canvas.toDataURL("image/png");
      },
      [iconSvg(n), n],
    );
    await writeFile(join(OUT, `${n}.png`), Buffer.from(dataUrl.split(",")[1], "base64"));
    console.log(`public/icon/${n}.png`);
  }
  await browser.close();
}

await main();
