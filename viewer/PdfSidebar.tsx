// PDF のサイドバー（docs/viewer-page-view.md 3.8）。ページの縮小版（サムネイル）としおり。テキスト表示・ページ表示の両方で使う。
// - 欄の全体に data-mojilytics-ui を付け、mojilytics に数えさせない（ページ番号・しおりの題名は文書の文字ではない）
// - 縮小版は、欄の中で見えているものの近くだけを描き、遠くなったら捨てる（1,000 ページでもメモリーを使いすぎない）

import { useEffect, useRef, useState } from "preact/hooks";
import type { PdfLink } from "@/src/core/pdf-text";
import type { PdfOutlineItem, PdfPageRenderer } from "@/src/shared/pdf-read";
import type { PdfPageView } from "./loaders/pdf";
import { rotatedSize } from "./pdf-text-layer";

/** 縮小版の幅と、縦長のページの高さの上限（CSS の px） */
const THUMB_WIDTH = 120;
const THUMB_MAX_HEIGHT = 180;
const MAX_DPR = 2;
/** 描く縮小版（欄の上下 1 画面分まで）と、捨てる縮小版（3 画面分より遠く） */
const RENDER_MARGIN = "100% 0px";
const RELEASE_MARGIN = "300% 0px";

const fmt = (n: number) => n.toLocaleString("ja-JP");

/** 縮小版の大きさ（px） */
function thumbSize(page: PdfPageView, rotation: number): [number, number] {
  const [w, h] = rotatedSize(page.box, (page.rotate + rotation) % 360);
  if (!w || !h) return [THUMB_WIDTH, THUMB_WIDTH];
  const height = (THUMB_WIDTH * h) / w;
  return height <= THUMB_MAX_HEIGHT ? [THUMB_WIDTH, height] : [(THUMB_MAX_HEIGHT * w) / h, THUMB_MAX_HEIGHT];
}

export function PdfSidebar({
  pages,
  renderer,
  current,
  rotation,
  onPage,
  onLink,
}: {
  pages: PdfPageView[];
  renderer: PdfPageRenderer | undefined;
  /** 今のページ（0 から） */
  current: number;
  /** 利用者の回転（ページ表示のときだけ。縮小版も回す） */
  rotation: number;
  onPage: (page: number) => void;
  onLink: (link: Extract<PdfLink, { page: number }>) => void;
}) {
  const [tab, setTab] = useState<"thumbs" | "outline">("thumbs");
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  useEffect(() => {
    let live = true;
    setOutline([]);
    setTab("thumbs");
    void renderer?.outline().then((items) => {
      if (live) setOutline(items);
    });
    return () => {
      live = false;
    };
  }, [renderer]);
  const showOutline = tab === "outline" && outline.length > 0;
  return (
    <nav class="pdf-sidebar" aria-label="サイドバー" data-mojilytics-ui="" data-testid="pdf-sidebar">
      {outline.length > 0 && (
        <div class="sidebar-tabs view-switch" role="group" aria-label="サイドバーの中身">
          <button aria-pressed={!showOutline} onClick={() => setTab("thumbs")} data-testid="sidebar-thumbs">
            サムネイル
          </button>
          <button aria-pressed={showOutline} onClick={() => setTab("outline")} data-testid="sidebar-outline">
            しおり
          </button>
        </div>
      )}
      {showOutline ? (
        <div class="sidebar-body outline" data-testid="outline">
          <OutlineList items={outline} onLink={onLink} />
        </div>
      ) : (
        <Thumbnails pages={pages} renderer={renderer} current={current} rotation={rotation} onPage={onPage} />
      )}
    </nav>
  );
}

function OutlineList({ items, onLink }: { items: PdfOutlineItem[]; onLink: (link: Extract<PdfLink, { page: number }>) => void }) {
  return (
    <ul role="list">
      {items.map((item, k) => (
        <OutlineEntry key={k} item={item} onLink={onLink} />
      ))}
    </ul>
  );
}

