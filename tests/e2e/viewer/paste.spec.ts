// ファイルビューアーの貼り付け（docs/viewer-spec.md 4.6）。Ctrl+V と「貼り付けて開く」で、クリップボードの文字・書式付きの内容・
// Markdown を開き、mojilytics で分析する。クリップボードはテストの中で navigator.clipboard.write で書く（fixtures.ts で読み書きを許可している）

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { openPanelFor } from "./helpers";

/** ビューアーを、ファイルを開かずに開く */
async function openEmptyViewer(context: BrowserContext, origin: string) {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);
  await expect(viewer.getByTestId("app-menu")).toBeVisible();
  return viewer;
}

/** クリップボードに書く（形式ごとの中身。書くにはそのページにフォーカスが要る） */
async function copy(page: Page, items: Record<string, string>) {
  await page.bringToFront();
  await page.evaluate(async (entries) => {
    const blobs = Object.fromEntries(Object.entries(entries).map(([type, value]) => [type, new Blob([value], { type })]));
    await navigator.clipboard.write([new ClipboardItem(blobs)]);
  }, items);
}

/**
 * HTML をそのまま貼り付ける（Ctrl+V の paste イベントを、中身を付けて送る）。Word などほかのアプリからのコピーは、HTML がそのまま届く。
 * navigator.clipboard.write で書くと、Chrome が HTML を無害化し、相対パスを書いたページの URL で絶対 URL に直すので、
 * ビューアーの無害化を確かめるにはこちらを使う
 */
async function pasteRaw(page: Page, items: Record<string, string>) {
  await page.evaluate((entries) => {
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(entries)) data.setData(type, value);
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, items);
}

