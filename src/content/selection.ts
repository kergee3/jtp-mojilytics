// ページで選択している範囲（spec 3.4）。選択部分を分析するときに使う。
//
// - 最上位の文書で選択していなければ、フォーカスのある同一オリジンの iframe の選択を見る
// - Selection.getRangeAt() は選択そのものの Range を返す（選択を変えると一緒に変わる）ので、複製して持つ
// - Shadow DOM の中の選択は、getComposedRanges()（Chrome 137 以降）が使えれば、その中の位置で持つ

import { shadowRootOf } from "./extract";

/** 選択の変化を調べるまで待つ時間（ms）。ドラッグで選んでいる間は待つ */
const SELECTION_DEBOUNCE_MS = 300;

/** いま選択している範囲（複製）。選択がない（カーソルだけ）なら null */
export function currentSelectionRange(): Range | null {
  let doc: Document | null = document;
  for (let depth = 0; doc && depth < 10; depth++) {
    const range = selectionRangeOf(doc);
    if (range) return range;
    const active: Element | null = doc.activeElement;
    doc = null;
    if (active && (active.localName === "iframe" || active.localName === "frame")) {
      try {
        doc = (active as HTMLIFrameElement).contentDocument; // クロスオリジンなら null
      } catch {
        doc = null;
      }
    }
  }
  return null;
}

/** 前回分析した範囲を、選択がないときの「再分析」に使えるか（ページから消えていない・空でない） */
export function isUsableRange(range: Range | null): range is Range {
  return !!range && !range.collapsed && range.startContainer.isConnected && range.endContainer.isConnected;
}

/**
 * 分析した範囲と違う範囲を選んだら、1 回だけ onChange を呼ぶ。選択を解除しただけ（クリックなど）では呼ばない。
 * 異体字ポップアップを開くクリックでも選択は解除されるため。戻り値は監視をやめる関数
 */
export function watchSelection(range: Range, onChange: () => void): () => void {
  const docs = new Set<Document>([document, range.startContainer.ownerDocument ?? document]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    const now = currentSelectionRange();
    if (!now || sameRange(now, range)) return;
    stop();
    onChange();
  };
  const onSelectionChange = () => {
    clearTimeout(timer);
    timer = setTimeout(check, SELECTION_DEBOUNCE_MS);
  };
  const stop = () => {
    clearTimeout(timer);
    for (const doc of docs) doc.removeEventListener("selectionchange", onSelectionChange);
  };
  for (const doc of docs) doc.addEventListener("selectionchange", onSelectionChange);
  return stop;
}

function sameRange(a: Range, b: Range): boolean {
  return a.startContainer === b.startContainer && a.startOffset === b.startOffset && a.endContainer === b.endContainer && a.endOffset === b.endOffset;
}

function selectionRangeOf(doc: Document): Range | null {
  const sel = doc.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const range = sel.getRangeAt(0).cloneRange();
  return composedRange(sel, range) ?? range;
}

type ComposedSelection = Selection & { getComposedRanges?: (options: { shadowRoots: ShadowRoot[] }) => StaticRange[] };

/**
 * 選択の両端が同じ Shadow DOM の中にあれば、その中の Range を返す。
 * getRangeAt() は Shadow DOM の中の選択を、ホストを囲む範囲に直して返すことがあるため
 */
function composedRange(sel: Selection, range: Range): Range | null {
  const get = (sel as ComposedSelection).getComposedRanges;
  if (!get) return null;
  const shadowRoots = shadowRootsIn(range.commonAncestorContainer);
  if (shadowRoots.length === 0) return null;
  try {
    const [r] = get.call(sel, { shadowRoots });
    if (!r || r.collapsed || r.startContainer.getRootNode() !== r.endContainer.getRootNode()) return null;
    if (r.startContainer === range.startContainer && r.endContainer === range.endContainer) return null; // Shadow DOM の外
    const live = (r.startContainer.ownerDocument ?? document).createRange();
    live.setStart(r.startContainer, r.startOffset);
    live.setEnd(r.endContainer, r.endOffset);
    return live;
  } catch {
    return null;
  }
}

/** node の子孫の Shadow DOM（入れ子のものを含む） */
function shadowRootsIn(node: Node): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  const visit = (root: Node) => {
    const doc = root.ownerDocument ?? (root as Document);
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    for (let n = walker.currentNode; n; n = walker.nextNode()!) {
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      const shadow = shadowRootOf(n as Element);
      if (shadow) {
        roots.push(shadow);
        visit(shadow);
      }
    }
  };
  visit(node);
  return roots;
}
