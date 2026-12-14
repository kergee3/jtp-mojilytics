// クリップボードの内容を開く（docs/viewer-spec.md 4.6）。Ctrl+V（paste イベント）と「貼り付けて開く」（navigator.clipboard.read）で使う。
// ファイルが入っていればファイルとして開く。文字は、Markdown らしければ Markdown、段落・見出し・表などのある HTML なら
// 書式付き（無害化した HTML）、どちらでもなければテキストとして表示する

import { cleanHtml, OWN_CLASSES } from "./markdown";

/** 貼り付けた文字（html は書式付きでコピーしたときの HTML。無害化する前） */
export interface PastedContent {
  kind: "pasted";
  text: string;
  html?: string;
}

/** 貼り付けた内容の表示の形式。html の body は無害化した HTML */
export type PastedFormat = { kind: "markdown" } | { kind: "html"; body: string } | { kind: "text" };

export const PASTE_MESSAGES = {
  empty: "貼り付けた内容に、開ける文字がありません。文字か、テキスト・Markdown・PDF・Word（.docx）のファイルをコピーしてから貼り付けてください。",
  denied: "クリップボードを読めませんでした（ブラウザーが読み取りを許可していません）。この画面で Ctrl+V を押しても開けます。",
} as const;

/** 貼り付けた HTML の相対パスのリンクの説明（元の場所が分からない） */
export const PASTED_LINK_NOTE = "貼り付けた内容の中の相対パスのリンクは開けません（元の場所が分かりません）";

/**
 * 貼り付けた HTML から取り除く属性。コピー元のページ・Word・Excel の見た目（大きさ・色・配置）は持ち込まない。
 * クラスも持ち込まないが、無害化のときにビューアーが付けるクラス（OWN_CLASSES）は残すので、無害化の後で外す
 */
const PRESENTATIONAL_ATTRS = [
  "width",
  "height",
  "align",
  "valign",
  "bgcolor",
  "color",
  "face",
  "size",
  "border",
  "cellpadding",
  "cellspacing",
  "background",
];

/** 書式付きで表示する HTML の印（段落・見出し・リスト・表・引用・整形済み）。div と span だけの HTML（コードエディターからのコピーなど）は文字で表示する */
const STRUCTURE = "p, h1, h2, h3, h4, h5, h6, li, table, blockquote, pre, dl";

/** 貼り付けた内容の名前（ツールバーと <title> に出す） */
export function pastedName(date = new Date()): string {
  return `貼り付けた内容（${date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}）`;
}

const MD_HEADING = /^#{1,6}[ \t]+\S/;
const MD_FENCE = /^[ \t]{0,3}(?:```|~~~)/;
const MD_TABLE_RULE = /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/;
const MD_LINK = /!?\[[^\]\n]+\]\([^)\s]+(?:[ \t]+"[^"\n]*")?\)/;
const MD_LIST = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\S/;
const MD_QUOTE = /^[ \t]{0,3}>/;
const MD_EMPHASIS = /(\*\*|__)\S(?:[^\n]*?\S)?\1/;

/**
 * 文字が Markdown らしいか。見出し（# ）・コードブロック（```）・表の区切り（|---|）・リンク（[文字](URL)）のどれかがあれば Markdown とする。
 * リスト・引用・強調（**）は、普通の文章にもあり得るので、2 種類以上あるときだけ Markdown とする
 */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r\n?|\n/);
  let fences = 0;
  const weak = new Set<string>();
  for (const line of lines) {
    if (MD_FENCE.test(line)) fences++;
    if (MD_HEADING.test(line) || MD_TABLE_RULE.test(line)) return true;
    if (MD_LIST.test(line)) weak.add("list");
    if (MD_QUOTE.test(line)) weak.add("quote");
  }
  if (fences >= 2 || MD_LINK.test(text)) return true;
  if (MD_EMPHASIS.test(text)) weak.add("emphasis");
  return weak.size >= 2;
}

/** 貼り付けた内容を、どの形式で表示するか決める。Markdown らしい文字を優先する（エディターからのコピーは HTML も付くため） */
export function pastedFormat(content: PastedContent): PastedFormat {
  if (content.text.trim() && looksLikeMarkdown(content.text)) return { kind: "markdown" };
  if (content.html) {
    const body = cleanHtml(content.html, { note: PASTED_LINK_NOTE, forbidAttr: PRESENTATIONAL_ATTRS });
    for (const el of body?.querySelectorAll("[class]") ?? []) if (!OWN_CLASSES.includes(el.className)) el.removeAttribute("class");
    // コピー元のページの <main> は <div> にする（ビューアーの <main> の中に <main> を置かない）
    for (const main of body?.querySelectorAll("main") ?? []) {
      const div = document.createElement("div");
      div.append(...main.childNodes);
      main.replaceWith(div);
    }
    if (body?.querySelector(STRUCTURE) && body.textContent?.trim()) return { kind: "html", body: body.innerHTML };
  }
  return { kind: "text" };
}

/** 貼り付けた HTML の文字（text/plain がないとき） */
function textOfHtml(html: string): string {
  return new DOMParser().parseFromString(html, "text/html").body.innerText ?? "";
}

function contentOf(text: string, html: string): PastedContent | null {
  const plain = text || (html ? textOfHtml(html) : "");
  if (!plain.trim()) return null;
  return { kind: "pasted", text: plain, ...(html.trim() ? { html } : {}) };
}

/**
 * paste イベントのクリップボードの内容。画像ではないファイルがあれば、最初の 1 つ（ドロップと同じく開く）。
 * なければ文字（書式付きなら HTML も）。開けるものがなければ null
 */
export function fromDataTransfer(data: DataTransfer): File | PastedContent | null {
  const file = [...data.files].find((f) => !f.type.startsWith("image/"));
  if (file) return file;
  return contentOf(data.getData("text/plain"), data.getData("text/html"));
}

/**
 * 「貼り付けて開く」でクリップボードを読む（初めてのときはブラウザーが許可を求める）。開ける文字がなければ null。
 * 読み取りを断られたときは例外（呼び出し側で PASTE_MESSAGES.denied を出す）。ファイルは読めない（ブラウザーが渡すのは文字と画像だけ）
 */
export async function readClipboard(): Promise<PastedContent | null> {
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const read = async (type: string) => (item.types.includes(type) ? (await item.getType(type)).text() : "");
    const content = contentOf(await read("text/plain"), await read("text/html"));
    if (content) return content;
  }
  return null;
}
