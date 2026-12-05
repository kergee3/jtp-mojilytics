// ページのテキストを抽出する（spec 3 章）。

export interface ExtractOptions {
  /** ルビ（rt, rp）を含める */
  includeRuby: boolean;
  /** visibility:hidden のテキストを含める（display:none は常に除外） */
  includeHidden: boolean;
}

export const DEFAULT_EXTRACT_OPTIONS: ExtractOptions = { includeRuby: false, includeHidden: false };

export interface TextSegment {
  node: Text;
  /** 連結文字列上の開始位置（UTF-16 単位） */
  start: number;
  end: number;
  /**
   * テキストノードの中で、このセグメントが始まる位置（UTF-16 単位）。ふつうは 0。
   * 選択部分を分析するとき、選択の端のノードは途中から（途中まで）しか数えない
   */
  nodeStart: number;
}

export interface Extracted {
  /** 全テキストノードの連結（ノード境界に区切り記号は入れない） */
  text: string;
  segments: TextSegment[];
}

/** 拡張機能自身が挿入する要素に付ける属性。抽出の対象から外す */
export const OWN_UI_ATTR = "data-mojilytics-ui";

/** 中身を抽出しない要素（localName。SVG の style も対象） */
const EXCLUDED = new Set(["script", "style", "noscript", "template", "textarea", "select", "object"]);
const RUBY_ANNOTATION = new Set(["rt", "rp"]);

/**
 * ページのテキストを抽出する。range を渡すと、その範囲（選択部分）の中の文字だけを抽出する。
 * 範囲の中でも、除外する要素・非表示・ルビの規則は同じ。範囲の中の Shadow DOM は、ホストが範囲にすっかり入っていれば中身を数える。
 * 範囲の中の iframe の中身は数えない（選択の色が付かず、コピーにも入らないため）
 */
