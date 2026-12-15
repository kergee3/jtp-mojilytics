// PDF の行の書体（docs/viewer-spec.md 4.4。spec.md 3.6 の「書体」）。行は <p> のまま、書体の違う所を <b>・<i>・<u> と
// 大きさ・書体の種類の <span> で包む。どれもインラインの要素なので、mojilytics のブロックの境界にならず、数・単語・検索は変わらない。
// 字の形（PDF に埋め込まれたフォント）は使わず、端末のフォントのテキストで描く。
// リンク（spec.md 3.6 の「リンク」）は <a> で包む。Web のページは新しいタブで開き、同じ PDF のページへのリンクは
// data-pdf-page・data-pdf-top を付けて、App がその場所までスクロールする

import type { ComponentChildren } from "preact";
import type { PdfFontFamily, PdfLink, PdfRun } from "@/src/core/pdf-text";

/** 本文の字の大きさ（pt）と書体の種類。本文の大きさをビューアーの本文の大きさ（1em）にする */
export interface PdfBodyStyle {
  size: number;
  family?: PdfFontFamily;
}

/** 本文の大きさとみなす差（本文に対する比。10.5pt と 11pt を同じ大きさにする） */
const SAME_SIZE = 0.08;
/** 大きさの比の範囲（小さすぎる字・大きすぎる字を読める大きさにする） */
const MIN_SCALE = 0.75;
const MAX_SCALE = 2.5;

/** 本文に対する字の大きさの比（0.05 刻み）。大きさが分からなければ 1 */
export function scaleOf(size: number, body: number): number {
  if (!(size > 0) || !(body > 0)) return 1;
  const r = size / body;
  if (Math.abs(r - 1) < SAME_SIZE) return 1;
  return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, r)) * 20) / 20;
}

const FAMILY_CLASS: Record<PdfFontFamily, string> = { serif: "pdf-serif", "sans-serif": "pdf-sans", monospace: "pdf-mono" };

/** 書体の種類のクラス（本文の書体の種類。ページの入れ物に付ける） */
export const familyClass = (family: PdfFontFamily | undefined) => (family ? FAMILY_CLASS[family] : undefined);

/**
 * 行（書体がなければ文字だけ）。行の大きさは、行の中でいちばん多い大きさ（字の数で数える）。
 * continues なら、前のページの最後の行の続き（mojilytics がブロックの境界を入れず、ページをまたいだ語をつなぐ。viewer-spec 4.4）
 */
export function PdfLine({ text, runs, body, continues }: { text: string; runs: PdfRun[] | undefined; body: PdfBodyStyle; continues?: boolean }) {
  const mark = continues ? { "data-mojilytics-continues": "" } : undefined;
  if (!runs) return <p {...mark}>{text}</p>;
  const lineScale = scaleOf(mostSize(runs), body.size);
  return (
    <p {...mark} style={lineScale !== 1 ? { fontSize: `${lineScale}em` } : undefined}>
      {runs.map((run, k) => (
        <Run key={k} run={run} lineScale={lineScale} body={body} />
      ))}
    </p>
  );
}

function Run({ run, lineScale, body }: { run: PdfRun; lineScale: number; body: PdfBodyStyle }) {
  const s = run.style;
  let node: ComponentChildren = run.text;
  if (s.underline) node = <u>{node}</u>;
  if (s.italic) node = <i>{node}</i>;
  if (s.bold) node = <b>{node}</b>;
  // 行の大きさに対する比（行の <p> に行の大きさを付けているので）
  const scale = s.size > 0 ? scaleOf(s.size, body.size) / lineScale : 1;
  const family = s.family && s.family !== body.family ? FAMILY_CLASS[s.family] : undefined;
  if (Math.abs(scale - 1) > 0.001 || family) {
    node = (
      <span class={family} style={Math.abs(scale - 1) > 0.001 ? { fontSize: `${Math.round(scale * 1000) / 1000}em` } : undefined}>
        {node}
      </span>
    );
  }
  if (s.link) node = <PdfAnchor link={s.link}>{node}</PdfAnchor>;
  return <>{node}</>;
}

/** リンク。Web のページは新しいタブで開く。同じ PDF のページは、href を「#page-n」にし、行き先を data 属性に持つ */
function PdfAnchor({ link, children }: { link: PdfLink; children: ComponentChildren }) {
  if ("url" in link) {
    return (
      <a href={link.url} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  return (
    <a href={`#page-${link.page + 1}`} data-pdf-page={link.page} data-pdf-top={link.top}>
      {children}
    </a>
  );
}

function mostSize(runs: PdfRun[]): number {
  const counts = new Map<number, number>();
  for (const r of runs) {
    const n = r.text.replace(/\s/gu, "").length;
    if (n && r.style.size > 0) counts.set(r.style.size, (counts.get(r.style.size) ?? 0) + n);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}
