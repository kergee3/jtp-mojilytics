// ワードクラウドの配置（spec 12 章）。DOM に依存しない（文字の幅を測る関数を外から渡す）ので、単体テストできる。
//
// 文字の大きさは回数の平方根に応じて、最も少ない語を minFont、最も多い語を maxFont にする。
// 大きい語から順に、領域（幅 width、高さ width × 1.5 の縦長の長方形）の中心から外へ回るらせんの上で、
// ほかの語の外接矩形と重ならない最初の位置に置く。サイドパネルは縦長なので、正方形より多くの語を置ける。
// 乱数を使わないので、同じ入力ならいつも同じ配置になる。置けなかった語は省く。

export interface CloudItem {
  text: string;
  count: number;
}

export interface CloudOptions {
  /** 領域の幅（px）。高さは幅の REGION_RATIO 倍 */
  width: number;
  /** text を fontSize（px）で描いたときの幅（px） */
  measure: (text: string, fontSize: number) => number;
  /** 最も少ない語の文字の大きさ（既定 12px） */
  minFont?: number;
  /** 最も多い語の文字の大きさ（既定は cloudMaxFont(width)） */
  maxFont?: number;
}

export interface PlacedWord {
  /** 入力の番号 */
  index: number;
  text: string;
  fontSize: number;
  /** 語の中心（px）。SVG では text-anchor="middle"・dominant-baseline="central" で描く */
  x: number;
  y: number;
  /** 外接矩形の幅と高さ（px。語の間の余白を含まない） */
  width: number;
  height: number;
}

export interface CloudLayout {
  /** 置いた語（入力の順） */
  words: PlacedWord[];
  /** 置けなかった語の番号 */
  skipped: number[];
  width: number;
  /** 描く高さ。置いた語の上下に合わせて領域を切り詰めた高さ（語がなければ 0） */
  height: number;
}

/** 最も少ない語の文字の大きさ（px） */
export const MIN_FONT = 12;
/** 語の高さ（文字の大きさに対する比） */
const LINE_HEIGHT = 1.1;
/** 語と語の間の余白（px。外接矩形の上下左右に足す） */
const GAP = 2;
/** 領域の端の余白（px） */
const EDGE = 4;
/** 領域の高さ（幅に対する比） */
export const REGION_RATIO = 1.5;
/** らせんの輪の間隔と、らせんの上で次の位置を試すまでの道のり（px） */
const RING = 3;
const STEP = 2;
/** 重なりの判定に使う格子の大きさ（px） */
const CELL = 32;

/** 最も多い語の文字の大きさ（px）: 領域の幅の 1/10 を、20〜48px の範囲にしたもの */
export function cloudMaxFont(width: number): number {
  return Math.max(20, Math.min(48, Math.round(width / 10)));
}

/**
 * 回数から文字の大きさを決める。回数の平方根を、最も少ない語で minFont、最も多い語で maxFont になるよう直線で写し、整数の px にする
 * （大きさの種類が少ないほど、ブラウザーが字を描く準備が少なくて済む）。すべて同じ回数なら、minFont と maxFont の中間（24px を上限）にする
 */
export function fontSizes(counts: readonly number[], minFont: number, maxFont: number): number[] {
  if (counts.length === 0) return [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of counts) {
    const s = Math.sqrt(c);
    if (s < lo) lo = s;
    if (s > hi) hi = s;
  }
  if (hi === lo) {
    const size = Math.min(24, Math.round((minFont + maxFont) / 2));
    return counts.map(() => size);
  }
  return counts.map((c) => Math.round(minFont + ((Math.sqrt(c) - lo) / (hi - lo)) * (maxFont - minFont)));
}

/**
 * らせん（r = RING / 2π × θ）の上の、道のり STEP ごとの点（中心からのずれ）。半径 maxRadius まで。
 * どの語も同じ点の列をたどるので、幅ごとに 1 回だけ作る
 */
function spiralPoints(maxRadius: number): { dx: Float64Array; dy: Float64Array } {
  const ringPerRad = RING / (2 * Math.PI);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let theta = 0; ; ) {
    const r = ringPerRad * theta;
    if (r > maxRadius) break;
    xs.push(r * Math.cos(theta));
    ys.push(r * Math.sin(theta));
    theta += Math.min(0.5, STEP / Math.max(r, 1));
  }
  return { dx: Float64Array.from(xs), dy: Float64Array.from(ys) };
}

let spiralCache: { maxRadius: number; points: ReturnType<typeof spiralPoints> } | null = null;

/** 置いた語の外接矩形（余白を含む）を、格子のます目ごとに引けるようにしたもの */
class RectIndex {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  /** x0, y0, x1, y1 の並び（最大 4 × 置く語の数） */
  private rects: Float64Array;
  private count = 0;

  constructor(width: number, height: number, capacity: number) {
    this.cols = Math.ceil(width / CELL) + 1;
    this.rows = Math.ceil(height / CELL) + 1;
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
    this.rects = new Float64Array(Math.max(1, capacity) * 4);
  }