/** Word・Web ページから段落・表をコピーしたときに近い HTML（クラス・スタイル・Office の要素、段落の途中の改行、コピー元の <main>、スクリプト・外部の画像） */
const WORD_HTML = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"><style>p.MsoNormal { color: red }</style></head>
<body><!--StartFragment--><main><h1 class="MsoTitle" style="color:red">町の図書館だより</h1>
<p class=MsoNormal style='margin:0'>本を借りるときは、カードを
窓口に出してください。<o:p></o:p></p>
<table class=MsoTableGrid border=1 width=300 cellpadding=4><tr><td class=xl65 bgcolor=yellow>開館日</td><td>月曜日から金曜日</td></tr></table>
<p><a href="https://example.com/">図書館のサイト</a>と<a href="guide.html">手引き</a></p>
<script>window.__xss = 1</script><img src="https://example.com/map.png" alt="地図" onerror="window.__xss = 2"></main><!--EndFragment--></body></html>`;
const WORD_TEXT = "町の図書館だより\n本を借りるときは、カードを窓口に出してください。\n開館日\t月曜日から金曜日\n図書館のサイトと手引き";

test("Ctrl+V でコピーした文字を開く。文字コードの選択は出さず、mojilytics で数える", async ({ context, extensionId, origin }) => {
  const viewer = await openEmptyViewer(context, origin);
  await copy(viewer, { "text/plain": "貼り付けた日本語の文章。\n二行目" });
  await viewer.keyboard.press("Control+V");
  await expect(viewer.getByTestId("file-name")).toHaveText(/^貼り付けた内容（\d\d:\d\d）$/);
  await expect(viewer.getByTestId("content").locator("pre")).toHaveText("貼り付けた日本語の文章。\n二行目");
  await expect(viewer.getByTestId("encoding")).toHaveCount(0);
  await expect(viewer.getByTestId("view-rendered")).toHaveCount(0);
  await expect(viewer).toHaveTitle(/^貼り付けた内容（\d\d:\d\d） - mojilytics ビューアー$/);

  const panel = await openPanelFor(context, extensionId, viewer);
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("二行目");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
});

test("Word・Web ページの書式付きの内容は、見出し・段落・表を再現し、見た目の属性とスクリプトを除く。「文字だけ」に切り替えられる", async ({
  context,
  extensionId,
  origin,
}) => {
  const viewer = await openEmptyViewer(context, origin);
  await pasteRaw(viewer, { "text/html": WORD_HTML, "text/plain": WORD_TEXT });
  const body = viewer.getByTestId("content").locator("article.pasted-html");
  await expect(body.locator("h1")).toHaveText("町の図書館だより");
  // 段落の途中の改行（日本語どうし）は取り除く
  await expect(body.locator("p").first()).toHaveText("本を借りるときは、カードを窓口に出してください。");
  await expect(body.locator("td")).toHaveText(["開館日", "月曜日から金曜日"]);
  // コピー元の見た目（クラス・スタイル・大きさ・色）は持ち込まない
  expect(await body.evaluate((el) => el.querySelectorAll("[class]:not(.link-unavailable):not(.image-skipped), [style], [width], [border], [bgcolor], [cellpadding]").length)).toBe(0);
  // リンクは新しいタブ。元の場所が分からない相対パスのリンクはリンクにしない
  await expect(body.getByRole("link", { name: "図書館のサイト" })).toHaveAttribute("target", "_blank");
  const relative = body.locator(".link-unavailable");
  await expect(relative).toHaveText("手引き");
  await expect(relative).not.toHaveAttribute("href");
  await expect(relative).toHaveAttribute("title", /貼り付けた内容の中の相対パスのリンクは開けません/);
  // スクリプトは動かさず、外部の画像は読みに行かない
  await expect(body.locator(".image-skipped")).toHaveText("［画像: 地図］");
  // コピー元の <main> は <div> にする（ビューアーの <main> は 1 つ）
  await expect(viewer.locator("main")).toHaveCount(1);
  expect(await viewer.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  await expect(viewer.getByTestId("encoding")).toHaveCount(0);

  // 「文字だけ」はクリップボードの文字（text/plain）
  await expect(viewer.getByTestId("view-rendered")).toHaveText("書式あり");
  await viewer.getByTestId("view-source").click();
  await expect(viewer.getByTestId("content").locator("pre")).toHaveText(WORD_TEXT);
  await viewer.getByTestId("view-rendered").click();
  await expect(body.locator("h1")).toBeVisible();

  const panel = await openPanelFor(context, extensionId, viewer);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("カードを窓口");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
});

test("Markdown の文字は整形して表示する（エディターが付ける HTML より優先する）。div と span だけの HTML は文字で表示する", async ({ context, origin }) => {
  const viewer = await openEmptyViewer(context, origin);
  const markdown = "## 使い方\n\n- **一つ目**の手順\n- 二つ目の手順\n";
  // コードエディターのコピーに近い HTML（行ごとの div と色の span）
  const editorHtml = (text: string) => `<div style="font-family: monospace">${text.split("\n").map((l) => `<div><span style="color:#333">${l}</span></div>`).join("")}</div>`;
  await copy(viewer, { "text/plain": markdown, "text/html": editorHtml(markdown) });
  await viewer.keyboard.press("Control+V");
  const content = viewer.getByTestId("content");
  await expect(content.locator("article.markdown-body h2")).toHaveText("使い方");
  await expect(content.locator("li")).toHaveText(["一つ目の手順", "二つ目の手順"]);
  await expect(viewer.getByTestId("view-rendered")).toHaveText("書式あり");

  const code = "const a = 1;\nconsole.log(a);";
  await copy(viewer, { "text/plain": code, "text/html": editorHtml(code) });
  await viewer.keyboard.press("Control+V");
  await expect(content.locator("pre")).toHaveText(code);
  await expect(viewer.getByTestId("view-rendered")).toHaveCount(0);
});

test("「貼り付けて開く」でクリップボードを読んで開く。入力欄の中の Ctrl+V は入力欄に貼り付ける。文字がなければ知らせる", async ({
  context,
  origin,
}) => {
  const viewer = await openEmptyViewer(context, origin);
  await copy(viewer, { "text/plain": "https://example.com/memo.md" });
  // 入力欄（PDF のページ番号の欄など）の中では開かない。ここでは仮の入力欄で確かめる
  await viewer.evaluate(() => document.querySelector("header")!.append(Object.assign(document.createElement("input"), { id: "scratch" })));
  await viewer.locator("#scratch").focus();
  await viewer.keyboard.press("Control+V");
  await expect(viewer.locator("#scratch")).toHaveValue("https://example.com/memo.md");
  await expect(viewer.getByTestId("file-name")).toHaveCount(0);

  await copy(viewer, { "text/html": WORD_HTML, "text/plain": WORD_TEXT });
  await viewer.getByTestId("app-menu").click();
  await viewer.getByTestId("open-paste").click();
  await expect(viewer.getByTestId("content").locator("article.pasted-html h1")).toHaveText("町の図書館だより");
  await expect(viewer.getByTestId("file-name")).toHaveText(/^貼り付けた内容/);

  await copy(viewer, { "text/plain": "  \n " });
  await viewer.getByTestId("app-menu").click();
  await viewer.getByTestId("open-paste").click();
  await expect(viewer.getByTestId("error")).toHaveText(/貼り付けた内容に、開ける文字がありません/);
  await viewer.locator("body").click({ position: { x: 5, y: 300 } });
  await viewer.keyboard.press("Control+V");
  await expect(viewer.getByTestId("error")).toHaveText(/貼り付けた内容に、開ける文字がありません/);
});
