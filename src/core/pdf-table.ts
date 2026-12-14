// PDF の表の見分け（spec 3.6。2.2.0 から）。表の罫線（pdf.js の描画命令から取り出した縦横の線分）から格子を組み、
// 文字の断片をセルに振り分ける。pdf.js にも拡張機能の API にも依存しない純粋な関数にする（src/core/pdf-text.ts が使う）。
//
// 1. 線分をつなぐ: 交わるか接する線分のまとまりを、1 つの表の候補にする
// 2. 格子: 候補の縦線の x と横線の y で格子を組む。隣り合うマスの間に線がなければ 1 つのセルにまとめる（結合セル）
// 3. 振り分け: 断片を、中心のあるセルに入れる。セルをまたぐ断片は、字ごとの位置で分ける
// 4. 表でないものを外す: 本文を囲む枠・見出しの飾り線・グラフ・図も罫線で囲まれているので、文字の入り方と格子の形で見分ける

import type { PdfRule, PdfTextItem } from "./pdf-text";

/** 表のセル。row・col は格子のマスの位置（上・左から 0）。items はセルの中の断片（またいだ断片は分けたもの） */
export interface PdfTableCellLayout {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  /** セルの右端（PDF の座標） */
  right: number;
  items: PdfTextItem[];
}

/** 見分けた表。left・right・top・bottom は外枠（PDF の座標。y は上ほど大きい） */
export interface PdfTableLayout {
  left: number;
  right: number;
  top: number;
  bottom: number;
  rows: number;
  cols: number;
  cells: PdfTableCellLayout[];
}

/** 同じ位置とみなす線のずれ・つながっているとみなす隙間（pt） */
const TOL = 2;
/** これより罫線が多いページでは表を探さない（地図・細かいグラフ。線分のつながりを調べる手間が線分の数の 2 乗で増える） */
export const MAX_RULES = 5000;
/** 表とみなすのに要る、文字の入ったセルの数 */
const MIN_FILLED = 4;

/**
 * ページの罫線から表を見分け、断片をセルに振り分ける。skip が真の断片（読めないフォントのもの）は振り分けない。
 * 返す表の中にある断片（分けたものの元を含む）は inTable に入る
 */
export function findTables(
  items: PdfTextItem[],
  rules: PdfRule[],
  skip: (it: PdfTextItem) => boolean,
): { tables: PdfTableLayout[]; inTable: Map<PdfTextItem, PdfTableLayout> } {
  const tables: PdfTableLayout[] = [];
  const inTable = new Map<PdfTextItem, PdfTableLayout>();
  if (rules.length > MAX_RULES) return { tables, inTable };
  for (const grid of gridsOf(rules)) {
    const claimed: PdfTextItem[] = [];
    for (const it of items) {
      if (inTable.has(it) || skip(it)) continue;
      const parts = splitInto(it, grid);
      if (!parts) continue;
      claimed.push(it);
      for (const [cell, part] of parts) cell.items.push(part);
    }
    if (!isTable(grid, claimed)) continue;
    tables.push(grid);
    for (const it of claimed) inTable.set(it, grid);
  }
  return { tables, inTable };
}

/**
 * 表とみなすか。次をすべて満たすもの
 * - 文字の入ったセルが 4 つ以上で、2 行以上・2 列以上にまたがる（本文を囲む枠・見出しの飾り線を外す）
 * - セルの半分以上に文字がある（グラフ・工程表・図は空のマスが多い）
 * - セルの数が格子のマスの半分以上（図は大きくまとまった区画が多い）
 * - 回した文字がない（横向きのページの表は、行と列が入れ替わる）。空白だけの断片は見ない（学習指導要領解説の授業時数の表では、
 *   縦書きの見出し「外国語」の字の間の空白の字だけが回してあった）
 */
function isTable(grid: PdfTableLayout, claimed: PdfTextItem[]): boolean {
  const filled = grid.cells.filter((c) => c.items.some((it) => it.str.trim()));
  return (
    filled.length >= MIN_FILLED &&
    new Set(filled.map((c) => c.row)).size >= 2 &&
    new Set(filled.map((c) => c.col)).size >= 2 &&
    filled.length * 2 >= grid.cells.length &&
    grid.cells.length * 2 >= grid.rows * grid.cols &&
    !claimed.some((it) => it.rotated && it.str.trim())
  );
}

