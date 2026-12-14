// PDF からテキストの断片を取り出す（spec 3.6。2.1.0 から）。拡張機能のサイドパネル（sidepanel/pdf-reader.ts）と、
// ファイルビューアー（viewer/loaders/pdf.ts）が使う。pdf.js は PDF を読むときにだけ読み込む。
// pdf.js の Worker と日本語の CMap は、どちらも自分のファイルとして置く（scripts/pdfjs-assets.ts。リモートのコードを読み込まない）。

import type { PdfBox, PdfLink, PdfPageText, PdfRule } from "@/src/core/pdf-text";
import { pdfSymbolText, SYMBOL_PUA } from "@/src/core/symbol-font";

/** pdf.js の Worker と CMap の URL */
export interface PdfjsAssetUrls {
  /** pdf.worker.min.mjs の URL */
  workerSrc: string;
  /** CMap のフォルダーの URL（/ で終わる） */
  cMapUrl: string;
  /**
   * 画像の復号の WebAssembly（openjpeg.wasm・jbig2.wasm）のフォルダーの URL（/ で終わる）。図を描くビューアーだけが渡す。
   * ないと JPEG 2000・JBIG2 の画像を描けない（文字の取り出しには要らない）
   */
  wasmUrl?: string;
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
  /** ページの一部を描く（keepOpen を付けたときだけ。ビューアーが図を描く） */
  renderer?: PdfPageRenderer;
}

/** 開いたままの PDF のページの一部を描く。使い終えたら close で閉じる（pdf.js の Worker の中の PDF を捨てる） */
export interface PdfPageRenderer {
  /**
   * ページ（0 から）の外枠 box の部分を、1pt を scale ピクセルにして描いた PNG。閉じた後・描けなかったときは null。
   * 画像のほか、外枠の中の線・文字も描く
   */
  render(page: number, box: PdfBox, scale: number): Promise<Blob | null>;
  close(): void;
}

/**
 * PDF のページごとのテキストの断片を取り出す。onProgress には取り出し終えたページの数を渡す。
 * isCancelled が真になったら途中でやめる（null を返す）。keepOpen なら PDF を閉じずに、ページの一部を描く renderer を付けて返す。
 * styles なら、書体を見分けるためのもの（フォントの名前・傾けた字・縁取りした字の並び）も集める（ビューアー。spec 3.6 の「書体」）。
 * links なら、リンクの範囲と行き先（Link の注釈）も集める（ビューアー。spec 3.6 の「リンク」）。
 * onPage なら、1 ページ取り出すごとに、それまでのページを渡す（ビューアーが読めた分から表示する。viewer-spec 4.4 の「読み込み」）。
 * pages は取り出しの途中で増えていく配列なので、とっておくなら写す。renderer は keepOpen のときだけ、最後に返すものと同じ
 */
