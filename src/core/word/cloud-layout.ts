// ワードクラウドの配置（spec 17 章）。DOM に依存しない（文字の幅を測る関数を外から渡す）ので、単体テストできる。
//
// 領域は幅 width × 高さ height（サイドパネルで見えている高さ。幅の 0.5〜1.5 倍に収める）。
// 文字の大きさは回数の平方根に応じて、最も少ない語から最も多い語まで 4 倍の幅で決める。その全体の倍率は、
// 語の外接矩形の面積の合計が領域の面積の FILL になるように求める（広い領域ほど大きく描き、領域を埋める）。
// 最も少ない語は 12px より小さくせず、最も多い語は幅の 1/8 より大きくしない。置けない語が出たら、倍率を少しずつ下げて置き直す（2.0.0 で変えた。
// wordlytics 1.0.0 は、最も多い語を幅の 1/10（48px まで）、最も少ない語を 12px に固め、高さを幅の 1.5 倍にしていた）。
// 大きい語から順に、領域の中心から外へ回るらせん（領域の縦横比に合わせた楕円）の上で、
// ほかの語の外接矩形と重ならない最初の位置に置く。乱数を使わないので、同じ入力ならいつも同じ配置になる。置けなかった語は省く。
// 置いた語の上下で切り詰めて、領域より大きく低くなったら、語を大きくして置き直す（2.2.0。パネルの下が空かないように）。

export interface CloudItem {
  text: string;
  count: number;
}

export interface CloudOptions {
  /** 領域の幅（px） */
  width: number;
  /** 領域の高さ（px）。幅の MIN_REGION_RATIO〜REGION_RATIO 倍に収める。既定は幅の REGION_RATIO 倍 */
  height?: number;
  /** text を fontSize（px）で描いたときの幅（px） */
  measure: (text: string, fontSize: number) => number;
  /** 最も少ない語と最も多い語の文字の大きさ。両方を渡すと、領域に合わせずにこの大きさで置く */
  minFont?: number;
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
  /** 使った文字の大きさ（最も少ない語と最も多い語。語がなければ 0） */
  minFont: number;
  maxFont: number;
}

/** 最も少ない語の文字の大きさ（px） */
export const MIN_FONT = 12;
/** 語の高さ（文字の大きさに対する比） */
const LINE_HEIGHT = 1.1;
/** 語と語の間の余白（px。外接矩形の上下左右に足す） */
const GAP = 2;
/** 領域の端の余白（px） */
const EDGE = 4;
/** 領域の高さの上限と下限（幅に対する比） */
export const REGION_RATIO = 1.5;
export const MIN_REGION_RATIO = 0.5;
/** 最も多い語と最も少ない語の文字の大きさの比 */
export const FONT_RATIO = 4;
/** 最も多い語の文字の大きさの下限（px。狭い領域でも、最も多い語は目立たせる） */
const MIN_MAX_FONT = 20;
/** 語の外接矩形（語の間の余白を含む）の面積の合計を、領域の面積のこの割合にする */
export const FILL = 0.6;
/** 最も多い語の文字の大きさの上限（幅に対する比。語が少ないときに大きくなりすぎないように） */
export const MAX_FONT_SHARE = 1 / 8;
/** 置けない語が出たときに、倍率を下げて置き直す回数と、1 回に下げる比 */
const RETRIES = 8;
const SHRINK = 0.9;
/**
 * 切り詰めた高さが領域の GROW_BELOW より低いときに、倍率を上げて置き直す回数と、1 回に上げる比の上限
 * （置けない語が出た倍率があれば、その倍率との中間までにする）
 */
const GROW_RETRIES = 4;
const GROW_BELOW = 0.97;
const GROW_MAX = 1.15;
/** 語を大きくして置き直すときの、最も多い語と最も少ない語の文字の大きさの比の下限 */
export const GROW_FONT_RATIO = 2.5;
/** らせんの輪の間隔と、らせんの上で次の位置を試すまでの道のり（px） */
const RING = 3;
const STEP = 2;
/** 重なりの判定に使う格子の大きさ（px） */
const CELL = 32;

/**
 * 倍率 k での、最も少ない語と最も多い語の文字の大きさ（px）。k = 1 で 12px と 48px。
 * 最も少ない語は MIN_FONT より、最も多い語は MIN_MAX_FONT より小さくしない
 */
export function fontRange(k: number): [number, number] {
  const min = Math.max(MIN_FONT, Math.round(MIN_FONT * k));
  return [min, Math.max(min, MIN_MAX_FONT, Math.round(MIN_FONT * FONT_RATIO * k))];
}

