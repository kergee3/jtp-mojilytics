// PDF のページ表示（docs/viewer-page-view.md）。ページの見た目は pdf.js で canvas に描き（画面の近くのページだけ）、
// その上に、見えない文字の層（SVG）を全ページ分置く。文字の層は、テキスト表示と同じ行・同じ文字・同じブロックの区切りなので、
// mojilytics の数はテキスト表示と同じになり、ハイライトはページの上のその字の位置に付く（3.1・3.2）。
// - つないだ行は 1 つの <text>（display: block。mojilytics のブロック）、元の断片ごとの字は <tspan>（インライン）にする。
//   見た目の行で切れた語も、mojilytics には続いた文字に見える
// - 拡大・回転では、<svg> の大きさと <g> の transform だけを変える。文字（テキストノード）は変えないので、mojilytics は数え直さない
// - ヘッダー・フッター・ページ番号の文字の層は <main> の外（PdfPageMargins）に置き、ページに重ねる（3.5）

import { memo } from "preact/compat";
import { useEffect, useRef } from "preact/hooks";
import type { PdfBlock, PdfPlace } from "@/src/core/pdf-text";
import type { PdfPageRenderer } from "@/src/shared/pdf-read";
import type { PdfPageView, PdfView } from "./loaders/pdf";
import { lineSpans, rotatedSize, rotationTransform, toPageBox, type LayerSpan, type Measure } from "./pdf-text-layer";
import { CSS_PER_PT } from "./pdf-view";

/** 文字の層の字の書体（style.css の .pv-text text と同じ）。字の幅を測るのに使う */
const LAYER_FONT = "sans-serif";

/** 字の幅（1px のとき）。端末のフォントで測り、覚えておく */
const widths = new Map<string, number>();
let context: CanvasRenderingContext2D | null = null;
const measure: Measure = (ch) => {
  let w = widths.get(ch);
  if (w === undefined) {
    context ??= document.createElement("canvas").getContext("2d");
    if (context) context.font = `100px ${LAYER_FONT}`;
    w = context ? context.measureText(ch).width / 100 : 1;
    widths.set(ch, w);
  }
  return w;
};

/** 描く細かさの上限（devicePixelRatio）と、1 枚の canvas のピクセルの数の上限 */
const MAX_DPR = 3;
const MAX_PIXELS = 16_000_000;
/** 描くページ（画面の上下 1 画面分まで）と、描いた絵を捨てるページ（画面から 3 画面分より遠く） */
const RENDER_MARGIN = "100% 0px";
const RELEASE_MARGIN = "300% 0px";
/** 拡大・回転を変えてから描き直すまでの間（ms。続けて変えている間は描き直さない） */
const RERENDER_DELAY = 150;

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

/** ページの大きさ（px）。ページの /Rotate と利用者の回転をかけたもの */
function pageSize(page: PdfPageView, scale: number, rotation: number): [number, number] {
  const [w, h] = rotatedSize(page.box, (page.rotate + rotation) % 360);
  return [w * scale, h * scale];
}