  private col(v: number): number {
    const c = Math.floor(v / CELL);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  private row(v: number): number {
    const r = Math.floor(v / CELL);
    return r < 0 ? 0 : r >= this.rows ? this.rows - 1 : r;
  }

  add(x0: number, y0: number, x1: number, y1: number) {
    const id = this.count++;
    this.rects.set([x0, y0, x1, y1], id * 4);
    const c1 = this.col(x1);
    const r1 = this.row(y1);
    for (let r = this.row(y0); r <= r1; r++) for (let c = this.col(x0); c <= c1; c++) this.cells[r * this.cols + c]!.push(id);
  }

  /** 矩形が置いた語の矩形と重なれば、その番号。重ならなければ -1。hint を先に確かめる（直前に重なった語）。らせんの点ごとに呼ぶので、メモリーを確保しない */
  hit(x0: number, y0: number, x1: number, y1: number, hint: number): number {
    const R = this.rects;
    if (hint >= 0 && x0 < R[hint * 4 + 2]! && R[hint * 4]! < x1 && y0 < R[hint * 4 + 3]! && R[hint * 4 + 1]! < y1) return hint;
    const c0 = this.col(x0);
    const c1 = this.col(x1);
    const r1 = this.row(y1);
    for (let r = this.row(y0); r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const ids = this.cells[r * this.cols + c]!;
        for (let k = 0; k < ids.length; k++) {
          const id = ids[k]!;
          if (x0 < R[id * 4 + 2]! && R[id * 4]! < x1 && y0 < R[id * 4 + 3]! && R[id * 4 + 1]! < y1) return id;
        }
      }
    return -1;
  }
}

/** 語を配置する。items は回数の多い順（一覧の順位の順）を想定するが、順序によらず大きい語から置く */
export function layoutCloud(items: readonly CloudItem[], options: CloudOptions): CloudLayout {
  const W = Math.max(0, Math.floor(options.width));
  const minFont = options.minFont ?? MIN_FONT;
  const maxFont = Math.max(minFont, options.maxFont ?? cloudMaxFont(W));
  const sizes = fontSizes(
    items.map((it) => it.count),
    minFont,
    maxFont,
  );
  // 大きい語から置く（同じ大きさなら入力の順）
  const order = items.map((_, i) => i).sort((a, b) => sizes[b]! - sizes[a]! || a - b);

  const H = Math.floor(W * REGION_RATIO);
  const index = new RectIndex(W, H, items.length);
  const placed: PlacedWord[] = [];
  const skipped: number[] = [];
  const center = W / 2;
  const middle = H / 2;
  // 領域の角まで届いたら、らせんの残りはすべて領域の外
  const maxRadius = Math.hypot(W, H) / 2 + RING;
  if (spiralCache?.maxRadius !== maxRadius) spiralCache = { maxRadius, points: spiralPoints(maxRadius) };
  const { dx, dy } = spiralCache.points;
  const nPoints = dx.length;
  const inner = W - 2 * EDGE;
  // 置いた語は増えるだけなので、ある語がらせんの k 番目の点より前に置けなかったなら、それ以上の大きさの語もそこには置けない。
  // 調べた語の大きさ（半分の幅と高さ）と、置いた点の番号（置けなかった語は Infinity）を覚えておき、らせんを途中からたどる
  const reached: [number, number, number][] = [];

  for (const i of order) {
    const text = items[i]!.text;
    let fontSize = sizes[i]!;
    let w = options.measure(text, fontSize);
    // 長い語が領域に収まらなければ、収まる大きさまで小さくする（minFont より小さくはしない）
    if (w + 2 * GAP > inner && w > 0) {
      fontSize = Math.max(minFont, Math.floor(fontSize * ((inner - 2 * GAP) / w)));
      w = options.measure(text, fontSize);
    }
    const h = fontSize * LINE_HEIGHT;
    const hw = w / 2 + GAP;
    const hh = h / 2 + GAP;
    let start = 2 * hw > inner || 2 * hh > H - 2 * EDGE ? Infinity : 0;
    for (const [rw, rh, rt] of reached) if (rw <= hw && rh <= hh && rt > start) start = rt;
    if (start === Infinity) {
      skipped.push(i);
      continue;
    }
    let found = false;
    let hint = -1;
    for (let k = start; k < nPoints; k++) {
      const x = center + dx[k]!;
      const y = middle + dy[k]!;
      const x0 = x - hw;
      const y0 = y - hh;
      const x1 = x + hw;
      const y1 = y + hh;
      if (x0 >= EDGE && y0 >= EDGE && x1 <= W - EDGE && y1 <= H - EDGE) {
        hint = index.hit(x0, y0, x1, y1, hint);
        if (hint < 0) {
          index.add(x0, y0, x1, y1);
          placed.push({ index: i, text, fontSize, x, y, width: w, height: h });
          reached.push([hw, hh, k]);
          found = true;
          break;
        }
      }
    }
    if (!found) {
      skipped.push(i);
      reached.push([hw, hh, Infinity]);
    }
  }

  placed.sort((a, b) => a.index - b.index);
  skipped.sort((a, b) => a - b);
  if (placed.length === 0) return { words: [], skipped, width: W, height: 0 };
  // 置いた語の上下に合わせて切り詰める（空いた帯を描かない）
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of placed) {
    top = Math.min(top, p.y - p.height / 2);
    bottom = Math.max(bottom, p.y + p.height / 2);
  }
  const shift = top - EDGE;
  const words = placed.map((p) => ({ ...p, y: round2(p.y - shift), x: round2(p.x) }));
  return { words, skipped, width: W, height: Math.ceil(bottom - top + 2 * EDGE) };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
