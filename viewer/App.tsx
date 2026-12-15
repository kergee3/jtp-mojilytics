// ファイルビューアー（docs/viewer-spec.md）。ファイルを普通の Web ページとして表示し、mojilytics で分析できるようにする。
// 本文は <main> に置き、ファイル名を <title> にする。ツールバーには data-mojilytics-ui を付け、mojilytics に数えさせない
// （mojilytics は自分の UI としてその要素を抽出と変更の検知から除く）。

import { memo } from "preact/compat";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { decodeText, ENCODING_LABELS, type DecodedText, type TextEncoding } from "./loaders/text";
import { BINARY_MESSAGES, binaryKind } from "./loaders/binary";
import { isMarkdownName, renderMarkdown } from "./loaders/markdown";
import {
  canRead,
  findHome,
  matchHandedImages,
  matchImages,
  pickImageFolder,
  readFromHome,
  requestRead,
  type HandedImage,
  type ImageFolder,
} from "./loaders/local-images";
import { loadRememberedFolders, rememberFolder } from "./loaders/folder-store";
import { isPdfBytes, isPdfName, loadPdf, PDF_MESSAGES, PdfReadError, type PdfView } from "./loaders/pdf";
import { DOCX_MESSAGES, wordFormat } from "./loaders/docx-format";
import type { DocxView } from "./loaders/docx";
import { fromDataTransfer, PASTE_MESSAGES, pastedFormat, pastedName, readClipboard, type PastedContent } from "./loaders/paste";
import { PdfFigure } from "./PdfFigure";
import { PdfPageMargins, PdfPages } from "./PdfPages";
import { PdfSidebar } from "./PdfSidebar";
import { clampZoom, loadPdfViewMode, parseZoom, savePdfViewMode, stepZoom, wheelZoom, zoomPercent, CSS_PER_PT, SIDEBAR_WIDTH, type PdfViewMode, type Zoom } from "./pdf-view";
import { topOffset } from "./pdf-text-layer";
import { familyClass, PdfLine } from "./PdfLine";
import { inPageTarget, pdfTarget, scrollToTarget } from "./links";
import { currentPdfPage, currentPosition, JumpHistory, lastAtOrAbove, parsePageNumber, restorePosition, toolbarBottom, type ViewPosition } from "./history";
import {
  clearHandoffHash,
  currentHandoffToken,
  HANDOFF_NOT_RECEIVED,
  HANDOFF_SUPERSEDED,
  nextPaint,
  replyHandoff,
  waitForHandoff,
  type ReceivedFile,
} from "./loaders/handoff";
import { applyWidth, CONTENT_WIDTHS, loadWidth, type ContentWidth } from "./width";
import { applyTextSize, loadTextSize, TEXT_SIZES, type TextSize } from "./text-size";
import { splitFileName } from "./file-name";
import { BackIcon, FitPageIcon, FitWidthIcon, ForwardIcon, OpenFileIcon, PasteIcon, RotateLeftIcon, SidebarIcon, ZoomInIcon, ZoomOutIcon } from "./icons";
import { HANDOFF_PROTOCOLS, type HandoffToViewer } from "@/src/bridge/handoff";
import { VIEWER_DOCUMENT_ATTR, VIEWER_LOADING_ATTR } from "@/src/bridge/viewer-document";

/** タブの題名（mojilytics のパネルにも出る）。ツールバーでは、mojilytics のアイコンの横に「ビューアー」とだけ出す */
const APP_TITLE = "mojilytics ビューアー";
const REPO_URL = "https://github.com/kergee3/jtp-mojilytics";
const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md#ファイルビューアー`;
const STORE_URL = "https://chromewebstore.google.com/detail/mojilytics/epcmppfebmjfkbknhhleepkcfelpglmf";

interface TextDocument {
  kind: "text";
  /** 開いた回数（generation）。文字コードや表示を切り替えても変わらない */
  id: number;
  name: string;
  bytes: Uint8Array;
  /** 手動で選んだ文字コード（なければ自動） */
  chosen?: TextEncoding;
  decoded: DecodedText;
  /** Markdown（拡張子で決める）。source は「元」（元の文字のまま）の表示 */
  markdown?: { view: "rendered" | "source" };
  /** クリップボードから貼り付けた（文字コードの選択を出さない） */
  pasted?: true;
  /** 書式付きで貼り付けた内容（無害化した HTML）。source は「文字だけ」の表示 */
  html?: { body: string; view: "rendered" | "source" };
}

interface PdfDocument {
  kind: "pdf";
  /** 開いた回数（generation）。読み込みの途中の表示と読み終えた表示は同じ番号（mojilytics が別のファイルかを見分ける） */
  id: number;
  name: string;
  /** 読み込み中の進み具合（読み終えたらなくなる） */
  progress?: { done: number; total: number };
  /** 読み終えた内容。読み込み中（progress があるとき）は、読めたページまでの仮の内容（viewer-spec 4.4 の「読み込み」） */
  view?: PdfView;
}

interface DocxDocument {
  kind: "docx";
  /** 開いた回数（generation）。表示を切り替えても変わらない */
  id: number;
  name: string;
  view: DocxView;
  /** source は「文字だけ」の表示 */
  mode: "rendered" | "source";
}

type ViewerDocument = TextDocument | PdfDocument | DocxDocument;

const fmt = (n: number) => n.toLocaleString("ja-JP");

/** ファイルを開いた結果。null は、開いている途中で別のファイルを開いた（受け渡しの返事に使う。viewer-spec 4.5） */
type OpenResult = { ok: true } | { ok: false; message: string } | null;

/** 貼り付けた内容の表示（viewer-spec 4.6）。文字は UTF-8 のバイト列にして持つ（文字コードは選ばせない） */
function pastedDocument(content: PastedContent, id: number): TextDocument {
  const format = pastedFormat(content);
  return {
    kind: "text",
    id,
    name: pastedName(),
    bytes: new TextEncoder().encode(content.text),
    decoded: { text: content.text, encoding: "utf-8", bom: false, replaced: false },
    pasted: true,
    ...(format.kind === "markdown" && { markdown: { view: "rendered" as const } }),
    ...(format.kind === "html" && { html: { body: format.body, view: "rendered" as const } }),
  };
}

/** 画像の src を表示用に（%xx を戻す） */
function decodeSrc(src: string): string {
  try {
    return decodeURI(src);
  } catch {
    return src;
  }
}

/** どのフォルダーを選べばよいかの説明。「../」で始まる画像があれば、Markdown のフォルダーの上のフォルダー */
function folderHint(srcs: string[]): string {
  const up = Math.max(...srcs.map((s) => /^(?:\.\.\/)*/.exec(s)![0].length / 3));
  return up > 0
    ? `Markdown のファイルのある所から ${up} つ上のフォルダーを選んでください。中の画像だけを読み、送りません`
    : "Markdown のファイルのあるフォルダーを選んでください。中の画像だけを読み、送りません";
}

/** ドロップしたものから、ファイルを指すもの（File System Access API）を取る（TypeScript の DOM の型にないため） */
type FileHandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

/** 入力欄・編集できる要素（そこでの Ctrl+V は、開かずにその要素に貼り付ける） */
const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || !!target.closest("input, textarea, select"));

