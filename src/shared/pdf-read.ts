// PDF からテキストの断片を取り出す（spec 3.6。2.1.0 から）。拡張機能のサイドパネル（sidepanel/pdf-reader.ts）と、
// ファイルビューアー（viewer/loaders/pdf.ts）が使う。pdf.js は PDF を読むときにだけ読み込む。
// pdf.js の Worker と日本語の CMap は、どちらも自分のファイルとして置く（scripts/pdfjs-assets.ts。リモートのコードを読み込まない）。

import type { PdfPageText, PdfRule } from "@/src/core/pdf-text";

/** pdf.js の Worker と CMap の URL */
export interface PdfjsAssetUrls {
  /** pdf.worker.min.mjs の URL */
  workerSrc: string;
  /** CMap のフォルダーの URL（/ で終わる） */
  cMapUrl: string;
}

/** PDF を分析できなかったときの説明（spec 3.6。ビューアーも同じ文言を出す） */
export const PDF_MESSAGES = {
  password: "パスワード付きの PDF は分析できません。",
  invalid: "PDF を読み込めませんでした（ファイルが壊れているか、PDF ではありません）。",
  noText: "この PDF には文字のデータがありません（画像だけの PDF など）。",
};

export type PdfReadFailure = "password" | "invalid";

export class PdfReadError extends Error {
  readonly kind: PdfReadFailure;
  constructor(kind: PdfReadFailure, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface PdfDocumentText {
  /** PDF の文書情報の題名（Title）。なければ空 */
  title: string;
  pages: PdfPageText[];
}

/**
 * PDF のページごとのテキストの断片を取り出す。onProgress には取り出し終えたページの数を渡す。
 * isCancelled が真になったら途中でやめる（null を返す）
 */
export async function readPdfText(
  data: ArrayBuffer,
  assets: PdfjsAssetUrls,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<PdfDocumentText | null> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = assets.workerSrc;
  const task = pdfjs.getDocument({
    data,
    cMapUrl: assets.cMapUrl,
    cMapPacked: true,
    // 文字を取り出すだけで描かないので、フォントの読み込み・画像の復号（WebAssembly）は使わない。
    // pdf.js 6 は eval を使わない（5 までの isEvalSupported はなくなった）ので、拡張機能の CSP のままで動く
    disableFontFace: true,
    useWasm: false,
    isOffscreenCanvasSupported: false,
  });
  try {
    const doc = await task.promise;
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as { Title?: unknown };
    const pages: PdfPageText[] = [];
    onProgress(0, doc.numPages);
    for (let n = 1; n <= doc.numPages; n++) {
      if (isCancelled()) return null;
      const page = await doc.getPage(n);
      // 入力の文字を正規化しない（spec 4.2。pdf.js の既定では NFKC にする文字がある）
      const content = await page.getTextContent({ disableNormalization: true });
      const items: PdfPageText["items"] = [];
      for (const it of content.items) {
        if (!("str" in it)) continue;
        items.push({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5],
          width: it.width,
          height: it.height,
          hasEOL: it.hasEOL,
          vertical: content.styles[it.fontName]?.vertical ?? false,
          font: it.fontName,
          rotated: Math.abs(it.transform[1]) > 1e-3 * Math.abs(it.transform[0]) || it.transform[0] < 0,
        });
      }
      // 表の罫線（spec 3.6）。文字のないページでは表を探さない。注釈（フォームの枠など）は描かない
      const rules = items.some((it) => it.str.trim())
        ? rulesOf(await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE }), pdfjs.OPS)
        : [];
      pages.push({ view: page.view as PdfPageText["view"], items, rules });
      page.cleanup();
      onProgress(n, doc.numPages);
    }
    return { title: typeof info.Title === "string" ? info.Title.trim() : "", pages };
  } catch (e) {
    if (e instanceof pdfjs.PasswordException) throw new PdfReadError("password", e.message);
    if (e instanceof pdfjs.InvalidPDFException) throw new PdfReadError("invalid", e.message);
    throw e;
  } finally {
    void task.destroy();
  }
}

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: number[]): Matrix => [
  m[0] * n[0]! + m[2] * n[1]!,
  m[1] * n[0]! + m[3] * n[1]!,
  m[0] * n[2]! + m[2] * n[3]!,
  m[1] * n[2]! + m[3] * n[3]!,
  m[0] * n[4]! + m[2] * n[5]! + m[4],
  m[1] * n[4]! + m[3] * n[5]! + m[5],
];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** これより細い塗りの四角は線とみなす（pt。Chrome の印刷は表の罫線を細い四角で塗る） */
const THIN = 3;
/** これより短い線分は使わない（pt） */
const SHORT = 2;