function OutlineEntry({ item, onLink }: { item: PdfOutlineItem; onLink: (link: Extract<PdfLink, { page: number }>) => void }) {
  const [open, setOpen] = useState(item.open);
  const title = item.title || "（題名なし）";
  const link = item.link;
  return (
    <li>
      <div class="outline-row">
        {item.items.length > 0 ? (
          <button class="outline-toggle" aria-expanded={open} aria-label={open ? "閉じる" : "開く"} onClick={() => setOpen(!open)}>
            {open ? "▾" : "▸"}
          </button>
        ) : (
          <span class="outline-toggle" aria-hidden="true" />
        )}
        {link && "url" in link ? (
          <a class="outline-title" href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>
            {title}
          </a>
        ) : (
          <button class="outline-title" disabled={!link} title={title} onClick={() => link && onLink(link)} data-testid="outline-item">
            {title}
          </button>
        )}
      </div>
      {open && item.items.length > 0 && <OutlineList items={item.items} onLink={onLink} />}
    </li>
  );
}

function Thumbnails({
  pages,
  renderer,
  current,
  rotation,
  onPage,
}: {
  pages: PdfPageView[];
  renderer: PdfPageRenderer | undefined;
  current: number;
  rotation: number;
  onPage: (page: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useThumbImages(ref, renderer, pages, rotation);
  // 今のページの縮小版が欄の外にあれば、欄の中でだけスクロールする（scrollIntoView は文書もスクロールする）
  useEffect(() => {
    const list = ref.current;
    const item = list?.querySelectorAll<HTMLElement>(".thumb")[current];
    if (!list || !item) return;
    const top = item.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top - 8;
    else if (top + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + item.offsetHeight - list.clientHeight + 8;
  }, [current, pages.length > 0]);
  return (
    <div class="sidebar-body thumbs" ref={ref} data-testid="thumbs">
      {pages.map((page, i) => {
        const [w, h] = thumbSize(page, rotation);
        return (
          <button
            key={i}
            class="thumb"
            aria-current={i === current ? "page" : undefined}
            aria-label={`${fmt(i + 1)} ページ`}
            onClick={() => onPage(i)}
            data-testid="thumb"
          >
            <span class="thumb-image" style={{ width: `${w}px`, height: `${h}px` }} />
            <span class="thumb-number">{fmt(i + 1)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** 縮小版を描く。欄の中で見えているものの近くを、上から 1 つずつ描き、遠くなったら捨てる（PdfPages の usePageImages と同じ仕組み） */
function useThumbImages(ref: { current: HTMLElement | null }, renderer: PdfPageRenderer | undefined, pages: PdfPageView[], rotation: number) {
  useEffect(() => {
    const list = ref.current;
    if (!list || !renderer) return;
    const items = [...list.querySelectorAll<HTMLElement>(".thumb")];
    const boxOf = (i: number) => items[i]!.querySelector<HTMLElement>(".thumb-image")!;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const key = `${rotation}|${dpr}`;
    const near = new Set<number>();
    let disposed = false;
    let busy: { cancel(): void } | null = null;
    const next = () => {
      if (busy || disposed) return;
      const i = [...near].filter((k) => boxOf(k).dataset.key !== key).sort((a, b) => a - b)[0];
      if (i === undefined) return;
      const page = pages[i]!;
      const [w] = rotatedSize(page.box, (page.rotate + rotation) % 360);
      const [tw] = thumbSize(page, rotation);
      const canvas = document.createElement("canvas");
      const task = renderer.renderPage(i, canvas, w > 0 ? (tw / w) * dpr : dpr, rotation);
      busy = task;
      void task.promise.then((ok) => {
        busy = null;
        if (disposed) return;
        const box = boxOf(i);
        if (ok && near.has(i)) {
          box.replaceChildren(canvas);
          box.dataset.key = key;
        } else if (!ok) box.dataset.key = key; // 描けなかった縮小版は描き直さない（白いまま）
        next();
      });
    };
    const index = (el: Element) => items.indexOf(el as HTMLElement);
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
      { root: list, rootMargin: RENDER_MARGIN },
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
      { root: list, rootMargin: RELEASE_MARGIN },
    );
    for (const item of items) {
      renderObserver.observe(item);
      releaseObserver.observe(item);
    }
    return () => {
      disposed = true;
      busy?.cancel();
      renderObserver.disconnect();
      releaseObserver.disconnect();
    };
  }, [renderer, pages, rotation]);
}