/** 倍率の下限（最も多い語が MIN_MAX_FONT になる倍率。これより下げても大きさは変わらない） */
const MIN_SCALE = MIN_MAX_FONT / (MIN_FONT * FONT_RATIO);

/** 領域の高さ: 渡した高さを、幅の MIN_REGION_RATIO〜REGION_RATIO 倍に収める */
export function regionHeight(width: number, height: number | undefined): number {
  if (height === undefined) return Math.floor(width * REGION_RATIO);
  return Math.floor(Math.min(width * REGION_RATIO, Math.max(width * MIN_REGION_RATIO, height)));
}

/**
 * 回数から文字の大きさを決める。回数の平方根を、最も少ない語で minFont、最も多い語で maxFont になるよう直線で写し、整数の px にする
 * （大きさの種類が少ないほど、ブラウザーが字を描く準備が少なくて済む）。すべて同じ回数なら、minFont と maxFont の中間にする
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
    const size = Math.round((minFont + maxFont) / 2);
    return counts.map(() => size);
  }
  return counts.map((c) => Math.round(minFont + ((Math.sqrt(c) - lo) / (hi - lo)) * (maxFont - minFont)));
}

/**
 * らせん（r = RING / 2π × θ）の上の、道のり STEP ごとの点（中心からのずれ）。領域 W × H の縦横比に合わせた楕円にし
 * （横に √(W/H) 倍、縦に √(H/W) 倍）、領域の角に届くまで続ける。どの語も同じ点の列をたどるので、領域ごとに 1 回だけ作る
 */
function spiralPoints(W: number, H: number): { dx: Float64Array; dy: Float64Array } {
  const ringPerRad = RING / (2 * Math.PI);
  const ax = Math.sqrt(W / H);
  const ay = Math.sqrt(H / W);
  const maxRadius = Math.sqrt((W * H) / 2) + RING;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let theta = 0; ; ) {
    const r = ringPerRad * theta;
    if (r > maxRadius) break;
    xs.push(r * Math.cos(theta) * ax);
    ys.push(r * Math.sin(theta) * ay);
    theta += Math.min(0.5, STEP / Math.max(r, 1));
  }
  return { dx: Float64Array.from(xs), dy: Float64Array.from(ys) };
}

let spiralCache: { key: string; points: ReturnType<typeof spiralPoints> } | null = null;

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
  const H = regionHeight(W, options.height);
  const counts = items.map((it) => it.count);
  if (options.minFont !== undefined && options.maxFont !== undefined)
    return place(items, options.measure, W, H, options.minFont, Math.max(options.minFont, options.maxFont), counts);

  // 語の面積の合計が領域の FILL になる倍率を、二分法で求める（面積は倍率とともに増える）
  const target = FILL * W * H;
  const inner = W - 2 * EDGE;
  const areaAt = (k: number) => {
    const [min, max] = fontRange(k);
    const sizes = fontSizes(counts, min, max);
    let sum = 0;
    for (let i = 0; i < items.length; i++) {
      const size = sizes[i]!;
      sum += (Math.min(inner, options.measure(items[i]!.text, size)) + 2 * GAP) * (size * LINE_HEIGHT + 2 * GAP);
    }
    return sum;
  };
  // 倍率の上限: 最も多い語が幅の MAX_FONT_SHARE になる倍率（語が少なく、領域を埋めきれないときはここで止める）
  const maxScale = Math.max(MIN_SCALE, (W * MAX_FONT_SHARE) / (MIN_FONT * FONT_RATIO));
  let k = MIN_SCALE;
  if (areaAt(maxScale) <= target) k = maxScale;
  else if (areaAt(k) < target) {
    let lo = k;
    let hi = maxScale;
    for (let n = 0; n < 20; n++) {
      const mid = (lo + hi) / 2;
      if (areaAt(mid) < target) lo = mid;
      else hi = mid;
    }
    k = lo;
  }
  // 置けない語が出たら、倍率を下げて置き直す。置けない語が最も少ない配置（同じなら大きい方）を使う
  let best: CloudLayout | null = null;
  let bestScale = k;
  /** 置けない語が出た倍率のうち、最も小さいもの（これより大きくすると、また置けない語が出る） */
  let failedScale = Infinity;
  for (let n = 0; n <= RETRIES; n++) {
    const [min, max] = fontRange(k);
    const layout = place(items, options.measure, W, H, min, max, counts);
    if (!best || layout.skipped.length < best.skipped.length) {
      best = layout;
      bestScale = k;
    }
    if (layout.skipped.length === 0 || k <= MIN_SCALE) break;
    failedScale = k;
    k = Math.max(MIN_SCALE, k * SHRINK);
  }
  // 置いた語の上下で切り詰めると、らせんの上下の端まで語が届かないので、領域より低くなる（パネルの下が空く）。
  // すべて置けていて、領域の GROW_BELOW より低ければ、語を大きくして置き直し、領域の高さに近づける（置けない語が出ない範囲で）。
  // 最も多い語が幅の MAX_FONT_SHARE に達していれば、ほかの語だけを大きくする（最も多い語と最も少ない語の比は GROW_FONT_RATIO まで）
  const maxCap = Math.max(MIN_MAX_FONT, Math.round(W * MAX_FONT_SHARE));
  /** 置けない語が出た拡大の比（今の配置の大きさに対する比） */
  let failed = failedScale / bestScale;
  for (let n = 0; n < GROW_RETRIES && best!.skipped.length === 0 && best!.height < H * GROW_BELOW; n++) {
    let f = Math.min(GROW_MAX, H / best!.height);
    if (failed < Infinity) f = Math.min(f, (1 + failed) / 2);
    if (f < 1.01) break;
    const max = Math.min(Math.max(best!.maxFont, maxCap), Math.round(best!.maxFont * f));
    const min = Math.max(best!.minFont, Math.min(Math.round(best!.minFont * f), Math.floor(max / GROW_FONT_RATIO)));
    if (min <= best!.minFont && max <= best!.maxFont) break;
    const layout = place(items, options.measure, W, H, min, max, counts);
    // 置けない語が出たか、語が大きくなっても低くなった（並びが変わって詰まった）なら、もっと小さい比で試す
    if (layout.skipped.length > 0 || layout.height < best!.height) failed = f;
    else {
      best = layout;
      failed /= f;
    }
  }
  // 最も小さくしても置けない語が残り、領域が高さの上限より低ければ、上限の高さで置き直す（見えている高さを超えてもよい）
  const tallest = regionHeight(W, undefined);
  if (best!.skipped.length > 0 && H < tallest) {
    const [min, max] = fontRange(k);
    const layout = place(items, options.measure, W, tallest, min, max, counts);
    if (layout.skipped.length < best!.skipped.length) best = layout;
  }
  return best!;
}