/**
 * ファイル名。入りきらないときは、真ん中を「…」にして、始めと終わり（拡張子と、その前の数文字）を残す（viewer-spec 3.1）。
 * 終わりの部分は縮めず、始めの部分だけを CSS の text-overflow で切る。文字はどちらも元のまま（コピー・テストで名前全体になる）
 */
function FileName({ name }: { name: string }) {
  const [head, tail] = splitFileName(name);
  return (
    <span class="file-name" title={name} data-testid="file-name">
      <span class="file-name-head">{head}</span>
      {tail && <span class="file-name-tail">{tail}</span>}
    </span>
  );
}

/**
 * 表示の切り替え（Markdown の「整形・元」、貼り付けた内容・Word の文書の「書式あり・文字だけ」）。
 * titles があれば、それぞれのボタンのツールチップにする
 */
function ViewSwitch(props: {
  label: string;
  names: [string, string];
  titles?: [string, string];
  view: "rendered" | "source";
  onChange: (view: "rendered" | "source") => void;
}) {
  return (
    <div class="view-switch" role="group" aria-label={props.label}>
      {(["rendered", "source"] as const).map((view, i) => (
        <button key={view} aria-pressed={props.view === view} title={props.titles?.[i]} onClick={() => props.onChange(view)} data-testid={`view-${view}`}>
          {props.names[i]}
        </button>
      ))}
    </div>
  );
}

/**
 * PDF の本文（viewer-spec 4.4）。読み込みの途中は、進み具合が変わるたびに App を描き直すので、内容（view）と読み込み中かが
 * 変わったときだけ描き直す（大きな PDF で、ページを読むごとに全ページを描き直さない）
 */
