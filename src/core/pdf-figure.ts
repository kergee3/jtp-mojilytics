// PDF の図の見分け（spec 3.6。2.2.0 から）。ページに貼られた画像（pdf.js の描画命令から取り出した置き場所）から、
// ビューアーが本文の間に描く図を決める。図の中の文字は画像の一部なので、テキストには何も足さない（数は変わらない）。
// pdf.js にも拡張機能の API にも依存しない純粋な関数にする（src/core/pdf-text.ts が使う）。
//
// 1. まとめる: 接するか重なる画像は 1 つの図にする（1 枚の絵を帯に切って貼った PDF がある）
// 2. 外す: 小さな画像（アイコン・箇条書きの印）、ページのほとんどを覆う画像（背景・スキャンしたページ）、
//    多くのページの同じ位置にある画像（ロゴ・飾り）
//
// 線で描いた図（findDrawnFigures）: 罫線のように縦横の線を組んだ図（工程表・ガントチャートなど）は、表を見分けるのと同じ線分の
// まとまりから見分ける。表と違って、格子のマスの多くが空で、矢印などの線が格子を細かく分ける。図の中の文字は PDF の文字なので、
// テキストに残し、ビューアーは図の上に透明な文字として重ねる（数は変わらない）。
// 横に置いた図（findTurnedFigures）: 4 分の 1 回しの字（横向きに置いた構成図など）は、まわりの描いた形・画像とまとめて 1 つの図にする。
// 回した字は本文の行として読めない（字の向きと行の向きが合わない）ので、図の中の文字として、字の向きで行を組み立てる（src/core/pdf-text.ts）。
// 塗りだけで描いた図（線のない棒グラフ・色の付いた四角を並べた図）は見分けない（表のセルの色付けと分けられない。図の中の文字は本文の行になる）

import { groupsOf, MAX_RULES, mergeLines, positions } from "./pdf-table";
import type { PdfBox, PdfPageText, PdfRule, PdfTextItem } from "./pdf-text";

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

/** 線で描いた図とみなす外枠の辺の下限（pt。1 インチ） */
const DRAWN_MIN_SIDE = 72;
/** 線で描いた図の、ページの面積に対する面積の下限 */
const DRAWN_MIN_AREA_SHARE = 0.03;
/** 線で描いた図の外枠の内側に要る、縦線と横線の位置の数（それぞれ） */
const DRAWN_MIN_INNER = 2;
/** 同じ位置とみなす線のずれ（pt。表と同じ） */
const DRAWN_TOL = 2;
/**
 * 線で描いた図の中の文字の広さ（かけらの外枠の面積の和）の、図の面積に対する上限と、かけらの平均の字の数の上限。
 * 文字の多いもの（文章を入れた枠の多い表）は本文として読む。文部科学省の CBT の仕様書案の工程表は 0.08・4 字、
 * 学習指導要領解説の付録の教科等横断の表（括弧の枠が格子を細かく分ける）は 0.21〜0.32・22〜26 字
 */
const DRAWN_MAX_TEXT_SHARE = 0.15;
const DRAWN_MAX_TEXT_LENGTH = 12;
/** 図の行の区切りとみなす横線の長さ（外枠の幅に対する比） */
const BAND_SHARE = 0.9;

/** 線で描いた図。box は線の外枠。bands は、図を行に分ける横線（外枠の幅のほとんどにわたる線。外枠の上下の線を除く）の y（上から） */
export interface DrawnFigure {
  box: PdfBox;
  bands: number[];
}