export function extractText(doc: Document, options: ExtractOptions = DEFAULT_EXTRACT_OPTIONS, range?: Range | null): Extracted {
  const segments: TextSegment[] = [];
  const parts: string[] = [];
  let length = 0;
  const visibleCache = new Map<Element, boolean>();

  const styleOf = (el: Element) => (el.ownerDocument.defaultView ?? window).getComputedStyle(el);

  /** 要素が自分の中身を描かないか（content-visibility:hidden、hidden="until-found"、閉じた details） */
  const skipsContents = (el: Element, style: CSSStyleDeclaration = styleOf(el)): boolean =>
    style.contentVisibility === "hidden" || (el.localName === "details" && !(el as HTMLDetailsElement).open);

  /** display:contents でない、いちばん近い祖先（Shadow DOM の中ならホストまでたどる） */
  const boxAncestor = (el: Element): Element | null => {
    let p: Node | null = el.parentNode;
    while (p) {
      if (p.nodeType === Node.ELEMENT_NODE) {
        if (styleOf(p as Element).display !== "contents") return p as Element;
        p = p.parentNode;
      } else if (p.nodeType === Node.DOCUMENT_FRAGMENT_NODE && (p as ShadowRoot).host) {
        // iframe の中の ShadowRoot は別の window のものなので、instanceof ではなく nodeType で判定する
        p = (p as ShadowRoot).host;
      } else return null;
    }
    return null;
  };

  /** テキストノードの親要素の下の文字が表示されるか（visibility と、中身を描かない祖先） */
  const isTextVisible = (parent: Element): boolean => {
    if (options.includeHidden) return true;
    let v = visibleCache.get(parent);
    if (v === undefined) {
      const style = styleOf(parent);
      const box = style.display === "contents" ? boxAncestor(parent) : parent;
      // 親要素のスタイルは読んだものを使い回す（計算済みスタイルの取得を 1 回で済ませる）
      v = style.visibility === "visible" && !(box && skipsContents(box, box === parent ? style : undefined));
      visibleCache.set(parent, v);
    }
    return v;
  };

  /** Shadow DOM のホストごとの、slot に割り当てられた子ノード */
  const slottedCache = new Map<Element, ReadonlySet<Node> | null>();
  /**
   * テキストノードが描かれるか（Shadow DOM のホストの直下のとき）。Shadow DOM を持つ要素の子は、slot に割り当てられた
   * ものだけが描かれる。GitHub の <relative-time> は、画面の「3 hours ago」を Shadow DOM の中に描き、子のテキスト
   * 「Dec 3, 2026」は描かない。要素の子は checkVisibility() で除けるが、テキストノードはここで判定する。
   * closed の Shadow DOM では Text.assignedSlot が null になるので、slot の assignedNodes() から集める
   */
  const isSlotted = (text: Text, parent: Element): boolean => {
    if (options.includeHidden) return true;
    let set = slottedCache.get(parent);
    if (set === undefined) {
      const shadow = shadowRootOf(parent);
      set = shadow ? new Set([...shadow.querySelectorAll("slot")].flatMap((s) => s.assignedNodes())) : null;
      slottedCache.set(parent, set);
    }
    return set === null || set.has(text);
  };

  /** 要素を子孫ごと除外するか */
  const isExcluded = (el: Element): boolean => {
    const name = el.localName;
    if (EXCLUDED.has(name) || el.hasAttribute(OWN_UI_ATTR)) return true;
    if (!options.includeRuby && RUBY_ANNOTATION.has(name)) return true;
    // display:none の要素と、中身を描かない祖先（content-visibility:hidden、閉じた details）の中の要素は、子孫ごと除外する。
    // visibility:hidden は子孫で visible に戻せるので、ここでは除外せずテキストノードごとに判定する
    if (options.includeHidden || el.checkVisibility()) return false;
    // display:contents の要素は箱を持たないので checkVisibility() が偽になるが、中身は表示される。
    // ただし、割り当てのある slot の代替の中身と、中身を描かない要素の直下は表示されない
    if (styleOf(el).display !== "contents") return true;
    if (el.localName === "slot" && (el as HTMLSlotElement).assignedNodes().length > 0) return true;
    const box = boxAncestor(el);
    return box !== null && skipsContents(box);
  };

  /** clip を渡すと、その範囲に入る部分だけを抽出する */
  const walk = (root: Node, clip: Range | null = null) => {
    const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (clip && !clip.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        const el = node as Element;
        const name = el.localName;
        if (name === "iframe" || name === "frame") return NodeFilter.FILTER_ACCEPT; // 中身は下で別に走査する
        return isExcluded(el) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node as Text;
        const data = text.data;
        // 空白だけのテキストノード（HTML のインデントなど）は数えない
        if (!data || !/\S/.test(data)) continue;
        const parent = text.parentElement;
        if (parent && (!isTextVisible(parent) || !isSlotted(text, parent))) continue;
        // 範囲の端のノードは、範囲に入る部分だけ
        const from = clip && text === clip.startContainer ? clip.startOffset : 0;
        const to = clip && text === clip.endContainer ? clip.endOffset : data.length;
        if (from >= to) continue;
        const piece = from === 0 && to === data.length ? data : data.slice(from, to);
        segments.push({ node: text, start: length, end: length + piece.length, nodeStart: from });
        parts.push(piece);
        length += piece.length;
        continue;
      }
      const el = node as Element;
      if (el.localName === "iframe" || el.localName === "frame") {
        if (clip) continue; // 選択部分の中の iframe は数えない
        // 同一オリジンの iframe だけ走査する。クロスオリジンは contentDocument が null になる
        try {
          const body = (el as HTMLIFrameElement).contentDocument?.body;
          if (body) walk(body);
        } catch {
          /* アクセスできない iframe は対象外 */
        }
        continue;
      }
      const shadow = shadowRootOf(el);
      if (shadow && (!clip || containsNode(clip, el))) walk(shadow);
    }
  };

  if (range) {
    // 範囲の共通の祖先から走査する。祖先が除外する要素の中なら、何も数えない
    const common = range.commonAncestorContainer;
    const root = common.nodeType === Node.TEXT_NODE || common.nodeType === Node.CDATA_SECTION_NODE ? common.parentNode : common;
    if (root && !isInsideExcluded(root, isExcluded)) walk(root, range);
  } else if (doc.body) walk(doc.body);
  return { text: parts.join(""), segments };
}