const PdfBody = memo(function PdfBody({ view, loading }: { view: PdfView; loading: boolean }) {
  return (
    <article
      class={["pdf-body", familyClass(view.bodyStyle.family)].filter(Boolean).join(" ")}
      // 読み込みの途中は mojilytics に数えさせない（仮の内容。読み終えたら組み立て直す。viewer-spec 4.4 の「読み込み」）
      data-mojilytics-ui={loading ? "" : undefined}
      aria-busy={loading ? "true" : undefined}
    >
      {view.pages.map((page, i) => (
        <section key={i} class="pdf-page" data-page={i + 1}>
          {i > 0 && (
            // ページの区切り。番号は CSS の生成内容で描き、テキストを持たない。ページをまたいで選んでコピーしても、
            // 区切りと番号は入らず、前後の文だけが入る（viewer-spec 4.4）
            <h2 class="page-break" data-mojilytics-ui="" data-label={fmt(i + 1)} aria-label={`${fmt(i + 1)} ページ`} />
          )}
          {page.blocks.map((block, j) =>
            typeof block === "string" ? (
              <p key={j}>{block}</p>
            ) : "runs" in block ? (
              // 書体を付けた行（spec.md 3.6 の「書体」）
              <PdfLine key={j} text={block.text} runs={block.runs} body={view.bodyStyle} />
            ) : "box" in block ? (
              // 図（spec.md 3.6）。見えたときに描く。線で描いた図は、中の文字を透明にして重ねる
              <PdfFigure key={j} renderer={view.renderer} page={i} box={block.box} texts={block.texts} />
            ) : (
              // 表（spec.md 3.6）。セルはブロックの境界になり、セルの間で語がつながらない
              <table key={j} class="pdf-table">
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td
                          key={c}
                          rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                          colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                          // 縦書きのセル（表の見出しなど）は縦書きで描く。横にすると列が広がり、ほかの列の数字が 1 桁ずつ折り返す
                          class={cell.vertical ? "pdf-vertical" : undefined}
                        >
                          {cell.lines.map((line, k) => (
                            <PdfLine key={k} text={line} runs={cell.runs?.[k]} body={view.bodyStyle} />
                          ))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ),
          )}
        </section>
      ))}
    </article>
  );
});

export function App() {
  const [doc, setDoc] = useState<ViewerDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  /** 開いた回数。PDF の読み込みの途中で別のファイルを開いたら、前の読み込みをやめる */
  const generation = useRef(0);


  /** mojilytics からの受け渡しを待っている（viewer-spec 4.5）。stopWaiting で待つのをやめる */
  const [receiving, setReceiving] = useState(false);
  const stopWaiting = useRef<(() => void) | null>(null);

  /**
   * ファイル（ドロップ・選択・貼り付け）、mojilytics から受け取った中身（ReceivedFile）、貼り付けた文字（PastedContent）を開く。
   * 形式は名前・MIME タイプ・中身の先頭で決める（貼り付けた文字は paste.ts）。受け取りを待っている間に別のファイルを開いたら、待つのをやめる
   */
  const open = async (source: File | ReceivedFile | PastedContent, fromHandoff = false, handle?: FileSystemFileHandle): Promise<OpenResult> => {
    const gen = ++generation.current;
    const current = () => gen === generation.current;
    if (!fromHandoff && stopWaiting.current) {
      stopWaiting.current();
      stopWaiting.current = null;
      clearHandoffHash();
      setReceiving(false);
    }
    const fail = (message: string): OpenResult => {
      setError(message);
      return { ok: false, message };
    };
    setError(null);
    if ("kind" in source) {
      setDoc(pastedDocument(source, gen));
      return { ok: true };
    }
    try {
      const file: ReceivedFile =
        source instanceof File ? { name: source.name, bytes: new Uint8Array(await source.arrayBuffer()), mimeType: source.type.toLowerCase() } : source;
      if (!current()) return null;
      const { bytes } = file;
      if (isPdfName(file.name) || file.mimeType === "application/pdf" || isPdfBytes(bytes)) {
        const loading: PdfDocument = { kind: "pdf", id: gen, name: file.name, progress: { done: 0, total: 0 } };
        setDoc(loading);
        // 読めたページまでの仮の内容は、進み具合と一緒に出す
        let partial: PdfView | undefined;
        const view = await loadPdf(
          bytes,
          (done, total) => current() && setDoc({ ...loading, progress: { done, total }, ...(partial && { view: partial }) }),
          () => !current(),
          (view) => {
            partial = view;
          },
        );
        if (!view || !current()) {
          view?.renderer?.close();
          return null;
        }
        // 文字のない PDF（画像だけ）は、ページ表示ではページを見せ、テキスト表示では理由だけを出す（docs/viewer-page-view.md 10 章の Q2）。
        // mojilytics には、どちらでも開けなかったと返す（分析できる文字がない）
        setDoc({ kind: "pdf", id: gen, name: file.name, view });
        if (view.noText) return { ok: false, message: PDF_MESSAGES.noText };
        return { ok: true };
      }
      // Word の文書（viewer-spec 4.7）。古い Word の文書・パスワード付きの文書は開かない（表示中のファイルを残す）。
      // 名前で分からない ZIP は、中を見て Word の文書かを決める。組み立ての部品は Word の文書を開いたときだけ読み込む
      const word = wordFormat(file.name, file.mimeType, bytes);
      if (word === "legacy" || word === "encrypted" || word === "broken") return fail(DOCX_MESSAGES[word]);
      if (word) {
        const docx = await import("./loaders/docx");
        if (!current()) return null;
        if (word === "docx" || docx.isDocxPackage(bytes)) {
          const view = docx.readDocx(bytes);
          if (!current()) {
            view.imageUrls.forEach((url) => URL.revokeObjectURL(url));
            return null;
          }
          setDoc({ kind: "docx", id: gen, name: file.name, view, mode: "rendered" });
          return { ok: true };
        }
      }
      // 画像などの文字でないファイルは開かない（表示中のファイルを残す）
      const binary = binaryKind(bytes, file.mimeType);
      if (binary) return fail(BINARY_MESSAGES[binary]);
      // mojilytics から受け取った Markdown は、一緒に受け取った画像を表示する（viewer-spec 4.5）。画像がなくても、受け取ったことを覚える
      if ("images" in file && file.images) handedImages.current = { bytes, images: file.images };
      // 「ファイルを開く」・ドロップで、ファイルを指すもの（handle）が取れたら、覚えたフォルダーの中にあるかを確かめる（viewer-spec 4.2）
      if (handle) openedHandle.current = { bytes, handle };
      setDoc({
        kind: "text",
        id: gen,
        name: file.name,
        bytes,
        decoded: decodeText(bytes),
        ...((isMarkdownName(file.name) || file.mimeType === "text/markdown") && { markdown: { view: "rendered" as const } }),
      });
      return { ok: true };
    } catch (e) {
      if (!current()) return null;
      setDoc(null);
      if (e instanceof Error && e.name === "DocxReadError") return fail(e.message);
      return fail(e instanceof PdfReadError ? PDF_MESSAGES[e.kind] : `ファイルを読み込めませんでした（${e instanceof Error ? e.message : String(e)}）。`);
    }
  };

  /** mojilytics から受け取ったファイルを開き、表示し終えたら（開けなければ理由を付けて）返事をする（viewer-spec 4.5） */
  const receive = async (msg: HandoffToViewer) => {
    if (!HANDOFF_PROTOCOLS.includes(msg.protocol)) {
      replyHandoff(msg.token, false, `受け渡しの版 ${msg.protocol} には対応していません（このビューアーの版: ${HANDOFF_PROTOCOLS.join(" ")}）。`);
      return;
    }
    // 中身は写さずに開く（PDF は pdf.js の Worker に移る）
    const result = await open(
      {
        name: msg.name,
        bytes: new Uint8Array(msg.data),
        mimeType: msg.mimeType.toLowerCase(),
        ...(msg.images && { images: msg.images.map((i) => ({ src: i.src, file: new Blob([i.data], { type: i.mimeType }) })) }),
      },
      true,
    );
    if (result?.ok) await nextPaint();
    replyHandoff(msg.token, result?.ok ?? false, result === null ? HANDOFF_SUPERSEDED : result.ok ? undefined : result.message);
  };

  // URL に #handoff=番号 があれば、mojilytics からの受け渡しを待つ
  useEffect(() => {
    const token = currentHandoffToken();
    if (!token) return;
    setReceiving(true);
    const done = () => {
      stopWaiting.current = null;
      clearHandoffHash();
      setReceiving(false);
    };
    stopWaiting.current = waitForHandoff(
      token,
      (msg) => {
        done();
        void receive(msg);
      },
      () => {
        done();
        setError(HANDOFF_NOT_RECEIVED);
      },
    );
    return () => stopWaiting.current?.();
  }, []);

  // 入力欄の外で Ctrl+V を押すと、クリップボードの内容を開く（viewer-spec 4.6）
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target) || !e.clipboardData) return;
      e.preventDefault();
      const content = fromDataTransfer(e.clipboardData);
      if (content) void open(content);
      else setError(PASTE_MESSAGES.empty);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  /** 「貼り付けて開く」。クリップボードを読む（初めてのときはブラウザーが許可を求める） */
  /**
   * 「ファイルを開く」。File System Access API があれば、ファイルを指すもの（handle）も受け取る（覚えた画像のフォルダーの中に
   * あるかを確かめるため。viewer-spec 4.2）。なければ、今までどおりファイルを選ぶ入力欄
   */
  const chooseFile = async () => {
    const picker = (window as unknown as { showOpenFilePicker?: (o?: object) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (!picker) {
      input.current?.click();
      return;
    }
    let handle: FileSystemFileHandle | undefined;
    try {
      [handle] = await picker({ id: "mojilytics-open" });
    } catch {
      return; // 選ぶ画面を閉じた
    }
    if (handle) void open(await handle.getFile(), false, handle);
  };

  const openClipboard = async () => {
    let content: PastedContent | null;
    try {
      content = await readClipboard();
    } catch {
      setError(PASTE_MESSAGES.denied);
      return;
    }
    if (content) void open(content);
    else setError(PASTE_MESSAGES.empty);
  };

  // ウィンドウのどこにドロップしても開く。このページの中からドラッグしたもの（図の画像など）は開かない
  useEffect(() => {
    let depth = 0;
    let internal = false;
    const hasFiles = (e: DragEvent) => !internal && !!e.dataTransfer?.types.includes("Files");
    const onStart = () => {
      internal = true;
    };
    const onEnd = () => {
      internal = false;
    };
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const onLeave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      // ファイルを指すもの（File System Access API）は、ドロップの処理の中で求める（後からは取れない）
      const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === "file") as FileHandleItem | undefined;
      const handle = item?.getAsFileSystemHandle?.().catch(() => null);
      if (file)
        void (async () => {
          const h = await handle;
          void open(file, false, h?.kind === "file" ? (h as FileSystemFileHandle) : undefined);
        })();
    };
    window.addEventListener("dragstart", onStart);
    window.addEventListener("dragend", onEnd);
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragstart", onStart);
      window.removeEventListener("dragend", onEnd);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  useEffect(() => {
    document.title = doc ? `${doc.name} - ${APP_TITLE}` : APP_TITLE;
  }, [doc?.name]);

  const text = doc?.kind === "text" ? doc : null;
  const pdf = doc?.kind === "pdf" ? doc : null;
  const docx = doc?.kind === "docx" ? doc : null;
  // Word の文書の画像（blob: の URL）は、別のファイルを開いたら捨てる（表示の切り替えでは捨てない）
  const docxView = docx?.view;
  useEffect(() => () => docxView?.imageUrls.forEach((url) => URL.revokeObjectURL(url)), [docxView]);
  // 図を描くために開いたままの PDF は、表示をやめたら（別のファイルを開いたら）閉じる
  const renderer = pdf?.view?.renderer;
  useEffect(() => () => renderer?.close(), [renderer]);
  /**
   * PDF のページ page（0 から）の中の上端 top（PDF の座標。なければページの始め）へ移動する（リンク・しおり・縮小版）。
   * ページ表示はページの上のその高さ、テキスト表示はその高さの行・表・図。移動する前の位置を戻るのために覚える
   */
  const goToPdfPlace = (page: number, top?: number) => {
    if (!pageView) {
      const target = pdfTarget(pdf?.view, page, top);
      if (target) jumpTo(target);
      return;
    }
    const section = document.querySelectorAll<HTMLElement>("main#content .pdf-page")[page];
    const info = pdf?.view?.pages[page];
    if (!section || !info) return;
    const y = top !== undefined && Number.isFinite(top) ? topOffset(info.box, (info.rotate + rotation) % 360, top) * (percent / 100) * CSS_PER_PT : 0;
    jumps.current.push(currentPosition());
    restorePosition({ el: section, offset: y - 8 });
    navChanged();
  };
  /** ページの中へのリンク（PDF の同じ文書のページ・Markdown の見出し）は、その場所までスクロールする（links.ts） */
  const followInPageLink = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.("a");
    if (!a || e.button !== 0) return;
    // ページ表示のリンクの範囲（docs/viewer-page-view.md 3.4）: 行き先のページの、行き先の上端までスクロールする
    if (pageView && a.dataset.pdfPage !== undefined) {
      e.preventDefault();
      goToPdfPlace(Number(a.dataset.pdfPage), a.dataset.pdfTop === undefined ? undefined : Number(a.dataset.pdfTop));
      return;
    }
    const target = inPageTarget(a, pdf?.view);
    if (target === undefined) return;
    e.preventDefault();
    if (target) jumpTo(target);
  };

  // 戻る・進む（viewer-spec 3.2）。リンクとページ番号で移動する前の位置を覚える。表示を変えたら（別のファイル・表示の切り替え）消す。
  // PDF の読み込みの途中でページが増えても消さない
  const jumps = useRef(new JumpHistory<ViewPosition>());
  const [, setNavVersion] = useState(0);
  const navChanged = () => setNavVersion((v) => v + 1);

  /** 表示の幅（viewer-spec 3.3）と文字サイズ（3.4）。最初のものは描く前に main.tsx で当てている */
  const [width, setWidth] = useState<ContentWidth>(loadWidth);
  const [textSize, setTextSize] = useState<TextSize>(loadTextSize);
  /** 表示を変える。折り返しが変わっても、ツールバーの下端にあった段落の同じあたりを読み続けられるようにする */
  const keepReading = (change: () => void) => {
    const before = currentPosition();
    const height = before.el?.getBoundingClientRect().height ?? 0;
    change();
    if (!before.el) return;
    const after = before.el.getBoundingClientRect().height;
    restorePosition({ el: before.el, offset: height > 0 ? (before.offset * after) / height : before.offset });
  };
  const chooseWidth = (next: ContentWidth) =>
    keepReading(() => {
      applyWidth(next, true);
      setWidth(next);
    });
  const chooseTextSize = (next: TextSize) =>
    keepReading(() => {
      applyTextSize(next, true);
      setTextSize(next);
    });
  useEffect(() => {
    jumps.current.clear();
    navChanged();
  }, [pdf ? pdf.id : doc]);
  /** 戻る・進むを使う表示（ページの中へのリンクかページ番号で移動できるもの） */
  const navigable = !!pdf?.view || text?.markdown?.view === "rendered" || text?.html?.view === "rendered" || docx?.mode === "rendered";
  const jumpTo = (target: HTMLElement) => {
    jumps.current.push(currentPosition());
    scrollToTarget(target);
    navChanged();
  };
  const go = (direction: "back" | "forward"): boolean => {
    const to = jumps.current[direction](currentPosition());
    if (!to) return false;
    restorePosition(to);
    navChanged();
    return true;
  };
  // キーボードの ← → でも戻る・進む。入力欄の中と、ほかのキーと一緒に押したとき（Alt+← はブラウザーの戻る）は使わない
  useEffect(() => {
    if (!navigable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isEditable(e.target)) return;
      if ((e.key === "ArrowLeft" && go("back")) || (e.key === "ArrowRight" && go("forward"))) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigable]);

  // PDF の今のページの番号（スクロールに合わせて変える）と、番号を入れて移動する欄。入力している間は番号を変えない
  const [page, setPage] = useState(0);
  const [pageInput, setPageInput] = useState<string | null>(null);
  /** 表示しているページの数（読み込み中は読めたページまで）と、PDF のページの数 */
  const pageCount = pdf?.view?.pages.length ?? 0;
  const pdfLoading = pdf?.view && pdf.progress;
  useEffect(() => {
    if (!pageCount) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setPage(currentPdfPage());
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [pdf?.view]);
  // PDF の表示（docs/viewer-page-view.md）。テキスト表示とページ表示を選び、選んだものを覚える。ページ表示の拡大と回転は
  // ファイルを開くたびに既定（幅に合わせる・回さない）に戻す
  const [pdfMode, setPdfMode] = useState<PdfViewMode>(loadPdfViewMode);
  const pageView = !!pdf?.view && pdfMode === "page";
  const [zoom, setZoom] = useState<Zoom>({ fit: "width" });
  const [rotation, setRotation] = useState(0);
  /** サイドバー（縮小版・しおり。docs/viewer-page-view.md 3.8）。開いたかは覚えない */
  const [sidebar, setSidebar] = useState(false);
  const sidebarOpen = sidebar && !!pdf?.view;
  const [area, setArea] = useState(() => ({ width: document.documentElement.clientWidth, height: window.innerHeight }));
  useEffect(() => {
    setZoom({ fit: "width" });
    setRotation(0);
  }, [pdf?.id]);
  useEffect(() => {
    const root = document.documentElement;
    if (sidebarOpen) root.dataset.sidebar = "";
    else delete root.dataset.sidebar;
    const onResize = () =>
      setArea({ width: root.clientWidth - (sidebarOpen ? SIDEBAR_WIDTH : 0), height: window.innerHeight - toolbarBottom() });
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [pageView, sidebarOpen]);
  // サイドバーをツールバーの下から始める（ツールバーは幅によって 2 行になる）
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".toolbar");
    if (!bar) return;
    const set = () => document.documentElement.style.setProperty("--toolbar-height", `${bar.offsetHeight}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const percent = pdf?.view ? zoomPercent(zoom, pdf.view.pages, rotation, area) : 100;
  const [zoomInput, setZoomInput] = useState<string | null>(null);
  /**
   * 表示・拡大・回転・サイドバーを変えた後に戻す位置。変える前の、ツールバーの下端にあったページとページの中の割合か、
   * ポインターの下にあったページの中の点（Ctrl + ホイールの拡大。点を動かさない）。変えた後の描画が終わってから（useLayoutEffect）
   * スクロールする。変えても描き直さなかったときは、次のフレームで捨てる（後でスクロールして描き直したときに、戻さない）
   */
  const pendingPosition = useRef<{ page: number; ratio: number } | { page: number; fx: number; fy: number; x: number; y: number } | null>(null);
  const holdPosition = (p: NonNullable<typeof pendingPosition.current>) => {
    pendingPosition.current = p;
    requestAnimationFrame(() => {
      if (pendingPosition.current === p) pendingPosition.current = null;
    });
  };
  const pdfSections = () => document.querySelectorAll<HTMLElement>("main#content .pdf-page");
  const rememberPage = () => {
    const page = currentPdfPage();
    const section = pdfSections()[page];
    if (!section) return;
    const r = section.getBoundingClientRect();
    holdPosition({ page, ratio: r.height > 0 ? (toolbarBottom() - r.top) / r.height : 0 });
  };
  /** 画面の点 (x, y) にあるページの中の点を覚える */
  const rememberPoint = (x: number, y: number) => {
    const sections = pdfSections();
    const page = Math.max(0, lastAtOrAbove((k) => sections[k]!.getBoundingClientRect().top, sections.length, y));
    const section = sections[page];
    if (!section) return;
    const r = section.getBoundingClientRect();
    holdPosition({ page, fx: r.width > 0 ? (x - r.left) / r.width : 0, fy: r.height > 0 ? (y - r.top) / r.height : 0, x, y });
  };
  useLayoutEffect(() => {
    const p = pendingPosition.current;
    pendingPosition.current = null;
    if (!p) return;
    const section = pdfSections()[p.page];
    if (!section) return;
    const r = section.getBoundingClientRect();
    if ("fx" in p) {
      window.scrollTo({ left: window.scrollX + r.left + p.fx * r.width - p.x, top: window.scrollY + r.top + p.fy * r.height - p.y, behavior: "instant" });
      return;
    }
    window.scrollTo({ top: r.top + window.scrollY - toolbarBottom() + Math.max(0, p.ratio) * r.height, behavior: "instant" });
  }, [pdfMode, percent, rotation, sidebarOpen]);
  const chooseZoom = (next: Zoom) => {
    rememberPage();
    setZoom(next);
  };
  /** 回す（時計回りの角度。「左に回す」は -90） */
  const rotate = (by: number) => {
    rememberPage();
    setRotation((r) => (((r + by) % 360) + 360) % 360);
  };
  const toggleSidebar = () => {
    if (pageView) rememberPage();
    if (!pageView && pdf?.view) keepReading(() => setSidebar(!sidebar));
    else setSidebar(!sidebar);
  };
  // ページ表示の Ctrl + ホイール・ピンチ・Ctrl + +・-・0 と回転の Ctrl + [・]（Chrome の PDF ビューアーと同じ。3.6）。
  // ブラウザーの拡大の代わりにページの拡大を変える。テキスト表示ではブラウザーに任せる（切り替えた直後は、リスナーを外す前に
  // イベントが来ることがあるので、描いた後の表示を latest で確かめる）
  const latest = useRef({ pageView, percent, zoomStep: (_: 1 | -1) => {}, fitWidth: () => {}, rotate });
  latest.current = {
    pageView,
    percent,
    zoomStep: (direction) => chooseZoom({ percent: stepZoom(percent, direction) }),
    fitWidth: () => chooseZoom({ fit: "width" }),
    rotate,
  };
  useEffect(() => {
    if (!pageView) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || !latest.current.pageView) return;
      const l = latest.current;
      if (e.key === "+" || e.key === "=" || e.key === ";") l.zoomStep(1);
      else if (e.key === "-") l.zoomStep(-1);
      else if (e.key === "0") l.fitWidth();
      else if (e.key === "[") l.rotate(-90);
      else if (e.key === "]") l.rotate(90);
      else return;
      e.preventDefault();
    };
    // ホイールの拡大は、フレームごとにまとめて変える（ピンチは細かいイベントが続く）
    let wheel: { percent: number; x: number; y: number } | null = null;
    let frame = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || !latest.current.pageView) return;
      e.preventDefault();
      const base = wheel?.percent ?? latest.current.percent;
      wheel = { percent: wheelZoom(base, e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 40 : e.deltaY), x: e.clientX, y: e.clientY };
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const w = wheel;
        wheel = null;
        if (!w || Math.abs(w.percent - latest.current.percent) < 0.01) return;
        rememberPoint(w.x, w.y);
        setZoom({ percent: clampZoom(w.percent) });
      });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
    };
  }, [pageView]);
  const choosePdfMode = (mode: PdfViewMode) => {
    if (mode === pdfMode) return;
    rememberPage();
    savePdfViewMode(mode);
    setPdfMode(mode);
    // 覚えた位置（要素）は、表示を切り替えるとなくなる
    jumps.current.clear();
    navChanged();
  };

  const jumpToPage = (input: HTMLInputElement) => {
    const n = parsePageNumber(input.value, pageCount);
    setPageInput(null);
    const section = n && document.querySelectorAll<HTMLElement>("main#content .pdf-page")[n - 1];
    if (section) jumpTo(section);
    input.blur(); // ← → で戻れるように、入力欄から出る
  };

  // 手元の Markdown の相対パスの画像は、利用者が選んだフォルダーから読む（viewer-spec 4.2）。フォルダーは選び直すまで、次に開く
  // Markdown でも使う。読んだ画像（blob: の URL）は、開いたファイル（bytes）ごとに持ち、別のファイルを開いたら捨てる
  // mojilytics から Markdown と一緒に受け取った画像（パソコンの中の Markdown。viewer-spec 4.5）は、フォルダーを選ばずに表示する
  // 選んだフォルダーは、このビューアーの IndexedDB にも覚え（folder-store.ts）、タブ・ブラウザーを閉じた後も、開いた Markdown が
  // その中にあれば選ばずに表示する（ブラウザーを起動し直した後は、読み取りの許可が要る）
  const imageFolder = useRef<ImageFolder | null>(null);
  const handedImages = useRef<{ bytes: Uint8Array; images: HandedImage[] } | null>(null);
  const openedHandle = useRef<{ bytes: Uint8Array; handle: FileSystemFileHandle } | null>(null);
  /** 覚えたフォルダーの中にあるが、読み取りの許可が要る Markdown */
  const [needsPermission, setNeedsPermission] = useState<{ bytes: Uint8Array; dir: FileSystemDirectoryHandle; path: string[] } | null>(null);
  /** 読んだ画像。folder は選んだフォルダーの名前（null は mojilytics から受け取った画像） */
  const [images, setImages] = useState<{ bytes: Uint8Array; urls: Map<string, string>; folder: string | null } | null>(null);
  const [imagesBusy, setImagesBusy] = useState(false);
  const docImages = images && text && images.bytes === text.bytes ? images : null;
  useEffect(() => {
    if (!images) return;
    return () => images.urls.forEach((url) => URL.revokeObjectURL(url));
  }, [images]);

  // 整形した HTML は、文字コードを選び直したとき・画像を読んだときだけ作り直す（表示の切り替えでは作り直さない）
  const markdown = useMemo(
    () => (text?.markdown ? renderMarkdown(text.decoded.text, docImages?.urls) : { html: "", missingImages: [] }),
    [text?.markdown && text.decoded, docImages],
  );
  const missingImages = text?.pasted ? [] : markdown.missingImages;

  /** フォルダーから、表示していない画像を探して読む */
  const loadImages = async (folder: ImageFolder, target: TextDocument, srcs: string[]) => {
    setImagesBusy(true);
    try {
      const found = matchImages(await folder.entries(), { name: target.name, size: target.bytes.length }, srcs);
      const urls = new Map(images?.bytes === target.bytes ? images.urls : []);
      for (const [src, entry] of found) urls.set(src, URL.createObjectURL(await entry.file()));
      setImages({ bytes: target.bytes, urls, folder: folder.name });
    } catch {
      setImages({ bytes: target.bytes, urls: new Map(images?.bytes === target.bytes ? images.urls : []), folder: folder.name });
    } finally {
      setImagesBusy(false);
    }
  };
  /** 覚えたフォルダーの中の Markdown（path）から、相対パスをたどって画像を読む */
  const loadFromHome = async (dir: FileSystemDirectoryHandle, path: string[], target: TextDocument, srcs: string[]) => {
    setImagesBusy(true);
    try {
      const found = await readFromHome(dir, path, srcs);
      const urls = new Map(images?.bytes === target.bytes ? images.urls : []);
      for (const [src, file] of found) urls.set(src, URL.createObjectURL(file));
      setImages({ bytes: target.bytes, urls, folder: dir.name });
    } finally {
      setImagesBusy(false);
    }
  };
  const handleOf = (target: TextDocument) => (openedHandle.current?.bytes === target.bytes ? openedHandle.current.handle : undefined);
  const chooseImageFolder = async () => {
    if (!text) return;
    const handle = handleOf(text);
    const folder = await pickImageFolder(handle);
    if (!folder) return;
    imageFolder.current = folder;
    setNeedsPermission(null);
    if (folder.handle) {
      await rememberFolder(folder.handle);
      // 開いた Markdown が選んだフォルダーの中にあれば、その場所から相対パスをたどる（同じ名前の Markdown と取り違えない）
      const home = handle && (await findHome([folder.handle], handle));
      if (home) return loadFromHome(home.dir, home.path, text, missingImages);
    }
    await loadImages(folder, text, missingImages);
  };
  /** 覚えたフォルダーの読み取りを許可して、画像を読む（ボタンの処理の中で求める） */
  const allowRememberedFolder = async () => {
    if (!text || !needsPermission || needsPermission.bytes !== text.bytes) return;
    const { dir, path } = needsPermission;
    if (!(await requestRead(dir))) return;
    setNeedsPermission(null);
    await loadFromHome(dir, path, text, missingImages);
  };
  // mojilytics から画像を受け取った Markdown はその画像を、前に選んだフォルダーがあれば、次に開いた Markdown の画像も、
  // 選び直さずに探す
  useEffect(() => {
    if (!text || docImages) return;
    const handed = handedImages.current?.bytes === text.bytes ? handedImages.current.images : null;
    if (handed) {
      const urls = new Map<string, string>();
      for (const [src, file] of matchHandedImages(handed, missingImages)) urls.set(src, URL.createObjectURL(file));
      setImages({ bytes: text.bytes, urls, folder: null });
      return;
    }
    if (!missingImages.length) return;
    const target = text;
    const srcs = missingImages;
    const handle = handleOf(target);
    let stale = false;
    void (async () => {
      // 覚えたフォルダーの中にあれば、そこから読む。許可が要るときは、ボタンで許可してもらう
      const home = handle && (await findHome(await loadRememberedFolders(), handle));
      if (stale) return;
      if (home) {
        if (await canRead(home.dir)) {
          if (!stale) void loadFromHome(home.dir, home.path, target, srcs);
        } else if (!stale) setNeedsPermission({ bytes: target.bytes, ...home });
        return;
      }
      const folder = imageFolder.current;
      if (folder) void loadImages(folder, target, srcs);
    })();
    return () => {
      stale = true;
    };
  }, [text?.bytes, missingImages.length > 0]);

  const chooseEncoding = (value: string) => {
    if (!text) return;
    const chosen = value === "auto" ? undefined : (value as TextEncoding);
    setDoc({ ...text, chosen, decoded: decodeText(text.bytes, chosen) });
  };

  return (
    <>
      <header class="toolbar" data-mojilytics-ui="">
        <img class="logo" src="./icon/32.png" alt="" width={24} height={24} />
        <h1>
          <span class="visually-hidden">mojilytics </span>ビューアー
        </h1>
        <button
          class="icon-button"
          onClick={() => void chooseFile()}
          aria-label="ファイルを開く"
          data-tip="ファイルを開く（テキスト・Markdown・PDF・Word）。画面にドロップしても開けます"
          data-testid="open-file"
        >
          <OpenFileIcon />
        </button>
        <button
          class="icon-button"
          onClick={() => void openClipboard()}
          aria-label="貼り付けて開く"
          data-tip="貼り付けて開く（コピーした文字・Web ページや Word の内容）。Ctrl+V でも開けます"
          data-testid="open-paste"
        >
          <PasteIcon />
        </button>
        <input
          ref={input}
          type="file"
          hidden
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void open(file);
          }}
          data-testid="file-input"
        />
        {doc && <FileName name={doc.name} />}
        {text && !text.pasted && (
          <label class="encoding">
            {/* 見出しは読み上げだけ（選んでいるもの「自動（UTF-8）」で分かる。狭い画面でもツールバーを 1 行に収める） */}
            <span class="visually-hidden">文字コード</span>
            <select
              value={text.chosen ?? "auto"}
              onChange={(e) => chooseEncoding(e.currentTarget.value)}
              title="文字コード（読めない文字があるときに選び直します）"
              data-testid="encoding"
            >
              <option value="auto">自動（{ENCODING_LABELS[text.chosen ? decodeText(text.bytes).encoding : text.decoded.encoding]}）</option>
              {Object.entries(ENCODING_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {/* 表示の切り替えは、戻る・進むの前に置く（切り替えると戻る・進むが出たり消えたりしても、切り替えのボタンは動かない） */}
        {text?.markdown && (
          <ViewSwitch
            label="Markdown の表示"
            names={["整形", "元"]}
            titles={["整形して表示します（# や * などの記号は数えません）", "元の文字のまま表示します（記号も数えます）"]}
            view={text.markdown.view}
            onChange={(view) => setDoc({ ...text, markdown: { view } })}
          />
        )}
        {text?.html && (
          <ViewSwitch
            label="貼り付けた内容の表示"
            names={["書式あり", "文字だけ"]}
            view={text.html.view}
            onChange={(view) => setDoc({ ...text, html: { ...text.html!, view } })}
          />
        )}
        {docx && (
          <ViewSwitch label="Word の文書の表示" names={["書式あり", "文字だけ"]} view={docx.mode} onChange={(mode) => setDoc({ ...docx, mode })} />
        )}
        {pdf?.view && (
          // PDF の表示（docs/viewer-page-view.md 3.7）。ページ表示は元のページの見た目、テキスト表示は文章を読みやすい形
          <div class="view-switch" role="group" aria-label="PDF の表示">
            {(
              [
                ["page", "ページ", "元のページの見た目で表示します"],
                ["text", "テキスト", "文章を読みやすい形で表示します（文字サイズ・表示幅を選べます）"],
              ] as const
            ).map(([mode, name, title]) => (
              <button key={mode} aria-pressed={pdfMode === mode} title={title} onClick={() => choosePdfMode(mode)} data-testid={`pdf-view-${mode}`}>
                {name}
              </button>
            ))}
          </div>
        )}
        {navigable && (
          <div class="nav" role="group" aria-label="戻る・進む">
            <button
              class="icon-button"
              disabled={!jumps.current.canBack}
              onClick={() => go("back")}
              aria-label="戻る"
              data-tip="リンクやページ番号で移動する前の位置に戻る（←）"
              data-testid="nav-back"
            >
              <BackIcon />
            </button>
            <button
              class="icon-button"
              disabled={!jumps.current.canForward}
              onClick={() => go("forward")}
              aria-label="進む"
              data-tip="戻る前の位置に進む（→）"
              data-testid="nav-forward"
            >
              <ForwardIcon />
            </button>
          </div>
        )}
        {pdf?.view && (
          <form
            class="pdf-info"
            onSubmit={(e) => {
              e.preventDefault();
              jumpToPage(e.currentTarget.querySelector("input")!);
            }}
          >
            <input
              class="page-input"
              type="text"
              inputMode="numeric"
              value={pageInput ?? String(page + 1)}
              style={{ width: `${Math.max(2, String(pageCount).length) + 2}ch` }}
              onFocus={(e) => e.currentTarget.select()}
              onInput={(e) => setPageInput(e.currentTarget.value)}
              onBlur={() => setPageInput(null)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                setPageInput(null);
                e.currentTarget.blur();
              }}
              aria-label={`ページ番号（1〜${pageCount}。入れて Enter で移動）`}
              title="ページ番号を入れて Enter で移動"
              data-testid="page-input"
            />
            <span data-testid="pdf-info">/ {fmt(pdfLoading ? pdfLoading.total : pageCount)} ページ</span>
            {pdfLoading && (
              // 読めたページまで表示している間の進み具合（本文の上に出すと、読み終えて消したときに本文が動く）
              <span class="pdf-loading" role="status" data-testid="pdf-loading">
                （読み込み中 {fmt(pdfLoading.done)}）
              </span>
            )}
          </form>
        )}
        {pdf?.view && (
          <button
            class="icon-button"
            aria-pressed={sidebarOpen}
            onClick={toggleSidebar}
            aria-label="サイドバー"
            data-tip={sidebarOpen ? "サイドバーを閉じる" : "サイドバー（ページの縮小版・しおり）を開く"}
            data-testid="sidebar-toggle"
          >
            <SidebarIcon />
          </button>
        )}
        {pageView && (
          // ページ表示の拡大（docs/viewer-page-view.md 3.6）
          <div class="view-control zoom-control" role="group" aria-label="拡大">
            <button
              class="icon-button"
              disabled={percent <= 25}
              onClick={() => chooseZoom({ percent: stepZoom(percent, -1) })}
              aria-label="縮小"
              data-tip="縮小"
              data-testid="zoom-out"
            >
              <ZoomOutIcon />
            </button>
            <form
              class="zoom-form"
              onSubmit={(e) => {
                e.preventDefault();
                const input = e.currentTarget.querySelector("input")!;
                const value = parseZoom(input.value);
                setZoomInput(null);
                if (value) chooseZoom({ percent: value });
                input.blur();
              }}
            >
              <input
                class="zoom-input"
                type="text"
                inputMode="numeric"
                value={zoomInput ?? `${Math.round(percent)}%`}
                onFocus={(e) => e.currentTarget.select()}
                onInput={(e) => setZoomInput(e.currentTarget.value)}
                onBlur={() => setZoomInput(null)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  setZoomInput(null);
                  e.currentTarget.blur();
                }}
                aria-label="拡大率（%。入れて Enter で変える）"
                title="拡大率を入れて Enter で変える"
                data-testid="zoom-input"
              />
            </form>
            <button
              class="icon-button"
              disabled={percent >= 500}
              onClick={() => chooseZoom({ percent: stepZoom(percent, 1) })}
              aria-label="拡大"
              data-tip="拡大"
              data-testid="zoom-in"
            >
              <ZoomInIcon />
            </button>
            {"fit" in zoom && zoom.fit === "width" ? (
              <button
                class="icon-button"
                onClick={() => chooseZoom({ fit: "page" })}
                aria-label="ページに合わせる"
                data-tip="ページに合わせる（1 ページ全体を画面に入れます）"
                data-testid="fit-page"
              >
                <FitPageIcon />
              </button>
            ) : (
              <button
                class="icon-button"
                onClick={() => chooseZoom({ fit: "width" })}
                aria-label="幅に合わせる"
                data-tip="幅に合わせる（ページの幅を画面の幅に合わせます）"
                data-testid="fit-width"
              >
                <FitWidthIcon />
              </button>
            )}
            <button
              class="icon-button"
              onClick={() => rotate(-90)}
              aria-label="左に回す"
              data-tip="左に回す（Ctrl+[。右に回すのは Ctrl+]）"
              data-testid="rotate"
            >
              <RotateLeftIcon />
            </button>
          </div>
        )}
        <div class="view-control text-size-control" hidden={pageView}>
          <span aria-hidden="true">字</span>
          <div class="view-switch" role="group" aria-label="文字サイズ">
            {TEXT_SIZES.map((t) => (
              <button
                key={t.value}
                aria-pressed={textSize === t.value}
                title={t.title}
                onClick={() => chooseTextSize(t.value)}
                data-testid={`text-size-${t.value}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div class="view-control" hidden={pageView}>
          <span aria-hidden="true">幅</span>
          <div class="view-switch" role="group" aria-label="表示幅">
            {CONTENT_WIDTHS.map((w) => (
              <button key={w.value} aria-pressed={width === w.value} title={w.title} onClick={() => chooseWidth(w.value)} data-testid={`width-${w.value}`}>
                {w.label}
              </button>
            ))}
          </div>
        </div>
      </header>
      {error && (
        <p class="error" role="alert" data-mojilytics-ui="" data-testid="error">
          {error}
        </p>
      )}
      {text?.decoded.replaced && (
        <p class="warning" role="status" data-mojilytics-ui="" data-testid="replaced">
          {ENCODING_LABELS[text.decoded.encoding]} として読めない文字があります（� で表示しています）。文字コードを選び直してください。
        </p>
      )}
      {text?.markdown?.view === "rendered" && missingImages.length > 0 && (
        <p class="image-notice" role="status" data-mojilytics-ui="" data-testid="image-notice">
          {imagesBusy
            ? "画像を探しています…"
            : !docImages && needsPermission?.bytes === text.bytes
              ? `この Markdown の画像 ${missingImages.length} 個は、前に選んだフォルダー「${needsPermission.dir.name}」にあります。表示するには、フォルダーの読み取りを許可してください。`
              : docImages
              ? `${docImages.folder === null ? "mojilytics が読めなかった" : `フォルダー「${docImages.folder}」に見つからない`}画像が ${missingImages.length} 個あります（${decodeSrc(missingImages[0]!)}${missingImages.length > 1 ? " ほか" : ""}）。`
              : `この Markdown の画像 ${missingImages.length} 個は、画像のファイルのあるフォルダーを選ぶと表示します（${folderHint(missingImages)}）。`}
          {!imagesBusy && !docImages && needsPermission?.bytes === text.bytes && (
            <button type="button" onClick={() => void allowRememberedFolder()} data-testid="allow-image-folder">
              画像を表示
            </button>
          )}
          {!imagesBusy && (
            <button type="button" onClick={() => void chooseImageFolder()} data-testid="choose-image-folder">
              {docImages?.folder ? "別のフォルダーを選ぶ" : "画像のフォルダーを選ぶ"}
            </button>
          )}
        </p>
      )}
      {sidebarOpen && (
        <PdfSidebar
          pages={pdf!.view!.pages}
          renderer={pdf!.view!.renderer}
          current={page}
          rotation={pageView ? rotation : 0}
          onPage={(i) => goToPdfPlace(i)}
          onLink={(link) => goToPdfPlace(link.page, link.top)}
        />
      )}
      {pdf?.view?.noText && !pdf.progress && (
        // 文字のない PDF（docs/viewer-page-view.md 10 章の Q2）。テキスト表示では理由だけ、ページ表示ではページの上に出す
        <p class={pageView ? "warning" : "error"} role={pageView ? "status" : "alert"} data-mojilytics-ui="" data-testid={pageView ? "no-text" : "error"}>
          {pageView ? "この PDF には文字がないので、mojilytics では分析できません。" : PDF_MESSAGES.noText}
        </p>
      )}
      {pdf?.progress && !pdf.view && (
        <p class="progress" role="status" data-mojilytics-ui="" data-testid="pdf-progress">
          PDF を読み込んでいます…{pdf.progress.total > 0 && `（${fmt(pdf.progress.done)} / ${fmt(pdf.progress.total)} ページ）`}
        </p>
      )}
      <div class={pageView ? "pv-stack" : undefined}>
      <main
        id="content"
        class={pageView ? "pv-main" : undefined}
        data-testid="content"
        onClick={followInPageLink}
        // 表示しているファイルの番号と、読み込み中か（src/bridge/viewer-document.ts）。mojilytics は、別のファイルを開いて
        // 表示し終えたら自動で数え直す（viewer-spec 4 章）。PDF は表示（テキスト・ページ）も付ける。切り替えても文字は同じなので、
        // mojilytics は「ページが変更されました」を出さずに数え直す（docs/viewer-page-view.md 3.9）
        {...{
          [VIEWER_DOCUMENT_ATTR]: doc ? (pdf ? `${doc.id}-${pageView ? "page" : "text"}` : String(doc.id)) : "",
          [VIEWER_LOADING_ATTR]: pdf?.progress ? "" : undefined,
        }}
      >
        {docx ? (
          docx.mode === "rendered" ? (
            <article class="markdown-body docx-body" dangerouslySetInnerHTML={{ __html: docx.view.html }} />
          ) : (
            <pre class="text-body">{docx.view.text}</pre>
          )
        ) : text?.markdown?.view === "rendered" ? (
          <article class="markdown-body" dangerouslySetInnerHTML={{ __html: markdown.html }} />
        ) : text?.html?.view === "rendered" ? (
          <article class="markdown-body pasted-html" dangerouslySetInnerHTML={{ __html: text.html.body }} />
        ) : text ? (
          <pre class="text-body">{text.decoded.text}</pre>
        ) : pageView ? (
          <PdfPages view={pdf!.view!} loading={!!pdf!.progress} percent={percent} rotation={rotation} />
        ) : pdf?.view && !pdf.view.noText ? (
          <PdfBody view={pdf.view} loading={!!pdf.progress} />
        ) : pdf ? null : receiving ? (
          <p class="progress" role="status" data-mojilytics-ui="" data-testid="handoff-waiting">
            mojilytics からファイルを受け取っています…
          </p>
        ) : (
          <section class="welcome" data-mojilytics-ui="">
            <p>
              テキスト・Markdown・PDF・Word（.docx）のファイルをこの画面にドロップするか、上の
              <span class="inline-icon">
                <OpenFileIcon />
              </span>
              「ファイルを開く」で選んでください。
            </p>
            <p>
              コピーした文字や、Web ページ・Word・Excel からコピーした内容は、この画面で Ctrl+V（Mac は ⌘V）を押すか
              <span class="inline-icon">
                <PasteIcon />
              </span>
              「貼り付けて開く」で開けます。見出し・表などの書式も表示します。
            </p>
            <p>
              Web 上の PDF は、Chrome のタブで開いてから、mojilytics のパネルの「ビューアーで開く」を押すと開けます。Chrome のタブで開いたパソコンの中の Markdown も、同じ方法で、相対パスの画像と一緒に開けます。
            </p>
            <p class="note">
              ファイルはこのブラウザーの中で表示するだけで、どこにも送りません。表示したら、mojilytics
              のアイコンをクリックすると、普通の Web ページと同じく分析・ハイライト・検索ができます。
            </p>
          </section>
        )}
      </main>
      {pageView && !pdf!.progress && pdf!.view!.pages.some((p) => p.headerFooter.length) && (
        // ヘッダー・フッター・ページ番号は <main> の外に置き、ページに重ねる（docs/viewer-page-view.md 3.5）
        <PdfPageMargins view={pdf!.view!} percent={percent} rotation={rotation} />
      )}
      </div>
      {!pageView && pdf?.view && !pdf.progress && pdf.view.pages.some((p) => p.headerFooter.length) && (
        // ヘッダー・フッター・ページ番号は本文（<main>）の外に置く。mojilytics の「本文」では数えず、「すべて」では数える（viewer-spec 4.4）
        <aside class="pdf-margins" aria-labelledby="pdf-margins-title" data-testid="pdf-margins">
          <h2 id="pdf-margins-title" data-mojilytics-ui="">
            ページの上下の文字（ヘッダー・フッター・ページ番号）
          </h2>
          <p class="note" data-mojilytics-ui="">
            本文とは分けてここに置いています。mojilytics の「本文」では数えず、「すべて」では数えます。
          </p>
          {pdf.view.pages.map(
            (page, i) =>
              page.headerFooter.length > 0 && (
                <div key={i} class="margin-page">
                  <span class="page-number" data-mojilytics-ui="">
                    {fmt(i + 1)} ページ
                  </span>
                  {page.headerFooter.map((line, j) => (
                    <p key={j}>{line}</p>
                  ))}
                </div>
              ),
          )}
        </aside>
      )}
      {docx && docx.view.margins.length > 0 && (
        // ヘッダー・フッターは本文（<main>）の外に置く。mojilytics の「本文」では数えず、「すべて」では数える（viewer-spec 4.7）
        <aside class="pdf-margins docx-margins" aria-labelledby="docx-margins-title" data-testid="docx-margins">
          <h2 id="docx-margins-title" data-mojilytics-ui="">
            ヘッダー・フッター
          </h2>
          <p class="note" data-mojilytics-ui="">
            本文とは分けてここに置いています。mojilytics の「本文」では数えず、「すべて」では数えます。
          </p>
          {docx.view.margins.map((margin, i) => (
            <div key={i} class="margin-page">
              <span class="page-number" data-mojilytics-ui="">
                {margin.label}
              </span>
              <div class="docx-margin" dangerouslySetInnerHTML={{ __html: margin.html }} />
            </div>
          ))}
        </aside>
      )}
      <footer class="site-footer" data-mojilytics-ui="">
        <a href="./licenses.html" target="_blank" rel="noopener">
          ライセンス表記
        </a>
        <a href={PRIVACY_URL} target="_blank" rel="noopener">
          プライバシーポリシー
        </a>
        <a href={STORE_URL} target="_blank" rel="noopener">
          mojilytics（Chrome ウェブストア）
        </a>
        <a href={REPO_URL} target="_blank" rel="noopener">
          ソースコード（GitHub）
        </a>
      </footer>
      {dragging && (
        <div class="drop-overlay" data-mojilytics-ui="">
          ここにドロップして開く
        </div>
      )}
    </>
  );
}
