// Markdown の整形（docs/viewer-spec.md 4.2）。marked で HTML にし、DOMPurify で無害化する。
// 整形すると段落の中の改行（ソフト改行）は空白として表示され、mojilytics には「シス テム」のように語の切れ目に見えるので、
// 日本語の文字どうしの間の改行は取り除く（PDF の行のつなぎ直しと同じ考え方。コードの中は変えない）

import { marked } from "marked";
import DOMPurify from "dompurify";
import { JA } from "@/src/core/pdf-text";
import { MD_ID_PREFIX } from "../links";
import { isImagePath } from "./local-images";

/** Markdown として開く拡張子 */
export const MARKDOWN_EXTENSIONS = [".md", ".markdown"];

export const isMarkdownName = (name: string) => MARKDOWN_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext));

/** 改行（前後の行末・行頭の空白を含む） */
const BREAK = /[ \t]*\n[ \t]*/g;

/**
 * 文書の順に並べたテキストのかけら（テキストノードの中身）から、日本語の文字どうしの間の改行を取り除く。
 * 改行の前後の文字が別のかけら（「**強調**\n次の行」の強調の中など）にあっても見る。改行が続くかけらの端にあるときは、隣のかけらの文字で決める
 */
export function joinJapaneseBreaks(texts: readonly string[]): string[] {
  // 取り除くのは空白と改行だけなので、前後の文字は元の文字列で見てよい
  /** i 番目のかけらの end より前で、最後の文字（空白・改行を除く） */
  const lastBefore = (i: number, end: number): string | undefined => {
    for (let k = i; k >= 0; k--) {
      const s = (k === i ? texts[k]!.slice(0, end) : texts[k]!).trimEnd();
      if (s) return [...s].at(-1);
    }
    return undefined;
  };
  /** i 番目のかけらの start より後で、最初の文字（空白・改行を除く） */
  const firstAfter = (i: number, start: number): string | undefined => {
    for (let k = i; k < texts.length; k++) {
      const s = (k === i ? texts[k]!.slice(start) : texts[k]!).trimStart();
      if (s) return [...s][0];
    }
    return undefined;
  };
  return texts.map((text, i) =>
    text.includes("\n")
      ? text.replace(BREAK, (m: string, offset: number) => {
          const before = lastBefore(i, offset);
          const after = firstAfter(i, offset + m.length);
          return before && after && JA.test(before) && JA.test(after) ? "" : m;
        })
      : text,
  );
}

/** コードの中（改行に意味がある）は変えない */
const KEEP_BREAKS = "pre, code, textarea";

let hooked = false;
/** 整形している Markdown の URL（相対パスのリンクの基準。手元のファイル・貼り付けた内容ではなし） */
let baseUrl: string | undefined;
/** 相対パスのリンクに付ける説明（無害化している間だけ使う） */
let relativeNote: string | undefined;
/** 手元のフォルダーから読んだ画像（src → blob: の URL。無害化している間だけ使う） */
let localImages: ReadonlyMap<string, string> | undefined;
/** 表示しなかった相対パスの画像の src（画像の拡張子のもの。無害化している間に集める） */
let skippedRelative: string[] = [];

/** スキームで始まる URL（https:・mailto: など）と、// で始まる URL */
const ABSOLUTE_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** 無害化のときにビューアーが付けるクラス（画像の代わりの表示・開けないリンク） */
export const OWN_CLASSES = ["image-skipped", "link-unavailable"];

/** 相対パスのリンクを開けないときの説明（ツールチップ） */
export const RELATIVE_LINK_NOTE = "手元のファイルの中の相対パスのリンクは開けません（URL で開いたファイルなら開けます）";

/**
 * 外部・相対パスの画像は読みに行かない（data: と、利用者が選んだフォルダーから読んだ画像（localImages）だけ表示する）。リンクは新しいタブで開く。ただし、ページの中へのリンク（# で始まる）は
 * 同じタブで、見出しまでスクロールする（viewer/links.ts）。相対パスのリンクは、URL で開いたファイルならその URL を基準にし、
 * 手元のファイルなら開けないのでリンクにしない
 */
