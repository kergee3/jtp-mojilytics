// Markdown の整形（docs/viewer-spec.md 4.2）。marked で HTML にし、DOMPurify で無害化する。
// 整形すると段落の中の改行（ソフト改行）は空白として表示され、mojilytics には「シス テム」のように語の切れ目に見えるので、
// 日本語の文字どうしの間の改行は取り除く（PDF の行のつなぎ直しと同じ考え方。コードの中は変えない）

import { marked } from "marked";
import DOMPurify from "dompurify";
import { JA } from "@/src/core/pdf-text";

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

/** 外部・相対パスの画像は読みに行かない（data: だけ表示する）。リンクは新しいタブで開く */
function addHooks() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node instanceof HTMLImageElement && !/^data:image\//i.test(node.getAttribute("src") ?? "")) {
      const alt = node.getAttribute("alt");
      const note = document.createElement("span");
      note.className = "image-skipped";
      note.setAttribute("data-mojilytics-ui", "");
      note.textContent = alt ? `［画像: ${alt}］` : "［画像］";
      node.replaceWith(note);
    } else if (node instanceof HTMLAnchorElement && node.hasAttribute("href")) {
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    }
  });
}

/** Markdown を、無害化した HTML（文字列）にする */
export function renderMarkdown(source: string): string {
  addHooks();
  const html = marked.parse(source, { async: false, gfm: true });
  const body = DOMPurify.sanitize(html, {
    RETURN_DOM: true,
    // フォームの部品・スタイルは要らない（ページの見た目を崩す・入力欄が mojilytics の対象外になる）
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "option"],
    FORBID_ATTR: ["style"],
    ADD_ATTR: ["target"],
  });
  if (!body) return "";
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  // コードの中のかけらは改行を変えないが、前後の文字としては見る（`code` の直後の改行は残る）
  const texts = joinJapaneseBreaks(nodes.map((n) => n.data));
  nodes.forEach((n, i) => {
    if (!n.parentElement?.closest(KEEP_BREAKS) && n.data !== texts[i]) n.data = texts[i]!;
  });
  return body.innerHTML;
}