export async function readPdfText(
  data: ArrayBuffer,
  assets: PdfjsAssetUrls,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
  options: { keepOpen?: boolean; styles?: boolean; links?: boolean; onPage?: (partial: PdfDocumentText, total: number) => void } = {},
): Promise<PdfDocumentText | null> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = assets.workerSrc;
  const task = pdfjs.getDocument({
    data,
    cMapUrl: assets.cMapUrl,
    cMapPacked: true,
    // 文字を取り出すだけで描かないので、フォントの読み込みは使わない。画像の復号（WebAssembly）は、図を描くビューアーだけが使う。
    // pdf.js 6 は eval を使わない（5 までの isEvalSupported はなくなった）ので、拡張機能の CSP のままで動く
    disableFontFace: true,
    // フォントの名前は、この設定のときだけ pdf.js が返す。記号フォントの字の置き換え（パネルとビューアー）と、書体の見分け（ビューアー）に使う。
    // 読み込みの時間は変わらない（development.md の Phase 19）
    fontExtraProperties: true,
    useWasm: !!assets.wasmUrl,
    ...(assets.wasmUrl && { wasmUrl: assets.wasmUrl }),
    isOffscreenCanvasSupported: false,
  });
  let keep = false;
  try {
    const doc = await task.promise;
    const meta = await doc.getMetadata().catch(() => null);
    const info = (meta?.info ?? {}) as { Title?: unknown };
    const title = typeof info.Title === "string" ? info.Title.trim() : "";
    const pages: PdfPageText[] = [];
    const renderer = options.keepOpen ? pageRenderer(doc, () => void task.destroy(), pdfjs.AnnotationMode.DISABLE) : undefined;
    /** 名前の付いた行き先（目次などが同じ行き先を何度も指す） */
    const dests = new Map<string, Promise<PdfLink | null>>();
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
          // 斜めに傾けた字（横書きで、縦の向きが傾いたもの。斜体に見せる）
          ...(options.styles && Math.abs(it.transform[1]) <= 1e-3 * Math.abs(it.transform[0]) && Math.abs(it.transform[2]) > SKEW * Math.abs(it.transform[3]) && { skewed: true }),
        });
      }
      // 表の罫線と図の画像（spec 3.6）。文字のないページでは表も図も探さない。注釈（フォームの枠など）は描かない
      const hasText = items.some((it) => it.str.trim());
      const list = hasText ? await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE }) : null;
      // 記号フォント（Wingdings など）の私用領域の字（箇条書きの印）を、見た目の近い普通の字にする（spec 3.6）。
      // フォントの名前は、描画の命令を取り出した後に commonObjs にある
      const names = new Map<string, string | undefined>();
      const nameOf = (id: string | undefined) => {
        if (!id) return undefined;
        if (!names.has(id)) names.set(id, fontNameOf(page, id));
        return names.get(id);
      };
      if (list) for (const it of items) if (SYMBOL_PUA.test(it.str)) it.str = pdfSymbolText(it.str, nameOf(it.font));
      const { rules, images, strokes } = list
        ? drawingsOf(list, pdfjs.OPS, page.view as PdfBox, !!options.styles, (text, font) => pdfSymbolText(text, nameOf(font)))
        : { rules: [], images: [], strokes: undefined };
      const links = options.links && hasText ? await linksOf(doc, page, dests) : [];
      pages.push({
        view: page.view as PdfBox,
        items,
        rules,
        images,
        ...(options.styles && hasText && { fonts: fontsOf(page, content.styles, items), ...(strokes && { strokes }) }),
        ...(links.length && { links }),
      });
      page.cleanup();
      options.onPage?.({ title, pages, ...(renderer && { renderer }) }, doc.numPages);
      onProgress(n, doc.numPages);
    }
    if (!renderer) return { title, pages };
    keep = true;
    return { title, pages, renderer };
  } catch (e) {
    if (e instanceof pdfjs.PasswordException) throw new PdfReadError("password", e.message);
    if (e instanceof pdfjs.InvalidPDFException) throw new PdfReadError("invalid", e.message);
    throw e;
  } finally {
    if (!keep) void task.destroy();
  }
}

/** 斜めに傾けた字とみなす傾き（縦の向きの横へのずれの、縦に対する比。斜体に見せる字は 0.2〜0.3） */
const SKEW = 0.1;

/** リンクにする URL（Web のページとメール。pdf.js は安全な URL だけを url に入れるが、ftp・tel などは開かない） */
const LINK_URL = /^(?:https?|mailto):/i;

type PdfDocumentProxy = Awaited<ReturnType<typeof import("pdfjs-dist").getDocument>["promise"]>;
type PdfPageProxy = Awaited<ReturnType<PdfDocumentProxy["getPage"]>>;

/**
 * ページのリンク（Link の注釈）の範囲と行き先。行き先は Web のページか、同じ PDF のページ（とその中の上端）。
 * ほかの PDF・添付ファイル・「次のページ」などの操作へのリンクは除く。範囲は、注釈に四角形の並び（QuadPoints）があればそれを使う
 */
async function linksOf(doc: PdfDocumentProxy, page: PdfPageProxy, dests: Map<string, Promise<PdfLink | null>>): Promise<{ box: PdfBox; link: PdfLink }[]> {
  const out: { box: PdfBox; link: PdfLink }[] = [];
  const annotations: { subtype?: string; url?: unknown; dest?: unknown; rect?: number[]; quadPoints?: ArrayLike<number> }[] = await page
    .getAnnotations({ intent: "display" })
    .catch(() => []);
  for (const a of annotations) {
    if (a.subtype !== "Link" || !a.rect) continue;
    let link: PdfLink | null = null;
    if (typeof a.url === "string" && LINK_URL.test(a.url)) link = { url: a.url };
    else if (typeof a.dest === "string") {
      let found = dests.get(a.dest);
      if (!found) dests.set(a.dest, (found = doc.getDestination(a.dest).then((d) => destOf(doc, d), () => null)));
      link = await found;
    } else if (Array.isArray(a.dest)) link = await destOf(doc, a.dest);
    if (!link) continue;
    for (const box of boxesOf(a.rect, a.quadPoints)) out.push({ box, link });
  }
  return out;
}

