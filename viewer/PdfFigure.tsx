// PDF の図（docs/viewer-spec.md 4.4）。ページに貼られた画像の外枠の部分を、画面に入る少し前に pdf.js で描いて <img> にする。
// 描く前は図の大きさの枠だけを置く（描いても下の行が動かない）。図には文字がないので、mojilytics の数は変わらない。
// 描けなかったときの説明には data-mojilytics-ui を付け、数えさせない

import { useEffect, useRef, useState } from "preact/hooks";
import type { PdfBox } from "@/src/core/pdf-text";
import type { PdfPageRenderer } from "@/src/shared/pdf-read";

/** PDF の 1pt を CSS の何ピクセルで表示するか（PDF の 72dpi を画面の 96dpi に。Chrome の PDF ビューアーの 100% と同じ） */
const CSS_PER_PT = 96 / 72;
/** 描く細かさの上限（devicePixelRatio。高い倍率の画面でも描く手間とメモリーを抑える） */
const MAX_DPR = 3;
/** 画面に入るどれだけ前から描くか（スクロールして見えたときに描き終えている） */
const AHEAD = "800px 0px";

/** 描く順番待ち（一度に 1 つずつ描く。多くの図が一度に画面に入っても、Worker を詰まらせない） */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

export function PdfFigure({ renderer, page, box }: { renderer: PdfPageRenderer | undefined; page: number; box: PdfBox }) {
  const ref = useRef<HTMLElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !renderer) return;
    let url: string | null = null;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        const scale = CSS_PER_PT * Math.min(window.devicePixelRatio || 1, MAX_DPR);
        void enqueue(() => (cancelled ? Promise.resolve(null) : renderer.render(page, box, scale))).then((blob) => {
          if (cancelled) return;
          if (!blob) {
            setFailed(true);
            return;
          }
          url = URL.createObjectURL(blob);
          setSrc(url);
        });
      },
      { rootMargin: AHEAD },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [renderer, page, box]);

  const width = (box[2] - box[0]) * CSS_PER_PT;
  const height = (box[3] - box[1]) * CSS_PER_PT;
  return (
    <figure
      ref={ref}
      class="pdf-figure"
      data-testid="pdf-figure"
      // 描く前は外枠の縦横の比で場所を取る（回したページの図は、描いた後に絵の比になる）
      style={{ width: `${width}px`, ...(!src && { aspectRatio: `${width} / ${height}` }) }}
    >
      {src && <img src={src} alt="PDF の図" />}
      {failed && (
        <span class="pdf-figure-failed" data-mojilytics-ui="">
          図を表示できませんでした。
        </span>
      )}
    </figure>
  );
}
