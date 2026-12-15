// PDF のテキスト表示（docs/viewer-spec.md 4.4）。拡張機能のパネルと同じ pdf.js の取り出し（src/shared/pdf-read.ts）と
// 行のつなぎ直し（src/core/pdf-text.ts）を使い、パネルと同じ数になるようにする。
// ヘッダー・フッター・ページ番号は本文から分けて返す（ビューアーは本文の外に置く）。表は表の形で返す。
// 図（ページに貼られた画像）は外枠だけを返し、PDF を開いたままにして、ビューアーが見えたときに描く（renderer）。
// 大きな PDF は、読み終える前に、読めたページまでを組み立てて渡す（onPartial。ビューアーは先に表示する）。
// 行とセルの行には、字ごとの書体（太字・斜体・下線・大きさ・明朝とゴシックの別）とリンクを付ける（spec.md 3.6 の「書体」「リンク」。
// テキストは変わらない）

import { buildPdfText, type PdfBlock, type PdfBox, type PdfFontFamily, type PdfLink, type PdfPlace } from "@/src/core/pdf-text";
import { readPdfText, type PdfDocumentText, type PdfPageRenderer } from "@/src/shared/pdf-read";

export { PdfReadError, PDF_MESSAGES } from "@/src/shared/pdf-read";

export interface PdfPageView {
  /** 本文の行（つなぎ直した後）と表と図（spec.md 3.6） */
  blocks: PdfBlock[];
  /** ヘッダー・フッター・ページ番号と見なした行 */
  headerFooter: string[];
  /** headerFooter の行ごとの字の元の位置（ページ表示。docs/viewer-page-view.md 3.5） */
  headerFooterPlaces: PdfPlace[][];
  /** ページの範囲（PDF の座標）と回転（/Rotate。時計回りの角度）。ページ表示がページの大きさにする */
  box: PdfBox;
  rotate: number;
  /** リンクの範囲と行き先（ページ表示が範囲に置く） */
  links: { box: PdfBox; link: PdfLink }[];
  /**
   * 最初の行（blocks の最初）が、前のページの最後の行の続き（ページをまたいで切れた語。spec.md 3.6）。
   * テキスト表示・ページ表示とも、その行に data-mojilytics-continues を付け、mojilytics に語をつなげさせる（viewer-spec 4.4）
   */
  continued: boolean;
}

export interface PdfView {
  /** PDF の文書情報の題名（なければ空） */
  title: string;
  pages: PdfPageView[];
  /** 本文に文字がない（画像だけの PDF など） */
  noText: boolean;
  /** 本文のいちばん多い字の大きさ（pt）と書体の種類。ビューアーの本文の大きさにする */
  bodyStyle: { size: number; family?: PdfFontFamily };
  /** ページと図を描く（開いたままの PDF）。表示をやめたら close で閉じる */
  renderer?: PdfPageRenderer;
}

/** ファイルの中身が PDF か（拡張子のないファイル・拡張子の違うファイルのため。先頭の %PDF- で決める） */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => bytes[i] === b);
}

export const isPdfName = (name: string) => name.toLowerCase().endsWith(".pdf");

/** pdf.js の Worker と CMap、画像の復号の WebAssembly は、ビューアーと同じ出どころの pdf/ にある（vite.config.ts） */
const assets = () => ({
  workerSrc: new URL("./pdf/pdf.worker.min.mjs", document.baseURI).href,
  cMapUrl: new URL("./pdf/cmaps/", document.baseURI).href,
  wasmUrl: new URL("./pdf/wasm/", document.baseURI).href,
});

/** 読み込みの途中の表示を初めて出すページの数と時間（ms。読み込みを始めてから）。どちらかに達したら出す */
const FIRST_PARTIAL_PAGES = 5;
const FIRST_PARTIAL_MS = 300;
/**
 * 途中の表示を出し直す間（ms）。出すたびに倍にする（組み立て直しと描き直しは、ページが増えるほど時間がかかり、読み込みを遅くする。
 * 337 ページ・6MB の PDF で 1 回 0.3〜0.5 秒）
 */
const PARTIAL_INTERVAL_MS = 1000;
/** 残りのページをこれより短い時間（ms。それまでの速さで見積もる）で読み終えそうなら、途中の表示を出さずに待つ */
const PARTIAL_SKIP_REMAINING_MS = 1000;

/**
 * PDF を読み、ページごとの本文とヘッダー・フッターにする。isCancelled が真になったら null を返す。
 * onPartial なら、読み込みの途中で、読めたページまでを組み立てて渡す（viewer-spec 4.4 の「読み込み」）。ヘッダー・フッターと本文の
 * 字の大きさなどは、読めたページだけで決めるので、読み終えた後のもの（返す値）と違うことがある。最後のページまで読めたら渡さない
 */
export async function loadPdf(
  bytes: Uint8Array,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
  onPartial?: (view: PdfView) => void,
): Promise<PdfView | null> {
  // pdf.js は渡した ArrayBuffer を Worker に移す（元のバイト列は使えなくなる）。ビューアーは PDF のバイト列を後で使わないので、
  // 写さずに渡す（大きな PDF でメモリーを倍にしない）。バイト列が ArrayBuffer の一部のときだけ写す
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  const start = performance.now();
  /** 次に途中の表示を出す時刻（0 は、まだ出していない）と、出した回数 */
  let next = 0;
  let shown = 0;
  const onPage = (partial: PdfDocumentText, total: number) => {
    const done = partial.pages.length;
    if (!onPartial || done >= total || isCancelled()) return;
    const now = performance.now();
    if (next ? now < next : done < FIRST_PARTIAL_PAGES && now - start < FIRST_PARTIAL_MS) return;
    if (((total - done) * (now - start)) / done < PARTIAL_SKIP_REMAINING_MS) return;
    const view = toView({ ...partial, pages: partial.pages.slice() });
    // 文字のまだないページ（表紙の画像など）だけなら出さず、次のページで組み立て直す
    if (view.noText) {
      next = 1;
      return;
    }
    next = performance.now() + PARTIAL_INTERVAL_MS * 2 ** shown++;
    onPartial(view);
  };
  const doc = await readPdfText((whole ? bytes : bytes.slice()).buffer as ArrayBuffer, assets(), onProgress, isCancelled, {
    keepOpen: true,
    styles: true,
    links: true,
    onPage,
  });
  if (!doc) return null;
  // ページ表示がページを描くので、図のない PDF・文字のない PDF も開いたままにする（docs/viewer-page-view.md 4 章）
  return toView(doc);
}

/** 読んだページを組み立てる。renderer は渡されたものをそのまま付ける（途中の表示では、図があるかに関わらず付ける） */
function toView(doc: PdfDocumentText): PdfView {
  const built = buildPdfText(doc.pages, { includeHeaderFooter: false, styles: true, positions: true });
  const pages = built.blocks.map((blocks, i) => ({
    blocks: blocks.filter((b) => (typeof b === "string" ? b.trim() : "runs" in b ? b.text.trim() : true)),
    headerFooter: built.headerFooter[i] ?? [],
    headerFooterPlaces: built.headerFooterPlaces?.[i] ?? [],
    box: doc.pages[i]!.view,
    rotate: doc.pages[i]!.rotate ?? 0,
    links: doc.pages[i]!.links ?? [],
    continued: built.continued[i] ?? false,
  }));
  const noText = !built.text.trim();
  return { title: doc.title, pages, noText, bodyStyle: built.bodyStyle ?? { size: 0 }, ...(doc.renderer && { renderer: doc.renderer }) };
}
