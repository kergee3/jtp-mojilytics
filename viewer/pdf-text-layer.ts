// ページ表示の文字の層（docs/viewer-page-view.md 3.2）。つないだ行の文字を、元の断片（PdfPlace）ごとに区切り、
// 字ごとにページの上の位置（ページを回転 0・拡大 1 で見た座標。pt。上が 0）を求める。SVG の <tspan> の x・y の並びになる。
// DOM に依存しない（字の幅は measure で受け取る。単体テストの対象）

import type { PdfBox, PdfPlace, PdfTextItem } from "@/src/core/pdf-text";

/** 大きさの分からない断片の字の大きさ（pt。pdf-text.ts と同じ） */
const DEFAULT_SIZE = 10;
/** 字の高さのうち、基準線より上の分（縦書きの字の基準線を、字の上端から求める） */
const ASCENT = 0.88;
/**
 * 字の箱を次の字の位置より少し先まで伸ばす分（字の大きさに対する比）。断片の境目で箱の端がちょうど接すると、端の画素の
 * なめらかにした描き方で、隣り合うハイライトの間に紙の色の細い線が見える
 */
const SEAM = 0.08;

/** 字（コードポイント）の幅を返す。1px の大きさのときの幅（端末のフォント） */
export type Measure = (ch: string) => number;

/** 文字の層の 1 つの <tspan>: 文字と、字ごとの位置。位置がなければ前の字に続けて置く */
export interface LayerSpan {
  text: string;
  /** 字（コードポイント）ごとの基準線の左端 */
  xs?: number[];
  ys?: number[];
  /** 字の大きさ（pt） */
  size?: number;
  /**
   * 字間（pt。負もある）。字の箱（ハイライト・選んだときの色）の幅を、次の字の位置までにする。端末のフォントの字は PDF の字より
   * 細いことが多く、そのままでは同じ語のハイライトの字の間に隙間ができる。字の位置は x の並びで決まるので、位置は動かない
   */
  spacing?: number;
  /** 字の回転（時計回りの度。SVG の rotate） */
  rotate?: number;
}

const isSpace = (s: string) => !/\S/u.test(s);

/**
 * 行（line）を、元の断片ごとの <tspan> に分ける。断片の分からない字は、位置を持たない <tspan> にする。
 * 空白だけの <tspan> は作らず、前（先頭なら後ろ）の <tspan> に入れる。mojilytics は空白だけのテキストノードを数えないので、
 * 分けると前後の語がつながってしまう（テキスト表示と数を合わせる）
 */
export function lineSpans(line: string, places: readonly PdfPlace[] | undefined, box: PdfBox, measure: Measure): LayerSpan[] {
  const parts: { start: number; end: number; item?: PdfTextItem }[] = [];
  let at = 0;
  for (const p of places ?? []) {
    if (p.start > at) parts.push({ start: at, end: p.start });
    parts.push({ start: p.start, end: p.end, item: p.item });
    at = p.end;
  }
  if (at < line.length) parts.push({ start: at, end: line.length });
  // 空白だけの区切りは、前の区切りに入れる（先頭なら次の区切りの前に）
  const merged: { start: number; end: number; item?: PdfTextItem }[] = [];
  for (const part of parts) {
    const last = merged.at(-1);
    if (last && isSpace(line.slice(part.start, part.end))) last.end = part.end;
    else if (last && merged.length === 1 && isSpace(line.slice(last.start, last.end))) merged[0] = { ...part, start: last.start };
    else merged.push(part);
  }
  return joinSpans(
    merged.map((part) => {
      const text = line.slice(part.start, part.end);
      return part.item ? { text, ...placeGlyphs(text, part.item, box, measure) } : { text };
    }),
  );
}

/** 字間の違いを、このくらい（字の大きさに対する比）までなら 1 つの <tspan> にまとめる */
const SPACING_TOLERANCE = 0.15;

/**
 * 続く断片の <tspan> を、字の大きさ・回転が同じで、字間が近ければ 1 つにまとめる（字ごとの位置の並びをつなぐ）。
 * mojilytics の抽出はテキストノードの数にほぼ比例するので、見た目の行・断片ごとに分けると、テキスト表示より何倍も遅くなる。
 * 字間はまとめたうちの大きいほう（ハイライトの箱が次の字に届かない所を作らない）
 */
export function joinSpans(spans: LayerSpan[]): LayerSpan[] {
  const out: LayerSpan[] = [];
  for (const span of spans) {
    const last = out.at(-1);
    const size = span.size ?? 0;
    if (
      last?.xs &&
      span.xs &&
      Math.abs((last.size ?? 0) - size) <= size * 0.02 &&
      (last.rotate ?? 0) === (span.rotate ?? 0) &&
      Math.abs((last.spacing ?? 0) - (span.spacing ?? 0)) <= size * SPACING_TOLERANCE
    ) {
      out[out.length - 1] = {
        ...last,
        text: last.text + span.text,
        xs: [...last.xs, ...span.xs],
        ys: [...last.ys!, ...span.ys!],
        spacing: Math.max(last.spacing ?? 0, span.spacing ?? 0),
      };
    } else out.push(span);
  }
  return out;
}

/**
 * 断片 item から来た文字 text の、字ごとの位置。断片の幅を、字の幅の比（measure）で分ける。text は断片の文字のうち、
 * 組み立てで除いた空白を除き、つなぎで足した空白（断片の後ろ）を足したもの。元の字と突き合わせて位置を決める
 */
