// ページのテキストを抽出する（spec 3 章）。2.0.0 で wordlytics の抽出と 1 つにした（spec 3.3）。
//
// ブロックの境界: テキストノードごとに「ブロックの入れ物」（display が inline・contents・ruby 系以外の、いちばん近い祖先要素）を求め、
// 前のテキストノードと入れ物が違えば、連結文字列に改行を 1 字入れる。<br> や置換要素（<img> など）を通ったときも入れる。
// この改行はどのセグメントにも属さない仮の文字で、単語の区切りに使う（<li>Apple</li><li>Banana</li> を 1 語にしない）。
// 文字の集計では数えない（segmentText）。検索はブロックをまたいで一致しなくなる。
// ただし、CONTINUES_ATTR の付いたブロックに入るときは、改行を入れない（ビューアーの PDF の、ページをまたいで切れた行。spec 3.6）
//
// ソースの改行: 改行をつめる要素（white-space-collapse が collapse・preserve-spaces）の中のテキストノードの改行は、
// 画面では空白として描かれるので、連結するときに空白にする。長さを変えないので、位置と Range の対応は変わらない。
// どちらも空白・制御の 1 字なので、文字の集計は変わらない
//
// 読み上げ専用の文字: 1px の箱に切り抜く・字下げで画面の外に出す・文字の大きさを 0 にする、の形で隠した文字は、
// 画面に表示されないので、非表示の文字と同じく数えない（spec 3.1）

export interface ExtractOptions {
  /** ルビ（rt, rp）を含める */
  includeRuby: boolean;
  /** visibility:hidden のテキストと読み上げ専用の文字（spec 3.1）を含める（display:none は常に除外） */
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
  /** ブロックの入れ物（インラインでない、いちばん近い祖先）。本文の検出（spec 3.5）で、ブロックごとに文字を数えるのに使う */
  block: Element | null;
}

export interface Extracted {
  /** 全テキストノードの連結。ブロックの境界に改行（BLOCK_BREAK）を入れる。インライン要素の境界には何も入れない */
  text: string;
  segments: TextSegment[];
}

/** 拡張機能自身が挿入する要素に付ける属性。抽出の対象から外す */
export const OWN_UI_ATTR = "data-mojilytics-ui";
/**
 * 前のブロックの文字の続きであることを示す属性（spec 3.6・viewer-spec 4.4）。この属性の付いたブロックの入れ物に入るときは、
 * ブロックの境界の改行を入れない（間の要素の改行も入れない）。ビューアーが、PDF のページをまたいで切れた行
 * （「実現可能」＋「性」）の、次のページの最初の行に付ける。ページの区切り・ページの絵・文字の層の <svg> があっても、語がつながる
 */
export const CONTINUES_ATTR = "data-mojilytics-continues";

/** 中身を抽出しない要素（localName。SVG の style も対象） */
const EXCLUDED = new Set(["script", "style", "noscript", "template", "textarea", "select", "object"]);
const RUBY_ANNOTATION = new Set(["rt", "rp"]);