/**
 * 線で描いた図の外枠（PDF の座標。線の外枠）。交わるか接する線分のまとまりのうち、次をすべて満たすもの
 * - 外枠の縦横が 1 インチ以上で、ページの 3% 以上の広さ（見出しの飾り線・小さな枠を外す）
 * - 外枠の内側に、縦線と横線がそれぞれ 2 か所以上ある（本文を囲むだけの枠を外す）
 * - 表と重ならない（avoid。見分けた表の外枠）
 * - 線の位置で組んだ格子のマスのうち、文字（points。かけらの中心）のあるマスが半分未満（表は半分以上。src/core/pdf-table.ts の isTable）
 * - 文字が 1 つ以上ある（文字のない図は、本文に何も出ないので見分けない）
 * - 文字が少ない: 文字の外枠の面積の和が図の 15% 未満で、かけらの平均の字の数が 12 以下（文章を入れた表は本文として読む）
 *
 * texts は、かけらの外枠（box）・中心（center）・字の数（length）
 */
export function findDrawnFigures(
  rules: PdfRule[],
  view: PdfBox,
  avoid: PdfBox[],
  texts: { box: PdfBox; center: [number, number]; length: number }[],
): DrawnFigure[] {
  if (!texts.length || rules.length > MAX_RULES) return [];
  const pageArea = (view[2] - view[0]) * (view[3] - view[1]);
  const out: DrawnFigure[] = [];
  for (const group of groupsOf(rules)) {
    const box: PdfBox = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of group) {
      const [x0, x1, y0, y1] = r.horizontal ? [r.from, r.to, r.at, r.at] : [r.at, r.at, r.from, r.to];
      box[0] = Math.min(box[0], x0);
      box[1] = Math.min(box[1], y0);
      box[2] = Math.max(box[2], x1);
      box[3] = Math.max(box[3], y1);
    }
    const w = box[2] - box[0];
    const h = box[3] - box[1];
    if (w < DRAWN_MIN_SIDE || h < DRAWN_MIN_SIDE || w * h < pageArea * DRAWN_MIN_AREA_SHARE) continue;
    if (avoid.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
    const xs = edges(positions(group.filter((r) => !r.horizontal)), box[0], box[2]);
    const ys = edges(positions(group.filter((r) => r.horizontal)), box[1], box[3]);
    if (xs.length - 2 < DRAWN_MIN_INNER || ys.length - 2 < DRAWN_MIN_INNER) continue;
    const inside = texts.filter(({ center: [x, y] }) => x > box[0] && x < box[2] && y > box[1] && y < box[3]);
    if (!inside.length) continue;
    const marks = new Set(inside.map(({ center: [x, y] }) => `${xs.findLastIndex((v) => v <= x)},${ys.findLastIndex((v) => v <= y)}`));
    if (marks.size * 2 >= (xs.length - 1) * (ys.length - 1)) continue;
    const ink = inside.reduce((sum, t) => sum + (t.box[2] - t.box[0]) * (t.box[3] - t.box[1]), 0);
    const chars = inside.reduce((sum, t) => sum + t.length, 0);
    if (ink >= w * h * DRAWN_MAX_TEXT_SHARE || chars > inside.length * DRAWN_MAX_TEXT_LENGTH) continue;
    // セルごとに辺を描く PDF（Chrome の印刷など）では、続く線分をつないでから長さを見る
    const long = mergeLines(group).filter((r) => r.horizontal && r.to - r.from >= w * BAND_SHARE);
    const bands = edges(positions(long), box[1], box[3]).slice(1, -1).reverse();
    out.push({ box, bands });
  }
  return out;
}

/** 線の位置に外枠の両端を入れ、外枠の端に近い位置を除いた並び（小さい順。両端を含む） */
function edges(at: number[], from: number, to: number): number[] {
  return [from, ...at.filter((v) => v > from + DRAWN_TOL && v < to - DRAWN_TOL), to];
}

/** 横に置いた図とみなすのに要る、回した字の断片の数 */
const TURNED_MIN_ITEMS = 3;
/** 回した字の断片どうしを同じ図にまとめる間（pt） */
const TURNED_GAP = 12;
/** 字の基準線から上端までの高さ（字の大きさに対する比。下端は残り） */
const TURNED_ASCENT = 0.88;