/** 決めた大きさの範囲で、語を領域 W × H に置く */
function place(
  items: readonly CloudItem[],
  measure: CloudOptions["measure"],
  W: number,
  H: number,
  minFont: number,
  maxFont: number,
  counts: readonly number[],
): CloudLayout {
  const sizes = fontSizes(counts, minFont, maxFont);
  // 大きい語から置く（同じ大きさなら入力の順）
  const order = items.map((_, i) => i).sort((a, b) => sizes[b]! - sizes[a]! || a - b);

  const index = new RectIndex(W, H, items.length);
  const placed: PlacedWord[] = [];
  const skipped: number[] = [];
  const center = W / 2;
  const middle = H / 2;
  const key = `${W}x${H}`;
  if (spiralCache?.key !== key) spiralCache = { key, points: spiralPoints(Math.max(W, 1), Math.max(H, 1)) };
  const { dx, dy } = spiralCache.points;
  const nPoints = dx.length;
  const inner = W - 2 * EDGE;
  // 置いた語は増えるだけなので、ある語がらせんの k 番目の点より前に置けなかったなら、それ以上の大きさの語もそこには置けない。
  // 調べた語の大きさ（半分の幅と高さ）と、置いた点の番号（置けなかった語は Infinity）を覚えておき、らせんを途中からたどる
  const reached: [number, number, number][] = [];

  for (const i of order) {
    const text = items[i]!.text;
    let fontSize = sizes[i]!;
    let w = measure(text, fontSize);
    // 長い語が領域に収まらなければ、収まる大きさまで小さくする（minFont より小さくはしない）
    if (w + 2 * GAP > inner && w > 0) {
      fontSize = Math.max(minFont, Math.floor(fontSize * ((inner - 2 * GAP) / w)));
      w = measure(text, fontSize);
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
  if (placed.length === 0) return { words: [], skipped, width: W, height: 0, minFont: 0, maxFont: 0 };
  // 置いた語の上下に合わせて切り詰める（空いた帯を描かない）
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of placed) {
    top = Math.min(top, p.y - p.height / 2);
    bottom = Math.max(bottom, p.y + p.height / 2);
  }
  const shift = top - EDGE;
  const words = placed.map((p) => ({ ...p, y: round2(p.y - shift), x: round2(p.x) }));
  return { words, skipped, width: W, height: Math.ceil(bottom - top + 2 * EDGE), minFont, maxFont };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