/**
 * pdf.js の描画命令から、表の罫線になりうる縦横の線分を取り出す（spec 3.6）。描いた線（stroke）の縦横の辺と、
 * 細い塗りの四角を線分にする。座標の変換（save・restore・transform・フォーム XObject）をたどってページの座標にする。
 * 斜めの線（空のセルの斜線）・曲線・切り抜きだけの形（endPath）は使わない
 */
function rulesOf(list: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>): PdfRule[] {
  const rules: PdfRule[] = [];
  const stroke = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const fill = new Set([OPS.fill, OPS.eoFill]);
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = multiply(ctm, args as number[]);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      const matrix = args?.[0] as number[] | null | undefined;
      if (matrix?.length === 6) ctm = multiply(ctm, [...matrix]);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.constructPath) {
      const op = args?.[0] as number;
      if (!stroke.has(op) && !fill.has(op)) return;
      const data = (args?.[1] as ArrayLike<number>[] | undefined)?.[0];
      if (!data) return;
      for (const shape of shapesOf(data, ctm)) {
        if (stroke.has(op)) {
          for (let k = 1; k < shape.length; k++) {
            const rule = ruleOf(shape[k - 1]!, shape[k]!);
            if (rule) rules.push(rule);
          }
        } else {
          // 細い塗りの四角は、長い向きの線にする
          const xs = shape.map((p) => p[0]);
          const ys = shape.map((p) => p[1]);
          const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          if (y1 - y0 <= THIN && x1 - x0 > SHORT && x1 - x0 > y1 - y0) rules.push({ horizontal: true, at: (y0 + y1) / 2, from: x0, to: x1 });
          else if (x1 - x0 <= THIN && y1 - y0 > SHORT && y1 - y0 > x1 - x0) rules.push({ horizontal: false, at: (x0 + x1) / 2, from: y0, to: y1 });
        }
      }
    }
  });
  return rules;
}

/** 線分の縦横の線。斜めの線と短い線は null */
function ruleOf([x0, y0]: [number, number], [x1, y1]: [number, number]): PdfRule | null {
  if (Math.abs(y1 - y0) < 0.5 && Math.abs(x1 - x0) > SHORT) return { horizontal: true, at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1) };
  if (Math.abs(x1 - x0) < 0.5 && Math.abs(y1 - y0) > SHORT) return { horizontal: false, at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1) };
  return null;
}

/**
 * pdf.js の道のデータ（DrawOPS: 0 moveTo・1 lineTo・2 curveTo・3 quadraticCurveTo・4 closePath）を、折れ線ごとの点の並びにする。
 * 曲線を含む折れ線は使わない（丸い枠・図形）
 */
function shapesOf(data: ArrayLike<number>, ctm: Matrix): [number, number][][] {
  const shapes: [number, number][][] = [];
  let cur: [number, number][] | null = null;
  for (let k = 0; k < data.length; ) {
    const op = data[k]!;
    if (op === 0) {
      cur = [apply(ctm, data[k + 1]!, data[k + 2]!)];
      shapes.push(cur);
      k += 3;
    } else if (op === 1) {
      cur?.push(apply(ctm, data[k + 1]!, data[k + 2]!));
      k += 3;
    } else if (op === 2 || op === 3) {
      if (cur) cur.length = 0;
      cur = null;
      k += op === 2 ? 7 : 5;
    } else if (op === 4) {
      if (cur?.length) cur.push(cur[0]!);
      k += 1;
    } else break;
  }
  return shapes.filter((s) => s.length >= 2);
}