export function placeGlyphs(text: string, item: PdfTextItem, box: PdfBox, measure: Measure): Required<Omit<LayerSpan, "text">> {
  const src = [...item.str];
  const chars = [...text];
  const vertical = !!item.vertical;
  const size = (vertical ? item.width : item.height) || DEFAULT_SIZE;
  // 元の字ごとの、断片の始まりからの位置（pt）と幅
  const offsets: number[] = [];
  const advances: number[] = [];
  if (vertical) {
    const step = src.length ? (item.height || size * src.length) / src.length : size;
    src.forEach((_, k) => {
      offsets.push(k * step);
      advances.push(step);
    });
  } else {
    const natural = src.map((c) => measure(c));
    const total = natural.reduce((a, b) => a + b, 0);
    const unit = total > 0 && item.width > 0 ? item.width / total : size;
    let x = 0;
    for (const n of natural) {
      offsets.push(x);
      advances.push(n * unit);
      x += n * unit;
    }
  }
  const end = vertical ? item.height || size * src.length : item.width;
  // 文字を元の字と突き合わせる（組み立てで除いた空白は飛ばし、置き換えた字は同じ位置にする）
  const at: number[] = [];
  /** 元の断片にある字か（足した字は字間を決めるのに使わない） */
  const own: boolean[] = [];
  let i = 0;
  let prevEnd = 0;
  for (const c of chars) {
    let k = -1;
    if (i < src.length && src[i] === c) k = i;
    else {
      let j = i;
      while (j < src.length && src[j] !== c && isSpace(src[j]!)) j++;
      if (j < src.length && src[j] === c) k = j;
      else if (!isSpace(c) && i < src.length) k = i; // 置き換えた字（部首・記号フォントの字など）
    }
    own.push(k >= 0);
    if (k >= 0) {
      at.push(offsets[k]!);
      prevEnd = offsets[k]! + advances[k]!;
      i = k + 1;
    } else {
      // つなぎで足した空白など、元の断片にない字は、前の字の後ろに置く
      const pos = Math.min(prevEnd, end);
      at.push(pos);
      prevEnd = pos + measure(c) * size;
    }
  }
  const angle = item.angle ?? (item.turn ? (item.turn * Math.PI) / 180 : 0);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const d of at) {
    let px: number;
    let py: number;
    if (vertical) {
      // 縦書きの断片: 上から下へ。基準線は字の上端から字の高さの ASCENT
      px = item.x;
      py = item.y - d - size * ASCENT;
    } else {
      px = item.x + cos * d;
      py = item.y + sin * d;
    }
    xs.push(round(px - box[0]));
    ys.push(round(box[3] - py));
  }
  // 字間: 字の箱が次の字の位置（最後の字は断片の終わり）に届くよう、足りない分のいちばん大きいもの。字ごとに足りない分は
  // 字の幅にほぼ比例するので、語の最後の字の箱がはみ出すのは、字の幅の差の分だけ（字の大きさは変えず、箱の高さをそろえる）
  let spacing = 0;
  if (!vertical) {
    let need = -Infinity;
    chars.forEach((c, n) => {
      if (!own[n] || isSpace(c)) return;
      const next = n + 1 < chars.length && own[n + 1] ? at[n + 1]! : end;
      need = Math.max(need, next - at[n]! - measure(c) * size);
    });
    if (Number.isFinite(need)) spacing = round(need + size * SEAM);
  }
  return { xs, ys, size: round(size), spacing, rotate: angle ? round((-angle * 180) / Math.PI) : 0 };
}

const round = (v: number) => Math.round(v * 100) / 100;

/** ページの回転（時計回りの角度）をかけた後の、ページの大きさ（pt） */
export function rotatedSize(box: PdfBox, rotation: number): [number, number] {
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  return rotation % 180 === 0 ? [w, h] : [h, w];
}

/** 回転 0 の座標を、時計回りに rotation 度回したページの座標に移す SVG の transform（回していなければ空） */
export function rotationTransform(box: PdfBox, rotation: number): string {
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  switch (rotation) {
    case 90:
      return `translate(${h} 0) rotate(90)`;
    case 180:
      return `translate(${w} ${h}) rotate(180)`;
    case 270:
      return `translate(0 ${w}) rotate(270)`;
    default:
      return "";
  }
}

/** PDF の座標の点を、時計回りに rotation 度回したページの左上からの位置（pt）にする */
export function toPagePoint(box: PdfBox, rotation: number, x: number, y: number): [number, number] {
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  const ux = x - box[0];
  const uy = box[3] - y;
  switch (rotation) {
    case 90:
      return [h - uy, ux];
    case 180:
      return [w - ux, h - uy];
    case 270:
      return [uy, w - ux];
    default:
      return [ux, uy];
  }
}

/** PDF の座標の外枠を、回したページの左上からの外枠 [左, 上, 右, 下]（pt）にする */
export function toPageBox(box: PdfBox, rotation: number, b: PdfBox): [number, number, number, number] {
  const [ax, ay] = toPagePoint(box, rotation, b[0], b[1]);
  const [bx, by] = toPagePoint(box, rotation, b[2], b[3]);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}

/** 回転 0 の座標の点（ページの中の PDF の座標 y の高さ）を、回したページの上端からの位置（pt）にする。ページの中の移動に使う */
export function topOffset(box: PdfBox, rotation: number, pdfY: number): number {
  const fromTop = box[3] - pdfY;
  switch (rotation) {
    case 180:
      return box[3] - box[1] - fromTop;
    case 90:
    case 270:
      return 0; // 横に回したページでは、上端の位置は分からないので、ページの始め
    default:
      return fromTop;
  }
}