/**
 * 断片を、表のセルに振り分ける。中心が外枠の外なら null。セルをまたぐ断片は、字の幅を等しいとみなした字ごとの中心で分ける。
 * 縦書きの断片は、y が上端で、height が下へ伸びる長さ（pdf.js）なので、その真ん中を中心にし、分けない
 */
function splitInto(it: PdfTextItem, grid: GridLayout): [PdfTableCellLayout, PdfTextItem][] | null {
  const cy = it.vertical ? it.y - (it.height || 0) / 2 : it.y + (it.height || 0) / 3;
  const cx = it.x + it.width / 2;
  if (cx <= grid.left || cx >= grid.right || cy <= grid.bottom || cy >= grid.top) return null;
  const whole = cellAt(grid, cx, cy)!;
  const chars = [...it.str];
  if (it.vertical || chars.length < 2 || (cellAt(grid, it.x + 0.01, cy) === whole && cellAt(grid, it.x + it.width - 0.01, cy) === whole)) return [[whole, it]];
  const step = it.width / chars.length;
  const parts: [PdfTableCellLayout, PdfTextItem][] = [];
  // 字ごとの書体（書体を付けたとき）も、分けた字に合わせて分ける
  let unit = 0;
  for (let i = 0; i < chars.length; i++) {
    const cell = cellAt(grid, it.x + step * (i + 0.5), cy);
    // 外枠からはみ出す字があれば分けない（字を落とさない）
    if (!cell) return [[whole, it]];
    const styles = it.unitStyles?.slice(unit, unit + chars[i]!.length);
    unit += chars[i]!.length;
    const last = parts.at(-1);
    if (last && last[0] === cell) {
      last[1].str += chars[i];
      last[1].width += step;
      if (styles) last[1].unitStyles!.push(...styles);
    } else parts.push([cell, { ...it, str: chars[i]!, x: it.x + step * i, width: step, hasEOL: false, ...(styles && { unitStyles: styles }) }]);
  }
  return parts;
}

/** 点のあるセル */
function cellAt(g: GridLayout, x: number, y: number): PdfTableCellLayout | undefined {
  const col = g.xs.findIndex((v, i) => i < g.xs.length - 1 && x >= v && x < g.xs[i + 1]!);
  const row = g.ys.findIndex((v, i) => i < g.ys.length - 1 && y <= v && y > g.ys[i + 1]!);
  if (col < 0 || row < 0) return undefined;
  return g.at[row * g.cols + col];
}

/** 格子の情報を持った表（xs は左から、ys は上から。at はマスごとのセル） */
interface GridLayout extends PdfTableLayout {
  xs: number[];
  ys: number[];
  at: PdfTableCellLayout[];
}

