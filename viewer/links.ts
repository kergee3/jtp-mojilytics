// 本文の中のリンク（docs/viewer-spec.md 4.2・4.4）。Web のページへのリンクは新しいタブで開く（<a target="_blank">。ここでは扱わない）。
// ページの中へのリンク（PDF の同じ文書のページ・Markdown の見出し）は、ビューアーの URL の # を変えずに、その場所までスクロールする
// （ビューアーは # を mojilytics からの受け渡しに使う。新しいタブで開いても、ファイルは開き直せない）

import type { PdfBlock } from "@/src/core/pdf-text";
import type { PdfView } from "./loaders/pdf";

/** Markdown の見出しなどの id に付ける接頭辞（ビューアーの画面の id と重ならないように。GitHub と同じ） */
export const MD_ID_PREFIX = "user-content-";

/**
 * 行き先の上端より、これだけ上に上端のある行も行き先とみなす（pt）。Word の PDF は行き先を行の上端の少し下に置き、
 * 行の上端（基準線 + 字の大きさ。上付きの字があれば、さらに上）は行き先より数 pt 上になる（日本学術会議の見解の脚注で 4pt）
 */
const TOP_SLACK = 10;

/** 行・表・図の上端（PDF の座標）。分からなければ undefined */
export function blockTop(block: PdfBlock): number | undefined {
  if (typeof block === "string") return undefined;
  if ("box" in block) return block.box[3];
  return block.top;
}

/**
 * ページの中の行き先の上端 top に当たる行・表・図の番号。上端が top（と少しの余裕）より下にあるもののうち、いちばん上のもの
 * （同じ高さが並ぶ段組みでは、読む順の先のもの）。なければ -1
 */
export function blockAt(tops: readonly (number | undefined)[], top: number): number {
  let best = -1;
  tops.forEach((t, j) => {
    if (t !== undefined && t <= top + TOP_SLACK && (best < 0 || t > tops[best]! + 0.5)) best = j;
  });
  return best;
}

/**
 * リンクがページの中を指すなら、その行き先の要素（見つからなければ null）。ページの中を指すリンクでなければ undefined
 * （ブラウザーに任せる）
 */
export function inPageTarget(a: HTMLAnchorElement, view: PdfView | undefined): HTMLElement | null | undefined {
  const pdfPage = a.dataset.pdfPage;
  if (pdfPage !== undefined) return pdfTarget(view, Number(pdfPage), a.dataset.pdfTop === undefined ? undefined : Number(a.dataset.pdfTop));
  const href = a.getAttribute("href");
  const article = a.closest<HTMLElement>(".markdown-body");
  if (!href?.startsWith("#") || !article) return undefined;
  let name = href.slice(1);
  try {
    name = decodeURIComponent(name);
  } catch {
    // 壊れた % はそのまま
  }
  if (!name) return article;
  const byId = (id: string) => article.querySelector<HTMLElement>(`[id="${CSS.escape(MD_ID_PREFIX + id)}"]`);
  return byId(name) ?? byId(name.toLowerCase()) ?? article.querySelector<HTMLElement>(`a[name="${CSS.escape(name)}"]`);
}

/**
 * テキスト表示の、PDF のページ page（0 から）の中の上端 top（PDF の座標）に当たる行・表・図。上端がなければページ。
 * ページがなければ null（リンク・しおりの行き先）
 */
export function pdfTarget(view: PdfView | undefined, page: number, top: number | undefined): HTMLElement | null {
  const section = document.querySelectorAll<HTMLElement>("main#content .pdf-page")[page];
  if (!section) return null;
  const blocks = view?.pages[page]?.blocks;
  if (!blocks || top === undefined || !Number.isFinite(top)) return section;
  const j = blockAt(blocks.map(blockTop), top);
  // ページの子要素は、区切り（2 ページ目から）の後に、行・表・図が blocks と同じ順に並ぶ
  return (j >= 0 && section.querySelectorAll<HTMLElement>(":scope > :not(.page-break)")[j]) || section;
}

/** 要素がツールバーの下に見えるようにスクロールする */
export function scrollToTarget(el: HTMLElement) {
  const bar = document.querySelector<HTMLElement>(".toolbar")?.offsetHeight ?? 0;
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - bar - 8, behavior: "instant" });
}
