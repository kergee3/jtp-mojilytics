// ワードクラウド（spec 17 章）。一覧（WordList）の「一覧｜クラウド」で切り替え、絞り込み後の上位 100 行を描く。
// 描く領域は、パネルの幅と、パネルで見えている高さ（2.0.0 で、見えている高さを埋めるようにした）。
// 配置の計算は src/core/word/cloud-layout.ts、配色と画像の SVG は src/core/word/cloud-style.ts。文字の幅は canvas の measureText() で測る。
// 語は太字のボタン（SVG の <text> に role="button"・tabindex）で、クリック・Enter で一覧と同じようにハイライトする。
// 配色（カラフル・夜空・グラデーション・品詞）は設定に保存する。
// 「画像を保存」で、表示中のクラウドを PNG（2 倍の解像度、配色の背景）で保存する。

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ListMode, Row } from "@/src/core/word/aggregate";
import { layoutCloud } from "@/src/core/word/cloud-layout";
import {
  CLOUD_PALETTES,
  GRADIENT_FROM,
  GRADIENT_TO,
  GROUP_ORDER,
  POS_COLORS,
  PALETTE_BACKGROUND,
  cloudSvgMarkup,
  colorGroup,
  groupLabel,
  wordColors,
  type CloudPalette,
} from "@/src/core/word/cloud-style";
import { csvFileName, csvTabLabel } from "@/src/core/word/export";
import type { PhraseSize } from "@/src/core/word/phrases";
import { isPlainClick, type PickHandlers } from "./WordList";

/** クラウドに描く行の数 */
export const CLOUD_WORDS = 100;
/** パネルの幅が変わってから配置し直すまでの時間（ms） */
const RELAYOUT_MS = 200;
/** 結果の表示を消すまでの時間（ms） */
const TOAST_MS = 2000;
/** PNG の解像度（表示の何倍か） */
const PNG_SCALE = 2;
/** ハイライト中の語を囲む枠の、語の外接矩形からの広がり（px。配置での語の間の余白と同じ） */
const FRAME = 2;
/** クラウドの下に残す高さ（px。パネルの下の余白・凡例・枠の線） */
const BOTTOM_SPACE = 40;

/**
 * クラウドを描く領域: 幅は枠の中の幅、高さはパネルの見えている高さのうち、枠の上端より下の部分（
 * スクロールしていないときの位置で測る）。サイドパネルは CSS の zoom で拡大しているので、画面の px を枠の CSS の px に直す
 */
function cloudArea(box: HTMLElement): { width: number; height: number } {
  const rect = box.getBoundingClientRect();
  const scale = box.offsetWidth > 0 ? rect.width / box.offsetWidth : 1;
  const visible = (window.innerHeight - (rect.top + window.scrollY)) / scale - BOTTOM_SPACE;
  return { width: box.clientWidth, height: Math.max(0, Math.round(visible)) };
}

/** SVG を canvas に描いて PNG にし、<a download> で保存する（downloads 権限は使わない） */
async function savePng(markup: string, width: number, height: number, background: string, fileName: string): Promise<void> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * PNG_SCALE);
  canvas.height = Math.ceil(height * PNG_SCALE);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("PNG にできませんでした");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** 幅を測る文字の大きさ（px）。大きな字で測るより速く、幅は大きさに比例する */
const MEASURE_PX = 14;

/** 文字の幅を測る関数。語ごとに MEASURE_PX での幅を測っておき、大きさに比例させる（太字で測り、ハイライトで太字にしても重ならないようにする） */
function makeMeasure(fontFamily: string): (text: string, fontSize: number) => number {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `bold ${MEASURE_PX}px ${fontFamily}`;
  const cache = new Map<string, number>();
  return (text, fontSize) => {
    let w = cache.get(text);
    if (w === undefined) {
      w = ctx.measureText(text).width;
      cache.set(text, w);
    }
    return (w * fontSize) / MEASURE_PX;
  };
}

interface Props extends PickHandlers {
  /** 絞り込み後の行（回数の多い順）。上位 CLOUD_WORDS 行を描く */
  rows: Row[];
  mode: ListMode;
  phraseSize: PhraseSize;
  /** 分析したページの URL（画像のファイル名に使う） */
  pageUrl: string;
  /** 配色（設定に保存する） */
  palette: CloudPalette;
  onPalette: (p: CloudPalette) => void;
}