export const PdfPages = memo(function PdfPages({
  view,
  loading,
  percent,
  rotation,
}: {
  view: PdfView;
  loading: boolean;
  percent: number;
  rotation: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const scale = (percent / 100) * CSS_PER_PT;
  usePageImages(ref, view.renderer, view.pages, scale, rotation);
  return (
    <article
      ref={ref}
      class="pv-pages"
      data-testid="pv-pages"
      onMouseMove={hoverLink}
      onMouseLeave={() => markHover(null)}
      onClick={clickLink}
      // 読み込みの途中は mojilytics に数えさせない（テキスト表示と同じ。viewer-spec 4.4 の「読み込み」）
      data-mojilytics-ui={loading ? "" : undefined}
      aria-busy={loading ? "true" : undefined}
    >
      {view.pages.map((page, i) => {
        const turn = (page.rotate + rotation) % 360;
        const [w, h] = pageSize(page, scale, rotation);
        const [vw, vh] = rotatedSize(page.box, turn);
        return (
          <section key={i} class="pdf-page pv-page" data-page={i + 1} aria-label={`${i + 1} ページ`} style={{ width: px(w), height: px(h) }}>
            <div class="pv-image" aria-hidden="true" />
            {/* リンクの範囲は文字の層の下（字をドラッグで選べるように。字の上のクリックは linkUnder で渡す） */}
            {!loading && page.links.length > 0 && <PageLinks page={page} turn={turn} />}
            {/*
              文字の層は読み終えてから置く。読み込みの途中は数えない（上の data-mojilytics-ui）ので、途中の表示のたびに
              全ページの文字の層を作り直さない（読み込みを遅くする。docs/viewer-page-view.md 8 章）
            */}
            {!loading && (
              <svg class="pv-text" viewBox={`0 0 ${vw} ${vh}`} width="100%" height="100%" preserveAspectRatio="none">
                <g transform={rotationTransform(page.box, turn) || undefined}>
                  <PageText page={page} />
                </g>
              </svg>
            )}
          </section>
        );
      })}
    </article>
  );
});

/**
 * 文字の層の字の下にあるリンク（docs/viewer-page-view.md 3.4）。リンクの範囲は文字の層の下にあるので、字の上ではポインターの
 * 位置で探す。文字の層の上でなければ null（リンクの範囲そのものがポインターを受ける）
 */
function linkUnder(e: MouseEvent): HTMLAnchorElement | null {
  const target = e.target as Element | null;
  if (!target?.closest?.("svg.pv-text")) return null;
  const section = target.closest(".pv-page");
  for (const a of section?.querySelectorAll<HTMLAnchorElement>(".pv-links a") ?? []) {
    const r = a.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return a;
  }
  return null;
}

/** ポインターの下のリンクに印を付け（リンクの色）、ページのポインターを指の形にする */
let hovered: HTMLAnchorElement | null = null;
function markHover(a: HTMLAnchorElement | null) {
  if (a === hovered) return;
  if (hovered) {
    delete hovered.dataset.hover;
    delete hovered.closest<HTMLElement>(".pv-page")?.dataset.linkHover;
  }
  hovered = a;
  if (a) {
    a.dataset.hover = "";
    const section = a.closest<HTMLElement>(".pv-page");
    if (section) section.dataset.linkHover = "";
  }
}

const hoverLink = (e: MouseEvent) => {
  // ボタンを押したまま（ドラッグで選んでいる間）は、リンクの印を付けない
  markHover(e.buttons ? null : linkUnder(e));
};

/** 字の上のクリック（字を選んでいないとき）は、下のリンクを押したことにする（Chrome の PDF ビューアーと同じ） */
const clickLink = (e: MouseEvent) => {
  if (e.button !== 0 || e.defaultPrevented) return;
  const selection = getSelection();
  if (selection && !selection.isCollapsed) return;
  const a = linkUnder(e);
  if (!a) return;
  e.stopPropagation();
  a.click();
};

/** ヘッダー・フッター・ページ番号の文字の層。<main> の外で、ページと同じ大きさ・間隔の箱を並べ、ページに重ねる（3.5） */
export const PdfPageMargins = memo(function PdfPageMargins({ view, percent, rotation }: { view: PdfView; percent: number; rotation: number }) {
  const scale = (percent / 100) * CSS_PER_PT;
  return (
    <aside class="pv-margins" aria-label="ページの上下の文字（ヘッダー・フッター・ページ番号）" data-testid="pv-margins">
      <div class="pv-pages">
        {view.pages.map((page, i) => {
          const turn = (page.rotate + rotation) % 360;
          const [w, h] = pageSize(page, scale, rotation);
          const [vw, vh] = rotatedSize(page.box, turn);
          return (
            <div key={i} class="pv-page" style={{ width: px(w), height: px(h) }}>
              {page.headerFooter.length > 0 && (
                <svg class="pv-text" viewBox={`0 0 ${vw} ${vh}`} width="100%" height="100%" preserveAspectRatio="none">
                  <g transform={rotationTransform(page.box, turn) || undefined}>
                    <MarginText page={page} />
                  </g>
                </svg>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
});

/** ページの本文の文字の層（ページの中身が変わらなければ描き直さない。拡大・回転では描き直さない） */
const PageText = memo(function PageText({ page }: { page: PdfPageView }) {
  const lines: { text: string; places?: PdfPlace[] }[] = [];
  for (const block of page.blocks) lines.push(...linesOf(block));
  // 前のページから続く最初の行には、テキスト表示と同じく印を付ける（mojilytics がページをまたいだ語をつなぐ）
  return <>{lines.map((l, k) => <LayerLine key={k} text={l.text} places={l.places} page={page} continues={k === 0 && page.continued} />)}</>;
});

const MarginText = memo(function MarginText({ page }: { page: PdfPageView }) {
  return <>{page.headerFooter.map((text, k) => <LayerLine key={k} text={text} places={page.headerFooterPlaces[k]} page={page} />)}</>;
});

/** 並びの 1 つ（行・表・図）の、文字の層の行。テキスト表示の <p>（表はセルの行、線で描いた図は中の文字のまとまり）と同じ順・同じ文字 */
function linesOf(block: PdfBlock): { text: string; places?: PdfPlace[] }[] {
  if (typeof block === "string") return [{ text: block }];
  if ("runs" in block) return [{ text: block.text, ...(block.places && { places: block.places }) }];
  if ("box" in block) return (block.texts ?? []).map((t) => ({ text: t.text, ...(t.places && { places: t.places }) }));
  return block.rows.flatMap((row) => row.flatMap((cell) => cell.lines.map((text, k) => ({ text, ...(cell.places?.[k] && { places: cell.places[k] }) }))));
}

function LayerLine({ text, places, page, continues }: { text: string; places: PdfPlace[] | undefined; page: PdfPageView; continues?: boolean }) {
  const spans = lineSpans(text, places, page.box, measure);
  const mark = continues ? { "data-mojilytics-continues": "" } : undefined;
  // 1 つにまとまった行は <tspan> を使わず、<text> に字の位置を付ける（要素を減らす）
  const only = spans.length === 1 && spans[0]!.xs ? spans[0]! : null;
  if (only) {
    return (
      <text class="pv-line" {...mark} {...glyphAttributes(only)}>
        {only.text}
      </text>
    );
  }
  return (
    <text class="pv-line" {...mark}>
      {spans.map((s, k) => (
        <Span key={k} span={s} />
      ))}
    </text>
  );
}

/** 字の位置・大きさ・字間・回転の属性（<text>・<tspan>） */
function glyphAttributes(span: LayerSpan) {
  return {
    x: span.xs!.join(" "),
    y: span.ys!.join(" "),
    "font-size": span.size,
    "letter-spacing": span.spacing || undefined,
    rotate: span.rotate ? span.rotate : undefined,
  };
}

function Span({ span }: { span: LayerSpan }) {
  if (!span.xs) return <tspan>{span.text}</tspan>;
  return <tspan {...glyphAttributes(span)}>{span.text}</tspan>;
}

/** リンクの範囲（透明な <a>）。Web のページは新しいタブで開き、同じ PDF のページは App がその場所までスクロールする（3.4） */
function PageLinks({ page, turn }: { page: PdfPageView; turn: number }) {
  const [vw, vh] = rotatedSize(page.box, turn);
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  return (
    <div class="pv-links" data-mojilytics-ui="">
      {page.links.map(({ box, link }, k) => {
        const [l, t, r, b] = toPageBox(page.box, turn, box);
        const style = { left: pct(l, vw), top: pct(t, vh), width: pct(r - l, vw), height: pct(b - t, vh) };
        return "url" in link ? (
          <a key={k} href={link.url} target="_blank" rel="noopener noreferrer" style={style} title={link.url} aria-label={link.url} />
        ) : (
          <a
            key={k}
            href={`#page-${link.page + 1}`}
            data-pdf-page={link.page}
            data-pdf-top={link.top}
            style={style}
            title={`${link.page + 1} ページへ`}
            aria-label={`${link.page + 1} ページへ`}
          />
        );
      })}
    </div>
  );
}

/**
 * ページの絵を描く（3.3）。画面の上下 1 画面分までのページを、画面の中央に近いものから 1 つずつ描き、画面から 3 画面分より
 * 遠くなったページの絵は捨てる。拡大・回転を変えたら、今の絵を CSS で引き伸ばして見せたまま、描き直す
 */
function usePageImages(
  ref: { current: HTMLElement | null },
  renderer: PdfPageRenderer | undefined,
  pages: PdfPageView[],
  scale: number,
  rotation: number,
) {
  useEffect(() => {
    const article = ref.current;
    if (!article || !renderer) return;
    const sections = [...article.querySelectorAll<HTMLElement>(":scope > .pv-page")];
    const boxOf = (i: number) => sections[i]!.querySelector<HTMLElement>(".pv-image")!;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const key = `${scale.toFixed(4)}|${rotation}|${dpr}`;
    const near = new Set<number>();
    let disposed = false;
    let busy: { cancel(): void } | null = null;

    const next = () => {
      if (busy || disposed) return;
      const center = window.innerHeight / 2;
      const distance = (i: number) => {
        const r = sections[i]!.getBoundingClientRect();
        return Math.abs((r.top + r.bottom) / 2 - center);
      };
      const todo = [...near].filter((i) => boxOf(i).dataset.key !== key).sort((a, b) => distance(a) - distance(b));
      const i = todo[0];
      if (i === undefined) return;
      const page = pages[i]!;
      const [w, h] = rotatedSize(page.box, (page.rotate + rotation) % 360);
      const s = Math.min(scale * dpr, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
      const canvas = document.createElement("canvas");
      const task = renderer.renderPage(i, canvas, s, rotation);
      busy = task;
      void task.promise.then((ok) => {
        busy = null;
        if (disposed) return;
        const box = boxOf(i);
        if (ok && near.has(i)) {
          box.replaceChildren(canvas);
          box.dataset.key = key;
        } else if (!ok) box.dataset.key = key; // 描けなかったページは描き直さない（白いまま）
        next();
      });
    };

    const index = (el: Element) => sections.indexOf(el as HTMLElement);
    const renderObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const i = index(e.target);
          if (i < 0) continue;
          if (e.isIntersecting) near.add(i);
          else near.delete(i);
        }
        next();
      },
      { rootMargin: RENDER_MARGIN },
    );
    const releaseObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) continue;
          const i = index(e.target);
          if (i < 0) continue;
          const box = boxOf(i);
          box.replaceChildren();
          delete box.dataset.key;
        }
      },
      { rootMargin: RELEASE_MARGIN },
    );
    // 拡大・回転を続けて変えている間は描き直さない
    const timer = setTimeout(() => {
      for (const s of sections) {
        renderObserver.observe(s);
        releaseObserver.observe(s);
      }
    }, RERENDER_DELAY);
    return () => {
      disposed = true;
      clearTimeout(timer);
      busy?.cancel();
      renderObserver.disconnect();
      releaseObserver.disconnect();
    };
  }, [renderer, pages, scale, rotation]);
}