/** 字の向きで見た外枠（x0・y0・x1・y1。断片の基準線の左端を原点にした、字の向きの座標）を、ページの座標の外枠にする */
export function turnedBoxOf(it: PdfTextItem, local: PdfBox = [0, -it.height * (1 - TURNED_ASCENT), it.width, it.height * TURNED_ASCENT]): PdfBox {
  const corners = [
    turnPoint(local[0], local[1], it.turn ?? 0),
    turnPoint(local[2], local[1], it.turn ?? 0),
    turnPoint(local[0], local[3], it.turn ?? 0),
    turnPoint(local[2], local[3], it.turn ?? 0),
  ];
  const xs = corners.map((p) => it.x + p[0]);
  const ys = corners.map((p) => it.y + p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** 点を反時計回りに turn 度（0・90・180・270）回す */
export function turnPoint(x: number, y: number, turn: number): [number, number] {
  switch (turn) {
    case 90:
      return [-y, x];
    case 180:
      return [-x, -y];
    case 270:
      return [y, -x];
    default:
      return [x, y];
  }
}

/**
 * 横に置いた図の外枠（PDF の座標）。4 分の 1 回しの字（turn）の断片の外枠を、間が 12pt までのものでまとめ、
 * 接するか重なる描いた形（shapes）・画像を足していく（足した形に接する形も足す）。次をすべて満たすものを図にする
 * - 回した字（空白を除く）の断片が 3 つ以上ある（余白に回して置いた 1 行の印などを外す）
 * - 縦横が 1 インチ以上で、ページの 3% 以上の広さ
 * ページのほとんどを覆う形・画像（背景・ページの枠）は足さない。skip が真の断片（読めないフォント）は見ない
 */
export function findTurnedFigures(page: PdfPageText, skip: (it: PdfTextItem) => boolean): PdfBox[] {
  const turned = page.items.filter((it) => it.turn && it.str.trim() && !skip(it));
  if (turned.length < TURNED_MIN_ITEMS) return [];
  const [vx0, vy0, vx1, vy1] = page.view;
  const width = vx1 - vx0;
  const height = vy1 - vy0;
  const covers = ([x0, y0, x1, y1]: PdfBox) => x1 - x0 >= width * BACKGROUND_SHARE && y1 - y0 >= height * BACKGROUND_SHARE;
  const near = (a: PdfBox, b: PdfBox, gap: number) => !(b[0] > a[2] + gap || a[0] > b[2] + gap || b[1] > a[3] + gap || a[1] > b[3] + gap);
  const union = (a: PdfBox, b: PdfBox): PdfBox => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const clusters: { box: PdfBox; items: number }[] = turned.map((it) => ({ box: turnedBoxOf(it), items: 1 }));
  let extras = [...(page.shapes ?? []), ...(page.images ?? [])].filter((b) => b[2] > b[0] || b[3] > b[1]).filter((b) => !covers(b));
  if (extras.length > MAX_IMAGES * 5) extras = [];
  for (let changed = true; changed; ) {
    changed = false;
    // まとまりどうし（回した字の間）
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        if (!near(clusters[i]!.box, clusters[j]!.box, TURNED_GAP)) continue;
        clusters[i] = { box: union(clusters[i]!.box, clusters[j]!.box), items: clusters[i]!.items + clusters[j]!.items };
        clusters.splice(j, 1);
        changed = true;
        j = i;
      }
    }
    // 接する形・画像
    extras = extras.filter((b) => {
      const c = clusters.find((c) => near(c.box, b, TOUCH));
      if (!c) return true;
      c.box = union(c.box, b);
      changed = true;
      return false;
    });
  }
  return clusters
    .filter(({ box, items }) => {
      const w = box[2] - box[0];
      const h = box[3] - box[1];
      return items >= TURNED_MIN_ITEMS && w >= DRAWN_MIN_SIDE && h >= DRAWN_MIN_SIDE && w * h >= width * height * DRAWN_MIN_AREA_SHARE;
    })
    .map(({ box }) => [Math.max(vx0, box[0]), Math.max(vy0, box[1]), Math.min(vx1, box[2]), Math.min(vy1, box[3])] as PdfBox);
}