/** ソースの改行 */
const LINE_BREAKS = /[\n\r]/;
const LINE_BREAKS_ALL = /[\n\r]/g;
/** ブロックの境界に入れる文字（どのセグメントにも属さない） */
export const BLOCK_BREAK = "\n";
/** ブロックの入れ物とみなさない display（spec 3.5） */
const INLINE_DISPLAYS = new Set(["inline", "contents", "ruby", "ruby-base", "ruby-base-container", "ruby-text-container"]);
/** 通ったらブロックの境界とする要素（改行と、文字の流れを区切る置換要素など） */
const BREAKING_ELEMENTS = new Set(["br", "hr", "img", "iframe", "frame", "embed", "input", "button", "select", "textarea", "video", "audio", "canvas", "svg", "math"]);
/** 字下げで文字を画面の外に出したとみなす値（px。spec 3.1） */
const HIDING_TEXT_INDENT_PX = -999;
const CLIPPING_OVERFLOWS = new Set(["hidden", "clip"]);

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
  const collapseCache = new Map<Element, boolean>();
  const blockCache = new Map<Element, Element | null>();
  /** 前のテキストノードのブロックの入れ物（undefined はまだテキストがない） */
  let lastBlock: Element | null | undefined = undefined;
  let pendingBreak = false;

  /**
   * 計算済みスタイル（要素ごとにキャッシュする。値は生きているが、抽出の間はページを変えない）。
   * 読み上げ専用の文字の判定で祖先のスタイルも読むので、同じ要素で何度も取得しないようにする
   */
  const styleCache = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element) => {
    let s = styleCache.get(el);
    if (!s) {
      s = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
      styleCache.set(el, s);
    }
    return s;
  };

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

  /** テキストノードの親要素の下の文字が表示されるか（visibility と、中身を描かない祖先と、読み上げ専用の文字の隠し方） */
  const isTextVisible = (parent: Element): boolean => {
    if (options.includeHidden) return true;
    let v = visibleCache.get(parent);
    if (v === undefined) {
      const style = styleOf(parent);
      const box = style.display === "contents" ? boxAncestor(parent) : parent;
      // 親要素のスタイルは読んだものを使い回す（計算済みスタイルの取得を 1 回で済ませる）
      v =
        style.visibility === "visible" &&
        !(box && skipsContents(box, box === parent ? style : undefined)) &&
        // 文字の大きさは継承するので、親要素の値で決まる。祖先が 0 でも、子で大きさを戻していれば表示される
        // （inline-block の間の空白を消すために親を 0 にする書き方がある）ので、祖先はたどらない
        style.fontSize !== "0px" &&
        !indentsTextAway(blockOf(parent)) &&
        !isClippedAway(parent);
      visibleCache.set(parent, v);
    }
    return v;
  };

  /**
   * ブロックの入れ物が、字下げで文字を画面の左の外に出しているか（spec 3.1）。アイコンのボタンの中に名前を隠す書き方
   * （`text-indent: -9999px`）。text-indent は継承するので、入れ物の計算済みの値で決まる
   */
  const indentCache = new Map<Element, boolean>();
  const indentsTextAway = (block: Element | null): boolean => {
    if (!block) return false;
    let v = indentCache.get(block);
    if (v === undefined) {
      const indent = styleOf(block).textIndent;
      v = indent.endsWith("px") && parseFloat(indent) <= HIDING_TEXT_INDENT_PX;
      indentCache.set(block, v);
    }
    return v;
  };

  const clippedCache = new Map<Element, boolean>();
  /**
   * 要素か祖先（Shadow DOM のホストを含む）が、中身を切り抜いて見えなくしているか（spec 3.1）。
   * 祖先は offsetParent（配置した祖先）の列ではなく、すべてたどる。offsetParent の取得は position を読むより遅く、
   * MathML・SVG の要素は offsetParent を持たない（Wikipedia の数式の読み上げ用の MathML を数えてしまう）ため
   */
  const isClippedAway = (el: Element): boolean => {
    let v = clippedCache.get(el);
    if (v === undefined) {
      const p = el.parentElement ?? ((el.parentNode as ShadowRoot | null)?.host ?? null);
      v = clipsAway(el) || (p !== null && isClippedAway(p));
      clippedCache.set(el, v);
    }
    return v;
  };

  /**
   * 要素が中身を切り抜いて見えなくしているか。読み上げ専用の文字の隠し方（Bootstrap の visually-hidden、Tailwind の sr-only、
   * WordPress の screen-reader-text）: 面積 0 の clip・半分以上の inset の clip-path・1px 以下の箱で overflow を切る
   */
  const clipsAway = (el: Element): boolean => {
    const style = styleOf(el);
    // clip は絶対配置の要素にだけ効く。読み上げ専用の文字の隠し方は、どれも絶対配置にするので、ほかの要素はここで除く
    // （祖先すべてで読むので、ほとんどの要素では position の 1 つだけを読む）
    if (style.position !== "absolute" && style.position !== "fixed") return false;
    const inset = /^inset\(\s*([\d.]+)%/.exec(style.clipPath);
    if (inset && parseFloat(inset[1]!) >= 50) return true;
    if (isEmptyClip(style.clip)) return true;
    if (!CLIPPING_OVERFLOWS.has(style.overflowX) || !CLIPPING_OVERFLOWS.has(style.overflowY) || style.display === "contents") return false;
    // 幅と高さを読む（レイアウトを読む）のは、絶対配置で overflow を切る要素だけ
    const rect = el.getBoundingClientRect();
    return rect.width <= 1 && rect.height <= 1;
  };

  /**
   * ブロックの入れ物（インラインでない、いちばん近い祖先。Shadow DOM の中ならホストまでたどる）。
   * ルビ（rt）は、それ自身を入れ物とする（spec 3.5）
   */
  const blockOf = (el: Element): Element | null => {
    const hit = blockCache.get(el);
    if (hit !== undefined) return hit;
    let r: Element | null;
    if (el.localName === "rt" || !INLINE_DISPLAYS.has(styleOf(el).display)) r = el;
    else {
      const p = el.parentElement ?? ((el.parentNode as ShadowRoot | null)?.host ?? null);
      r = p ? blockOf(p) : null;
    }
    blockCache.set(el, r);
    return r;
  };

  /** 要素の直下のテキストの改行が、画面で空白として描かれるか */
  const collapsesBreaks = (parent: Element): boolean => {
    let v = collapseCache.get(parent);
    if (v === undefined) {
      const collapse = styleOf(parent).getPropertyValue("white-space-collapse");
      v = collapse === "collapse" || collapse === "preserve-spaces";
      collapseCache.set(parent, v);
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
        let piece = from === 0 && to === data.length ? data : data.slice(from, to);
        if (parent && LINE_BREAKS.test(piece) && collapsesBreaks(parent)) piece = piece.replace(LINE_BREAKS_ALL, " ");
        const block = parent ? blockOf(parent) : null;
        const continues = block !== lastBlock && !!block?.hasAttribute(CONTINUES_ATTR);
        if (lastBlock !== undefined && (block !== lastBlock || pendingBreak) && !continues) {
          parts.push(BLOCK_BREAK);
          length += BLOCK_BREAK.length;
        }
        lastBlock = block;
        pendingBreak = false;
        segments.push({ node: text, start: length, end: length + piece.length, nodeStart: from, block });
        parts.push(piece);
        length += piece.length;
        continue;
      }
      const el = node as Element;
      if (BREAKING_ELEMENTS.has(el.localName)) pendingBreak = true;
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

/**
 * セグメントの範囲の文字だけをつなげたもの。ブロックの境界の改行（どのセグメントにも属さない）を除く。
 * 文字の集計に使う（spec 3.3。1.3.0 の抽出の text と同じ文字になる）
 */
export function segmentText(ex: Extracted): string {
  return ex.segments.map((s) => ex.text.slice(s.start, s.end)).join("");
}

/**
 * 抽出結果のうち、first 番目から last 番目までのセグメントの部分を、1 つの抽出結果として切り出す（本文の検出。spec 3.5）。
 * 位置は切り出した部分の先頭からに直す。ある要素の中のテキストノードは、文書の順に走査するので続いて並ぶ
 */
export function sliceExtracted(extracted: Extracted, first: number, last: number): Extracted {
  const offset = extracted.segments[first]!.start;
  const end = extracted.segments[last]!.end;
  return {
    text: extracted.text.slice(offset, end),
    segments: extracted.segments.slice(first, last + 1).map((s) => ({ ...s, start: s.start - offset, end: s.end - offset })),
  };
}

/** 計算済みの clip が、面積 0 の矩形か（rect(0px, 0px, 0px, 0px)、rect(1px, 1px, 1px, 1px) など）。auto を含むものは違うとする */
function isEmptyClip(clip: string): boolean {
  const m = /^rect\((.*)\)$/.exec(clip);
  if (!m) return false;
  const [top, right, bottom, left] = m[1]!.split(/[\s,]+/).map((v) => (v.endsWith("px") ? parseFloat(v) : NaN));
  if ([top, right, bottom, left].some((v) => v === undefined || Number.isNaN(v))) return false;
  return bottom! <= top! || right! <= left!;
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
 * [start, end) の両端が、ブロックの境界の改行（どのセグメントにも属さない）にかかっていれば、その分だけ内側に寄せる。
 * 境界の改行だけなら null（検索の一致として数えない。spec 3.3）。境界の改行は、セグメントの間に多くても 1 字
 */
export function trimToSegments(extracted: Extracted, start: number, end: number): [number, number] | null {
  if (start < end && !findSegment(extracted.segments, start, false)) start++;
  if (start < end && !findSegment(extracted.segments, end, true)) end--;
  return start < end ? [start, end] : null;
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
  const boxes = scrollBoxesOf(el);
  // iframe の中の文字は、iframe 自体が画面外のこともあるので、見えているかを判定せずにスクロールする
  if (ifHidden && win && !win.frameElement && isShown(range.getBoundingClientRect(), boxes, win)) return;
  // スクロールできる親要素（とその外側。iframe の外も）を動かして、要素を画面に入れる。
  // ページの scroll-behavior: smooth でアニメーションすると、下で文字の位置を測れないので、すぐに動かす
  el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  // 要素が高い（長い段落・<br> で区切った 1 つのテキスト）と、上では要素の中央が出るだけなので、文字の位置で合わせ直す。
  // 内側のスクロールできる箱から順に、文字がその箱の中央に来るように動かし、最後に文書を動かす
  // （国会会議録のページは、文書がスクロールせず内側の箱だけがスクロールし、発言全体が 1 つのテキストノードに入っている）
  for (const box of boxes) {
    const rect = range.getBoundingClientRect();
    if (rect.height === 0) return;
    const area = box.getBoundingClientRect();
    box.scrollBy({ top: rect.top + rect.height / 2 - (area.top + box.clientTop + box.clientHeight / 2), behavior: "instant" });
  }
  const rect = range.getBoundingClientRect();
  if (win && rect.height > 0) win.scrollBy({ top: rect.top + rect.height / 2 - win.innerHeight / 2, behavior: "instant" });
}

const SCROLLABLE_OVERFLOWS = new Set(["auto", "scroll", "overlay"]);

/** el を囲む、縦にスクロールできる箱（内側から順。文書のスクロール（body・html）は含めない） */
function scrollBoxesOf(el: Element): Element[] {
  const boxes: Element[] = [];
  for (let box = layoutParent(el); box; box = layoutParent(box)) {
    if (box === box.ownerDocument.body || box === box.ownerDocument.documentElement) break;
    if (box.scrollHeight > box.clientHeight && SCROLLABLE_OVERFLOWS.has(getComputedStyle(box).overflowY)) boxes.push(box);
  }
  return boxes;
}

/** 表示の上での親。スロットに入った要素はスロット、Shadow DOM の中の一番外の要素はホスト */
function layoutParent(el: Element): Element | null {
  return el.assignedSlot ?? el.parentElement ?? ((el.parentNode as ShadowRoot | null)?.host ?? null);
}

/** 文字が画面に見えているか。内側のスクロールできる箱の中では、その箱の見えている部分にあるかも見る */
function isShown(rect: DOMRect, boxes: Element[], win: Window): boolean {
  if (!(rect.height > 0 && rect.top >= 0 && rect.left >= 0 && rect.bottom <= win.innerHeight && rect.right <= win.innerWidth)) return false;
  return boxes.every((box) => {
    const top = box.getBoundingClientRect().top + box.clientTop;
    return rect.top >= top && rect.bottom <= top + box.clientHeight;
  });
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