/** 罫線のまとまりごとに格子を組む。結合セルが四角にならないもの（線の欠けた図）は外す */
export function gridsOf(rules: PdfRule[]): GridLayout[] {
  const grids: GridLayout[] = [];
  for (const group of groupsOf(rules)) {
    const xs = positions(group.filter((r) => !r.horizontal));
    const ys = positions(group.filter((r) => r.horizontal)).reverse();
    const rows = ys.length - 1;
    const cols = xs.length - 1;
    if (rows < 1 || cols < 1 || rows * cols < 2) continue;
    const lines = mergeLines(group);
    // マスをまとめる: 右・下のマスとの間に線がなければ同じセル
    const parent = Array.from({ length: rows * cols }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols && !covers(lines, false, xs[c + 1]!, ys[r + 1]!, ys[r]!)) parent[find(r * cols + c)] = find(r * cols + c + 1);
        if (r + 1 < rows && !covers(lines, true, ys[r + 1]!, xs[c]!, xs[c + 1]!)) parent[find(r * cols + c)] = find((r + 1) * cols + c);
      }
    }
    const byRoot = new Map<number, { r0: number; c0: number; r1: number; c1: number; n: number }>();
    for (let i = 0; i < rows * cols; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const b = byRoot.get(find(i));
      if (b) {
        b.r0 = Math.min(b.r0, r);
        b.c0 = Math.min(b.c0, c);
        b.r1 = Math.max(b.r1, r);
        b.c1 = Math.max(b.c1, c);
        b.n++;
      } else byRoot.set(find(i), { r0: r, c0: c, r1: r, c1: c, n: 1 });
    }
    if ([...byRoot.values()].some((b) => b.n !== (b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1))) continue;
    const cellOf = new Map<number, PdfTableCellLayout>();
    for (const [root, b] of byRoot) {
      cellOf.set(root, { row: b.r0, col: b.c0, rowSpan: b.r1 - b.r0 + 1, colSpan: b.c1 - b.c0 + 1, right: xs[b.c1 + 1]!, items: [] });
    }
    const at = Array.from({ length: rows * cols }, (_, i) => cellOf.get(find(i))!);
    const cells = [...cellOf.values()].sort((a, b) => a.row - b.row || a.col - b.col);
    grids.push({ left: xs[0]!, right: xs[cols]!, top: ys[0]!, bottom: ys[rows]!, rows, cols, cells, xs, ys, at });
  }
  return grids;
}

/** 交わるか接する線分のまとまり（線で描いた図の見分けにも使う。src/core/pdf-figure.ts） */
export function groupsOf(rules: PdfRule[]): PdfRule[][] {
  const parent = rules.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < rules.length; i++) {
    for (let j = i + 1; j < rules.length; j++) {
      if (touches(rules[i]!, rules[j]!)) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, PdfRule[]>();
  rules.forEach((r, i) => {
    const list = groups.get(find(i));
    if (list) list.push(r);
    else groups.set(find(i), [r]);
  });
  return [...groups.values()];
}

function touches(a: PdfRule, b: PdfRule): boolean {
  if (a.horizontal === b.horizontal) return Math.abs(a.at - b.at) <= TOL && a.from <= b.to + TOL && b.from <= a.to + TOL;
  const [h, v] = a.horizontal ? [a, b] : [b, a];
  return v.at >= h.from - TOL && v.at <= h.to + TOL && h.at >= v.from - TOL && h.at <= v.to + TOL;
}

/** 線の位置（近いものは 1 つにまとめた平均。小さい順） */
export function positions(rules: PdfRule[]): number[] {
  const sorted = rules.map((r) => r.at).sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const last = groups.at(-1);
    if (last && v - last.at(-1)! <= TOL) last.push(v);
    else groups.push([v]);
  }
  return groups.map((g) => g.reduce((s, v) => s + v, 0) / g.length);
}

/** 同じ向き・同じ位置で続く線分を 1 本にまとめる（セルごとに辺を描く PDF の線をつなぐ） */
export function mergeLines(rules: PdfRule[]): PdfRule[] {
  const out: PdfRule[] = [];
  for (const horizontal of [true, false]) {
    const sorted = rules.filter((r) => r.horizontal === horizontal).sort((a, b) => a.at - b.at);
    // 位置の近い線分（TOL まで）を同じ線にして、その中で続くものをつなぐ
    for (let i = 0; i < sorted.length; ) {
      let j = i + 1;
      while (j < sorted.length && sorted[j]!.at - sorted[j - 1]!.at <= TOL) j++;
      const line = sorted.slice(i, j).sort((a, b) => a.from - b.from);
      const at = line.reduce((s, r) => s + r.at, 0) / line.length;
      let cur: PdfRule | null = null;
      for (const r of line) {
        if (cur && r.from <= cur.to + TOL) cur.to = Math.max(cur.to, r.to);
        else out.push((cur = { horizontal, at, from: r.from, to: r.to }));
      }
      i = j;
    }
  }
  return out;
}

/** 線 at の from〜to の間に、線が引かれているか */
function covers(lines: PdfRule[], horizontal: boolean, at: number, from: number, to: number): boolean {
  return lines.some((l) => l.horizontal === horizontal && Math.abs(l.at - at) <= TOL && l.from <= from + TOL && l.to >= to - TOL);
}
