// 本文の自動検出（spec 3.5）。ページ全体の抽出結果から、ブロックごとに文字・リンクの中の文字・句読点を数え、
// 本文の要素を選んで、その中の部分を切り出す。選び方は src/core/main-content.ts（DOM に依存しない）。

import { sliceExtracted, type Extracted } from "./extract";
import { measureText, pickMainContainer, type BlockStats } from "@/src/core/main-content";

export interface MainContent {
  /** 本文の要素 */
  element: Element;
  /** 本文の部分の抽出結果（位置は本文の先頭から） */
  extracted: Extracted;
}

/** ページ全体の抽出結果から本文を見つける。文章が少なく見つからなければ null */
export function detectMainContent(all: Extracted): MainContent | null {
  const blocks = new Map<Element, BlockStats<Element>>();
  const linkCache = new Map<Element, boolean>();
  for (const seg of all.segments) {
    if (!seg.block) continue;
    const { chars, punct } = measureText(all.text, seg.start, seg.end);
    if (chars === 0) continue;
    let b = blocks.get(seg.block);
    if (!b) blocks.set(seg.block, (b = { node: seg.block, chars: 0, linkChars: 0, punct: 0 }));
    b.chars += chars;
    b.punct += punct;
    const parent = seg.node.parentElement;
    if (parent && isInLink(parent, linkCache)) b.linkChars += chars;
  }
  const pick = pickMainContainer(blocks.values(), composedParent);
  if (!pick) return null;

  // 本文の要素の中のテキストノードは続いて並ぶので、最初と最後を探して切り出す
  const element = pick.node;
  const inside = new Map<Element, boolean>();
  const isInside = (el: Element | null): boolean => {
    if (!el) return false;
    if (el === element) return true;
    let v = inside.get(el);
    if (v === undefined) {
      v = isInside(composedParent(el));
      inside.set(el, v);
    }
    return v;
  };
  let first = -1;
  let last = -1;
  all.segments.forEach((seg, i) => {
    if (!isInside(seg.node.parentElement)) return;
    if (first < 0) first = i;
    last = i;
  });
  if (first < 0) return null;
  return { element, extracted: sliceExtracted(all, first, last) };
}

/** 要素がリンク（href のある a）の中にあるか。要素ごとにキャッシュする */
function isInLink(el: Element, cache: Map<Element, boolean>): boolean {
  let v = cache.get(el);
  if (v === undefined) {
    v = el.closest("a[href]") !== null;
    cache.set(el, v);
  }
  return v;
}

/** 親の要素。Shadow DOM の中ならホスト、同一オリジンの iframe の文書のルートなら iframe 要素 */
function composedParent(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const parent = el.parentNode;
  if (parent && parent.nodeType === Node.DOCUMENT_FRAGMENT_NODE) return (parent as ShadowRoot).host ?? null;
  if (parent && parent.nodeType === Node.DOCUMENT_NODE) {
    try {
      return (parent as Document).defaultView?.frameElement ?? null;
    } catch {
      return null;
    }
  }
  return null;
}