/** 行き先の配列（[ページ, 種類, ...引数]）から、ページ（0 から）と上端。ページは参照か番号（0 から） */
async function destOf(doc: PdfDocumentProxy, dest: unknown): Promise<PdfLink | null> {
  if (!Array.isArray(dest)) return null;
  const [ref, kind, ...args] = dest as [unknown, { name?: string } | undefined, ...unknown[]];
  let page: number;
  try {
    page = typeof ref === "number" ? ref : ref && typeof ref === "object" ? await doc.getPageIndex(ref as Parameters<PdfDocumentProxy["getPageIndex"]>[0]) : -1;
  } catch {
    return null;
  }
  if (!Number.isInteger(page) || page < 0 || page >= doc.numPages) return null;
  // 上端: XYZ は [左, 上, 拡大率]、FitH・FitBH は [上]、FitR は [左, 下, 右, 上]。Fit・FitV・FitB は上端がない
  const top = { XYZ: args[1], FitH: args[0], FitBH: args[0], FitR: args[3] }[kind?.name ?? ""];
  return typeof top === "number" && Number.isFinite(top) ? { page, top } : { page };
}

/** 注釈の範囲。QuadPoints（4 点 8 数ずつ）があれば四角形ごと、なければ Rect */
function boxesOf(rect: number[], quads: ArrayLike<number> | undefined): PdfBox[] {
  const boxes: PdfBox[] = [];
  if (quads && quads.length >= 8) {
    for (let q = 0; q + 8 <= quads.length; q += 8) {
      const xs = [quads[q]!, quads[q + 2]!, quads[q + 4]!, quads[q + 6]!];
      const ys = [quads[q + 1]!, quads[q + 3]!, quads[q + 5]!, quads[q + 7]!];
      boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
    if (boxes.length) return boxes;
  }
  const [x0, y0, x1, y1] = rect as [number, number, number, number];
  return [[Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]];
}

/**
 * ページのフォントの名前と pdf.js の書体の種類（fontName ごと）。名前は fontExtraProperties のときだけ返り、
 * 描画の命令を取り出した後に commonObjs にある
 */
function fontsOf(
  page: import("pdfjs-dist").PDFPageProxy,
  styles: Record<string, { fontFamily?: string }>,
  items: PdfPageText["items"],
): NonNullable<PdfPageText["fonts"]> {
  const fonts: NonNullable<PdfPageText["fonts"]> = {};
  for (const id of new Set(items.map((it) => it.font).filter((f): f is string => !!f))) {
    const name = fontNameOf(page, id);
    fonts[id] = { ...(name && { name }), ...(styles[id]?.fontFamily && { family: styles[id].fontFamily }) };
  }
  return fonts;
}

/** フォント（pdf.js の fontName）の PostScript の名前。描画の命令を取り出した後に commonObjs にある。フォントがない（読めなかった）ときは undefined */
function fontNameOf(page: import("pdfjs-dist").PDFPageProxy, id: string): string | undefined {
  try {
    if (!page.commonObjs.has(id)) return undefined;
    const name = (page.commonObjs.get(id) as { name?: unknown } | null)?.name;
    return typeof name === "string" ? name : undefined;
  } catch {
    return undefined;
  }
}

/** 1 枚の絵のピクセルの数の上限（大きな図を高い倍率で描いて、メモリーを使いすぎない） */
const MAX_PIXELS = 4_000_000;

function pageRenderer(doc: import("pdfjs-dist").PDFDocumentProxy, destroy: () => void, annotationMode: number): PdfPageRenderer {
  let closed = false;
  return {
    async render(pageIndex, [x0, y0, x1, y1], scale) {
      if (closed) return null;
      try {
        const page = await doc.getPage(pageIndex + 1);
        // 回したページでも合うように、外枠を描く先の座標に移してから切り出す
        const base = page.getViewport({ scale: 1 });
        const [l, t] = base.convertToViewportPoint(x0, y0) as [number, number];
        const [r, b] = base.convertToViewportPoint(x1, y1) as [number, number];
        const w = Math.abs(r - l);
        const h = Math.abs(b - t);
        const s = Math.min(scale, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
        const viewport = page.getViewport({ scale: s, offsetX: -Math.min(l, r) * s, offsetY: -Math.min(t, b) * s });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(w * s));
        canvas.height = Math.max(1, Math.round(h * s));
        await page.render({ canvas, viewport, annotationMode }).promise;
        page.cleanup();
        if (closed) return null;
        return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      } catch {
        return null;
      }
    },
    close() {
      if (closed) return;
      closed = true;
      destroy();
    },
  };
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
 * pdf.js の描画命令から、表の罫線になりうる縦横の線分と、画像の置き場所を取り出す（spec 3.6）。描いた線（stroke）の縦横の辺と、
 * 細い塗りの四角を線分にする。座標の変換（save・restore・transform・フォーム XObject）をたどってページの座標にする。
 * 斜めの線（空のセルの斜線）・曲線・切り抜きだけの形（endPath）は使わない。
 * 画像は、1 つずつ描く画像（XObject・インライン・マスク）の外枠をページの範囲で切ったもの。同じ画像を並べて描く命令は使わない。
 * texts なら、描いた文字の並びと、縁取りして太く見せたか（文字の描き方 Tr 2・6）も返す（縁取りのあるページだけ。書体の見分け）。
 * 文字の並びは、断片の字と突き合わせるので、断片と同じく記号フォントの字を置き換える（symbols。字とフォント）
 */
function drawingsOf(
  list: { fnArray: number[]; argsArray: unknown[] },
  OPS: Record<string, number>,
  view: PdfBox,
  texts: boolean,
  symbols: (text: string, font: string | undefined) => string,
): { rules: PdfRule[]; images: PdfBox[]; strokes?: { text: string; stroked: boolean }[] } {
  const rules: PdfRule[] = [];
  const images: PdfBox[] = [];
  const strokes: { text: string; stroked: boolean }[] = [];
  let mode = 0;
  const modes: number[] = [];
  let font: string | undefined;
  const fonts: (string | undefined)[] = [];
  const image = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const stroke = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const fill = new Set([OPS.fill, OPS.eoFill]);
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) {
      stack.push(ctm);
      modes.push(mode);
      fonts.push(font);
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? ctm;
      mode = modes.pop() ?? mode;
      font = fonts.length ? fonts.pop() : font;
    } else if (texts && fn === OPS.setTextRenderingMode) mode = (args?.[0] as number) ?? 0;
    else if (texts && fn === OPS.setFont) font = typeof args?.[0] === "string" ? args[0] : font;
    else if (texts && fn === OPS.showText) {
      // 字の並び（pdf.js は Tj・TJ・' ・" をみな showText にする。数は字の間の詰め）
      const glyphs = (args?.[0] as ({ unicode?: string } | number | null)[] | undefined) ?? [];
      const text = glyphs.map((g) => (g && typeof g === "object" ? (g.unicode ?? "") : "")).join("");
      strokes.push({ text: symbols(text, font), stroked: mode === 2 || mode === 6 });
    }
    else if (fn === OPS.transform) ctm = multiply(ctm, args as number[]);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      modes.push(mode);
      fonts.push(font);
      const matrix = args?.[0] as number[] | null | undefined;
      if (matrix?.length === 6) ctm = multiply(ctm, [...matrix]);
    } else if (fn === OPS.paintFormXObjectEnd) {
      ctm = stack.pop() ?? ctm;
      mode = modes.pop() ?? mode;
      font = fonts.length ? fonts.pop() : font;
    }
    else if (image.has(fn)) {
      // 画像は単位の正方形に描く
      const corners = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)];
      const xs = corners.map((p) => p[0]);
      const ys = corners.map((p) => p[1]);
      const box: PdfBox = [Math.max(view[0], Math.min(...xs)), Math.max(view[1], Math.min(...ys)), Math.min(view[2], Math.max(...xs)), Math.min(view[3], Math.max(...ys))];
      if (box[2] > box[0] && box[3] > box[1]) images.push(box);
    } else if (fn === OPS.constructPath) {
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
  return { rules, images, ...(strokes.some((t) => t.stroked) && { strokes }) };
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