function addHooks() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    const src = node instanceof HTMLImageElement ? (node.getAttribute("src") ?? "").trim() : "";
    const local = src ? localImages?.get(src) : undefined;
    if (local) {
      node.setAttribute("src", local);
    } else if (node instanceof HTMLImageElement && !/^data:image\//i.test(src)) {
      if (src && !ABSOLUTE_URL.test(src) && !baseUrl && isImagePath(src)) skippedRelative.push(src);
      const alt = node.getAttribute("alt");
      const note = document.createElement("span");
      note.className = "image-skipped";
      note.setAttribute("data-mojilytics-ui", "");
      note.textContent = alt ? `［画像: ${alt}］` : "［画像］";
      node.replaceWith(note);
    } else if (node instanceof HTMLAnchorElement && node.hasAttribute("href")) {
      const href = node.getAttribute("href")!.trim();
      if (href.startsWith("#")) {
        node.removeAttribute("target");
        return;
      }
      if (!ABSOLUTE_URL.test(href)) {
        if (!baseUrl || !URL.canParse(href, baseUrl)) {
          node.removeAttribute("href");
          node.removeAttribute("target");
          node.className = "link-unavailable";
          node.title = relativeNote ?? RELATIVE_LINK_NOTE;
          return;
        }
        node.href = new URL(href, baseUrl).href;
      }
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    }
  });
}

/**
 * 見出しの id（GitHub と同じ作り方: 小文字にし、文字・数字・空白・ハイフン・下線のほかを除き、空白をハイフンにする。
 * 同じものが続けば -1・-2 を付ける）
 */
export function headingSlug(text: string, used: Map<string, number>): string {
  const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-");
  let slug = base;
  while (used.has(slug)) {
    const n = used.get(base)! + 1;
    used.set(base, n);
    slug = `${base}-${n}`;
  }
  used.set(slug, 0);
  return slug;
}

/**
 * 無害化の設定。base は相対パスのリンクの基準、note は基準がないときの説明、forbidAttr は取り除く属性（style のほか）、
 * images は手元のフォルダーから読んだ画像（src → blob: の URL）
 */
export interface CleanOptions {
  base?: string;
  note?: string;
  forbidAttr?: string[];
  images?: ReadonlyMap<string, string>;
}

/**
 * HTML を無害化し、日本語の文字どうしの間の改行を取り除き、id を付けた要素（body）にする（Markdown と貼り付けた HTML で共通）。
 * 見出しには id を付け、HTML の中の id と一緒に MD_ID_PREFIX を前に付ける（ビューアーの画面の id と重ねない）
 */
export function cleanHtml(html: string, options: CleanOptions = {}): Element | null {
  addHooks();
  baseUrl = options.base;
  relativeNote = options.note;
  localImages = options.images;
  let body: Element | null;
  try {
    body = DOMPurify.sanitize(html, {
      RETURN_DOM: true,
      // フォームの部品・スタイルは要らない（ページの見た目を崩す・入力欄が mojilytics の対象外になる）
      FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "option"],
      FORBID_ATTR: ["style", ...(options.forbidAttr ?? [])],
      ADD_ATTR: ["target"],
    });
  } finally {
    baseUrl = undefined;
    relativeNote = undefined;
    localImages = undefined;
  }
  if (!body) return null;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  // コードの中のかけらは改行を変えないが、前後の文字としては見る（`code` の直後の改行は残る）
  const texts = joinJapaneseBreaks(nodes.map((n) => n.data));
  nodes.forEach((n, i) => {
    if (!n.parentElement?.closest(KEEP_BREAKS) && n.data !== texts[i]) n.data = texts[i]!;
  });
  for (const el of body.querySelectorAll("[id]")) el.id = MD_ID_PREFIX + el.id;
  const used = new Map<string, number>();
  for (const h of body.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")) {
    const slug = headingSlug(h.textContent ?? "", used);
    if (!h.id && slug) h.id = MD_ID_PREFIX + slug;
  }
  return body;
}

/** 整形した Markdown。missingImages は、表示しなかった相対パスの画像の src（手元のファイルで、フォルダーから読めていないもの） */
export interface RenderedMarkdown {
  html: string;
  missingImages: string[];
}

/**
 * Markdown を、無害化した HTML（文字列）にする。base は Markdown の URL（相対パスのリンクの基準。手元のファイルではなし）、
 * images は手元のフォルダーから読んだ画像（src → blob: の URL）
 */
export function renderMarkdown(source: string, base?: string, images?: ReadonlyMap<string, string>): RenderedMarkdown {
  skippedRelative = [];
  try {
    const html = cleanHtml(marked.parse(source, { async: false, gfm: true }), { base, images })?.innerHTML ?? "";
    return { html, missingImages: [...new Set(skippedRelative)] };
  } finally {
    skippedRelative = [];
  }
}