/** 要素の Shadow DOM（open と closed）。なければ null */
export function shadowRootOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  // closed の Shadow DOM は拡張機能の API でだけ取得できる。Shadow DOM を持てるのは HTML の要素だけで、
  // SVG などの要素を渡すと例外になる（iframe 内の要素は instanceof HTMLElement が偽になるので名前空間で判定）
  if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") return null;
  try {
    return (globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el as HTMLElement) as ShadowRoot | null) ?? null;
  } catch {
    return null;
  }
}

/** node（を含む要素）かその祖先（Shadow DOM のホストを含む）が、除外する要素か */
function isInsideExcluded(node: Node, isExcluded: (el: Element) => boolean): boolean {
  for (let n: Node | null = node; n; ) {
    if (n.nodeType === Node.ELEMENT_NODE && isExcluded(n as Element)) return true;
    n = n.parentNode ?? (n instanceof ShadowRoot || n.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? (n as ShadowRoot).host ?? null : null);
  }
  return false;
}

/** node が range にすっかり入っているか */
function containsNode(range: Range, node: Node): boolean {
  const r = node.ownerDocument!.createRange();
  r.selectNode(node);
  return range.compareBoundaryPoints(Range.START_TO_START, r) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, r) >= 0;
}

/** 連結文字列上の位置 [start, end) に対応する Range を作る */
export function rangeOf(extracted: Extracted, start: number, end: number): Range | null {
  const s = findSegment(extracted.segments, start, false);
  const e = findSegment(extracted.segments, end, true);
  if (!s || !e) return null;
  const range = s.node.ownerDocument.createRange();
  range.setStart(s.node, s.nodeStart + start - s.start);
  range.setEnd(e.node, e.nodeStart + end - e.start);
  return range;
}

/**
 * 連結文字列上の位置 pos の文字が画面の中央に来るようにスクロールする。
 * ifHidden のときは、その文字がもう画面に見えていればスクロールしない
 */
export function scrollToOffset(ex: Extracted, pos: number, { ifHidden = false } = {}) {
  const seg = findSegment(ex.segments, pos, false);
  if (!seg) return;
  const el = seg.node.parentElement;
  if (!el) return;
  const doc = seg.node.ownerDocument;
  const win = doc.defaultView;
  const range = doc.createRange();
  const offset = seg.nodeStart + pos - seg.start;
  range.setStart(seg.node, offset);
  range.setEnd(seg.node, Math.min(offset + 1, seg.node.length));
  // iframe の中の文字は、iframe 自体が画面外のこともあるので、見えているかを判定せずにスクロールする
  if (ifHidden && win && !win.frameElement && isInViewport(range.getBoundingClientRect(), win)) return;
  // スクロールできる親要素（とその外側）を動かしてから、文字の位置で細かく合わせる
  el.scrollIntoView({ block: "center", inline: "nearest" });
  const rect = range.getBoundingClientRect();
  if (win && rect.height > 0) win.scrollBy({ top: rect.top - win.innerHeight / 2 });
}

function isInViewport(rect: DOMRect, win: Window): boolean {
  return rect.height > 0 && rect.top >= 0 && rect.left >= 0 && rect.bottom <= win.innerHeight && rect.right <= win.innerWidth;
}

/** 位置 pos を含むセグメントを二分探索で探す。isEnd のときは pos === end のセグメントも対象にする */
function findSegment(segments: TextSegment[], pos: number, isEnd: boolean): TextSegment | undefined {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid]!;
    if (isEnd ? pos <= seg.start : pos < seg.start) hi = mid - 1;
    else if (isEnd ? pos > seg.end : pos >= seg.end) lo = mid + 1;
    else return seg;
  }
  return undefined;
}