export function WordCloud({ rows, mode, phraseSize, pageUrl, palette, onPalette, pick, onPick }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [fontFamily, setFontFamily] = useState("");
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);

  // 描く領域はパネルの幅と見えている高さ。最初はすぐに、その後はパネルの大きさが変わってから 200ms 待って配置し直す
  // （クラウドを描くと枠の高さが変わるので、領域が同じなら配置し直さない）
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => {
      const next = cloudArea(box);
      setArea((a) => (a.width === next.width && a.height === next.height ? a : next));
    };
    update();
    setFontFamily(getComputedStyle(box).fontFamily);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(update, RELAYOUT_MS);
    };
    const observer = new ResizeObserver(later);
    observer.observe(box);
    window.addEventListener("resize", later);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", later);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const top = useMemo(() => rows.slice(0, CLOUD_WORDS), [rows]);
  const measure = useMemo(() => (fontFamily ? makeMeasure(fontFamily) : null), [fontFamily]);
  const cloud = useMemo(() => {
    if (!measure || area.width <= 0) return null;
    const t = performance.now();
    const layout = layoutCloud(
      top.map((r) => ({ text: r.key, count: r.count })),
      { width: area.width, height: area.height, measure },
    );
    return { layout, ms: performance.now() - t };
  }, [top, area, measure]);

  const fills = useMemo(() => wordColors(palette, mode, top), [palette, mode, top]);
  const background = PALETTE_BACKGROUND[palette];
  // 凡例は品詞の配色（クラウドにある区分だけ）とグラデーションだけ。ほかの配色の色には意味がない
  const legend = useMemo(() => {
    if (palette !== "pos") return [];
    const groups = new Set(top.map((r) => colorGroup(mode, r)));
    return GROUP_ORDER.filter((g) => groups.has(g));
  }, [palette, mode, top]);
  const placed = cloud?.layout.words.length ?? 0;
  const unit = mode === "phrases" ? "件" : "語";
  const head = `${rows.length > CLOUD_WORDS ? "上位 " : ""}${top.length.toLocaleString("ja-JP")} ${unit}`;
  const note = !cloud ? "" : placed < top.length ? `${head}のうち ${placed.toLocaleString("ja-JP")} ${unit}を表示` : `${head}を表示`;

  const saveImage = async () => {
    if (!cloud) return;
    const { layout } = cloud;
    try {
      const markup = cloudSvgMarkup(
        layout,
        layout.words.map((w) => fills[w.index]!),
        background,
        fontFamily,
      );
      await savePng(markup, layout.width, layout.height, background, csvFileName(pageUrl, csvTabLabel(mode, phraseSize), new Date(), "png"));
      setToast({ text: "画像を保存しました", error: false });
    } catch {
      setToast({ text: "画像を保存できませんでした", error: true });
    }
  };

  return (
    <div class="cloud" data-testid="cloud" data-layout-ms={cloud ? cloud.ms.toFixed(1) : undefined}>
      <div class="cloud-head">
        <span class="note" data-testid="cloud-note">
          {note}
        </span>
        <span class="cloud-actions">
          <label class="cloud-palette">
            配色
            <select value={palette} onChange={(e) => onPalette(e.currentTarget.value as CloudPalette)} data-testid="cloud-palette">
              {CLOUD_PALETTES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button onClick={saveImage} disabled={placed === 0} title="表示中のワードクラウドを PNG 画像で保存します" data-testid="save-png">
            画像を保存
          </button>
        </span>
      </div>
      <p class={`list-toast${toast?.error ? " error" : ""}`} role={toast?.error ? "alert" : "status"} data-testid="cloud-toast">
        {toast?.text}
      </p>
      <div class="cloud-box" ref={boxRef}>
        {cloud && placed > 0 && (
          <svg
            class={`cloud-svg palette-${palette}`}
            style={{ background }}
            viewBox={`0 0 ${cloud.layout.width} ${cloud.layout.height}`}
            width={cloud.layout.width}
            height={cloud.layout.height}
            role="group"
            aria-label={`ワードクラウド（${note}）`}
            data-testid="cloud-svg"
          >
            {cloud.layout.words.map((w) => {
              const r = top[w.index]!;
              const current = pick && !pick.partner && pick.mode === mode && pick.keyId === r.keyId && pick.surfaceId === undefined;
              // 行は keyText（見出し語の並び、種類と名前）で見分け、行の見出しを表示する
              const target = { mode, key: r.keyText ?? r.key, label: r.key, keyId: r.keyId };
              const label = `${r.key}（${r.rank} 位、${r.count.toLocaleString("ja-JP")} 回）`;
              return (
                <g key={r.keyId}>
                  <title>{`${label}。クリックするとページ内の出現をハイライトします`}</title>
                  {/* ハイライト中の語は、下線と枠で示す（色だけに頼らない） */}
                  {current && (
                    <rect
                      class="cloud-current"
                      x={w.x - w.width / 2 - FRAME}
                      y={w.y - w.height / 2 - FRAME}
                      width={w.width + 2 * FRAME}
                      height={w.height + 2 * FRAME}
                      rx={3}
                      data-testid="cloud-current"
                    />
                  )}
                  <text
                    class="cloud-word"
                    x={w.x}
                    y={w.y}
                    font-size={w.fontSize}
                    fill={fills[w.index]}
                    text-anchor="middle"
                    dominant-baseline="central"
                    lang={r.lang}
                    role="button"
                    tabindex={0}
                    aria-label={label}
                    aria-current={current ? "true" : undefined}
                    data-key={r.key}
                    data-count={r.count}
                    data-testid="cloud-word"
                    onClick={(e) => isPlainClick(e) && onPick(target)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      onPick(target);
                    }}
                  >
                    {w.text}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {legend.length > 0 && (
        <ul class="cloud-legend" aria-label="色の凡例" data-testid="cloud-legend">
          {legend.map((g) => (
            <li key={g}>
              <span class="swatch" style={{ background: POS_COLORS[g] }} aria-hidden="true" />
              {groupLabel(mode, g)}
            </li>
          ))}
        </ul>
      )}
      {palette === "gradient" && placed > 0 && (
        <p class="cloud-legend" data-testid="cloud-legend">
          回数 少
          <span class="gradient-bar" style={{ background: `linear-gradient(to right, ${GRADIENT_FROM}, ${GRADIENT_TO})` }} aria-hidden="true" />
          多（濃いほど回数が多い）
        </p>
      )}
    </div>
  );
}
