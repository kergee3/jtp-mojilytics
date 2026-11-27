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

export function extractText(doc: Document, options: ExtractOptions = DEFAULT_EXTRACT_OPTIONS): Extracted {
  const segments: TextSegment[] = [];
  const parts: string[] = [];
  let length = 0;
  const visibleCache = new Map<Element, boolean>();

  /** テキストノードの親要素が visibility:hidden でないか */
  const isTextVisible = (parent: Element): boolean => {
    if (options.includeHidden) return true;
    let v = visibleCache.get(parent);
    if (v === undefined) {
      v = (parent.ownerDocument.defaultView ?? window).getComputedStyle(parent).visibility === "visible";
      visibleCache.set(parent, v);
    }
    return v;
  };

  const shadowRootOf = (el: Element): ShadowRoot | null => {
    if (el.shadowRoot) return el.shadowRoot;
    // closed の Shadow DOM は拡張機能の API でだけ取得できる。Shadow DOM を持てるのは HTML の要素だけで、
    // SVG などの要素を渡すと例外になる（iframe 内の要素は instanceof HTMLElement が偽になるので名前空間で判定）
    if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") return null;
    try {
      return (globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el as HTMLElement) as ShadowRoot | null) ?? null;
    } catch {
      return null;
    }
  };

  const walk = (root: Node) => {
    const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        const el = node as Element;
        const name = el.localName;
        if (name === "iframe" || name === "frame") return NodeFilter.FILTER_ACCEPT; // 中身は下で別に走査する
        if (EXCLUDED.has(name) || el.hasAttribute(OWN_UI_ATTR)) return NodeFilter.FILTER_REJECT;
        if (!options.includeRuby && RUBY_ANNOTATION.has(name)) return NodeFilter.FILTER_REJECT;
        // display:none（と content-visibility:hidden）の要素は子孫ごと除外する。
        // visibility:hidden は子孫で visible に戻せるので、ここでは除外せずテキストノードごとに判定する
        if (!options.includeHidden && !el.checkVisibility()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node as Text;
        const data = text.data;
        // 空白だけのテキストノード（HTML のインデントなど）は数えない
        if (!data || !/\S/.test(data)) continue;
        const parent = text.parentElement;
        if (parent && !isTextVisible(parent)) continue;
        segments.push({ node: text, start: length, end: length + data.length });
        parts.push(data);
        length += data.length;
        continue;
      }
      const el = node as Element;
      if (el.localName === "iframe" || el.localName === "frame") {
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
      if (shadow) walk(shadow);
    }
  };

  if (doc.body) walk(doc.body);
  return { text: parts.join(""), segments };
}

/** 連結文字列上の位置 [start, end) に対応する Range を作る */
export function rangeOf(extracted: Extracted, start: number, end: number): Range | null {
  const s = findSegment(extracted.segments, start, false);
  const e = findSegment(extracted.segments, end, true);
  if (!s || !e) return null;
  const range = s.node.ownerDocument.createRange();
  range.setStart(s.node, start - s.start);
  range.setEnd(e.node, end - e.start);
  return range;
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
