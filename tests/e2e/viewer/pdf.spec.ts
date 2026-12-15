// ファイルビューアーの PDF のテキスト表示（docs/viewer-spec.md 4.4）。PDF はテスト用サーバーの pdf/<名前>.pdf（fixtures.ts の pdfFixture）を
// 読んで、ファイルとして選ぶ。拡張機能のパネルの PDF の分析（tests/e2e/pdf.spec.ts）と同じ数になることも確かめる

import { test, expect, openTarget, showWords, countOf } from "../fixtures";
import { openViewer, openPanelFor, num, pdfFile } from "./helpers";

const total = (panel: Parameters<typeof num>[0]) => num(panel, '[data-testid="total"]');

test("PDF をページごとのテキストにし、ヘッダー・フッターは本文の外に置く。「本文」はパネルの PDF の分析と同じ数", async ({
  context,
  extensionId,
  origin,
}) => {
  // 拡張機能のパネルで PDF を分析したときの数（ヘッダー・フッターは既定で数えない）
  const ext = await openTarget(context, extensionId, `${origin}/pdf/long-header-footer.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・3 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "long-header-footer"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 3 ページ");
  await expect(viewer.getByTestId("pdf-progress")).toHaveCount(0);
  const pages = viewer.locator(".pdf-page");
  await expect(pages).toHaveCount(3);
  await expect(pages.first().locator("p").first()).toHaveText("春の行事");
  // ページの区切りは 2 ページ目から。破線の中央に番号だけを、テキストではなく CSS の生成内容で描く
  await expect(pages.first().locator(".page-break")).toHaveCount(0);
  const breaks = viewer.locator(".page-break");
  await expect(breaks).toHaveCount(2);
  await expect(breaks.first()).toHaveText("");
  await expect(breaks.first()).toHaveAttribute("aria-label", "2 ページ");
  expect(await breaks.first().evaluate((el) => getComputedStyle(el, "::before").content)).toBe('"2"');
  // ページをまたいで選んでコピーすると、区切りと番号は入らず、前後の文だけが入る
  const last = await pages.nth(0).locator("p").last().textContent();
  const first = await pages.nth(1).locator("p").first().textContent();
  await viewer.bringToFront();
  const copied = await viewer.evaluate(async () => {
    const [one, two] = document.querySelectorAll(".pdf-page");
    const from = [...one!.querySelectorAll("p")].at(-1)!;
    const to = two!.querySelector("p")!;
    const range = document.createRange();
    range.setStart(from, 0);
    range.setEnd(to, to.childNodes.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.execCommand("copy");
    getSelection()!.removeAllRanges();
    return navigator.clipboard.readText();
  });
  expect(copied.replace(/\r\n/g, "\n").replace(/\n+/g, "\n").trim()).toBe(`${last}\n${first}`);
  // ヘッダー・フッターは <main> の外に、ページごとに置く
  await expect(viewer.locator("main").getByText("みなと町だより")).toHaveCount(0);
  const margins = viewer.getByTestId("pdf-margins");
  await expect(margins.locator(".margin-page")).toHaveCount(3);
  await expect(margins.locator(".margin-page").nth(1).locator("p")).toHaveText(["みなと町だより特集号", "- 2 -"]);

  const panel = await openPanelFor(context, extensionId, viewer);
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  await expect(panel.getByTestId("show-main")).toBeVisible();
  expect(await total(panel)).toBe(pdfTotal);
  // 「すべて」ではヘッダー・フッターも数える。「みなと町だより特集号」（10 字）と「- n -」（3 字）の 3 ページ分。ページ番号の見出しは数えない
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => total(panel)).toBe(pdfTotal + (10 + 3) * 3);
});

test("ページをまたいで切れた語（実現可能｜性）は、パネルの分析・テキスト表示・ページ表示のどれでもつながる", async ({
  context,
  extensionId,
  origin,
}) => {
  // どの行も「実現可能」で終わり「性」で始まる、40 字の行が 60 行の段落（2 ページ）。ページの境の 1 か所を含めて 59 か所がつながる
  const ext = await openTarget(context, extensionId, `${origin}/pdf/cross-page.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・2 ページ");
  const pdfTotal = await total(ext.panel);
  await searchCount(ext.panel, "実現可能性", "1 / 59 件");
  await showWords(ext.panel);
  const pdfWords = await num(ext.panel, '[data-testid="total-words"]');

  // テキスト表示: ページはページのまま分け、次のページの最初の行に印を付ける
  const viewer = await openViewer(context, origin, await pdfFile(origin, "cross-page"));
  await expect(viewer.getByTestId("pdf-progress")).toHaveCount(0);
  const pages = viewer.locator(".pdf-page");
  await expect(pages).toHaveCount(2);
  await expect(pages.nth(0).locator("p").last()).toHaveText(/実現可能$/);
  await expect(pages.nth(1).locator("p").first()).toHaveText(/^性/);
  await expect(pages.nth(1).locator("p").first()).toHaveAttribute("data-mojilytics-continues", "");
  await expect(viewer.locator("[data-mojilytics-continues]")).toHaveCount(1);
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
  await searchCount(panel, "実現可能性", "1 / 59 件");
  // ページをまたいだ一致も、1 つの範囲としてハイライトする
  const searched = () => viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()));
  await expect.poll(searched).toEqual(Array(59).fill("実現可能性"));
  await showWords(panel);
  expect(await num(panel, '[data-testid="total-words"]')).toBe(pdfWords);

  // ページ表示: 文字の層の、次のページの最初の行に印を付ける（ページ表示を選んだビューアーで開く。パネルはタブを URL で探すので、
  // 同じ URL のテキスト表示のビューアーは閉じる）
  await panel.close();
  await viewer.close();
  const paged = await context.newPage();
  await paged.addInitScript(() => localStorage.setItem("mojilytics-viewer-pdf-view", "page"));
  await paged.goto(`${origin}/viewer/index.html`);
  await paged.getByTestId("file-input").setInputFiles(await pdfFile(origin, "cross-page"));
  await expect(paged.getByTestId("pdf-view-page")).toHaveAttribute("aria-pressed", "true");
  await expect(paged.locator("main .pv-page")).toHaveCount(2);
  await expect(paged.locator("main .pv-page").nth(1).locator("text.pv-line").first()).toHaveAttribute("data-mojilytics-continues", "");
  await expect(paged.locator("[data-mojilytics-continues]")).toHaveCount(1);
  const pagedPanel = await openPanelFor(context, extensionId, paged);
  expect(await total(pagedPanel)).toBe(pdfTotal);
  await searchCount(pagedPanel, "実現可能性", "1 / 59 件");
  await expect
    .poll(() =>
      paged.evaluate(() =>
        [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) =>
          (r as Range).startContainer.parentElement?.closest("svg.pv-text") ? (r as Range).toString() : "",
        ),
      ),
    )
    .toEqual(Array(59).fill("実現可能性"));
  await showWords(pagedPanel);
  expect(await num(pagedPanel, '[data-testid="total-words"]')).toBe(pdfWords);
});

/** パネルの検索のタブで語を検索し、件数を確かめる */
async function searchCount(panel: Parameters<typeof num>[0], query: string, count: string) {
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill(query);
  await expect(panel.getByTestId("search-count")).toHaveText(count);
}

test("大きな PDF は、読み終える前に読めたページまでを表示する。途中の表示は mojilytics に数えさせず、読み終えたら外す", async ({
  context,
  extensionId,
  origin,
}) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "large-300"));
  // 読み込みの途中: 読めたページまでを表示し、ページの数の欄に進み具合を出す（本文の上の「PDF を読み込んでいます…」は消す）
  const loading = viewer.getByTestId("pdf-loading");
  await expect(loading).toBeVisible();
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 300 ページ");
  await expect(viewer.getByTestId("pdf-progress")).toHaveCount(0);
  const article = viewer.locator("article.pdf-body");
  await expect(article).toHaveAttribute("data-mojilytics-ui", "");
  await expect(article).toHaveAttribute("aria-busy", "true");
  expect(await viewer.locator(".pdf-page").count()).toBeLessThan(300);
  // 読み終えたら、全ページを組み立て直し、印を外す
  await expect(loading).toHaveCount(0, { timeout: 60_000 });
  await expect(viewer.locator(".pdf-page")).toHaveCount(300);
  await expect(article).not.toHaveAttribute("data-mojilytics-ui");
  await expect(article).not.toHaveAttribute("aria-busy");
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBeGreaterThan(300 * 1000);
});

test("行をまたぐ語をつないで表示し、ページの中でハイライト・出現の移動ができる", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "large-3"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 3 ページ");
  const panel = await openPanelFor(context, extensionId, viewer);

  await showWords(panel);
  const key = await panel.locator("#tabpanel tbody tr[data-key]").first().getAttribute("data-key");
  const count = await countOf(panel, key!);
  expect(count).toBeGreaterThan(1);
  await panel.locator(`#tabpanel tbody tr[data-key="${key}"]`).getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（1 / ${count} 件）`);
  await panel.getByTestId("pick-next").click();
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（2 / ${count} 件）`);
  await expect
    .poll(() => viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search-current") ?? [])].map((r) => (r as Range).toString())))
    .toEqual([key]);
});

test("basic.pdf: 行・セルで折り返した語をつなぎ、検索のハイライトがページに付く", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "basic"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  const panel = await openPanelFor(context, extensionId, viewer);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("コミュニケーション");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  await panel.getByTestId("search-input").fill("セキュリティ");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  expect(await viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()))).toEqual([
    "セキュリティ",
  ]);
});

test("table.pdf: 罫線で囲まれた表を、結合セルも含めて表の形で表示する。数はパネルの PDF の分析と同じ", async ({ context, extensionId, origin }) => {
  // 拡張機能のパネルの PDF の分析でも、セルの中で折り返した語がつながる
  const ext = await openTarget(context, extensionId, `${origin}/pdf/table.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  const pdfTotal = await total(ext.panel);
  await ext.panel.getByTestId("tab-search").click();
  await ext.panel.getByTestId("search-input").fill("各教科の授業時数");
  await expect(ext.panel.getByTestId("search-count")).toHaveText("1 / 1 件");

  const viewer = await openViewer(context, origin, await pdfFile(origin, "table"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  const page = viewer.locator(".pdf-page");
  // 題名・前の段落・表・備考の順
  await expect(page.locator(":scope > p, :scope > table")).toHaveCount(4);
  await expect(page.locator(":scope > *").nth(2)).toHaveJSProperty("tagName", "TABLE");
  const rows = page.locator(".pdf-table tr");
  await expect(rows).toHaveCount(4);
  expect(await rows.evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => {
    const cell = td as HTMLTableCellElement;
    return cell.textContent + (cell.rowSpan > 1 ? `[r${cell.rowSpan}]` : "") + (cell.colSpan > 1 ? `[c${cell.colSpan}]` : "");
  })))).toEqual([
    ["区分[c2]", "第1学年", "第2学年"],
    ["各教科の授業時数[r2]", "国語", "306", "315"],
    ["算数", "136", "175"],
    ["総授業時数[c2]", "850", "910"],
  ]);

  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("各教科の授業時数");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
});

test("figure.pdf: ページに貼られた画像を、本文の間に図として描く。小さなアイコンは描かず、数はパネルの PDF の分析と同じ", async ({
  context,
  extensionId,
  origin,
}) => {
  const ext = await openTarget(context, extensionId, `${origin}/pdf/figure.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "figure"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  const page = viewer.locator(".pdf-page");
  // 題名・前の段落・図・図の題・後の段落の順。アイコンは図にしない
  await expect(page.locator(":scope > p, :scope > figure")).toHaveCount(5);
  await expect(page.locator(":scope > *").nth(2)).toHaveJSProperty("tagName", "FIGURE");
  await expect(page.locator(":scope > *").nth(3)).toHaveText("図 1 連携の概要");
  const img = viewer.getByTestId("pdf-figure").locator("img");
  await expect(img).toHaveJSProperty("complete", true);
  // 図の部分だけを描いた: 真ん中は黄色、角に近い所は青（元の canvas の色）
  const colors = await img.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const c = document.createElement("canvas");
    c.width = el.naturalWidth;
    c.height = el.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(el, 0, 0);
    const at = (x: number, y: number) => [...ctx.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data.slice(0, 3)];
    return { ratio: el.naturalWidth / el.naturalHeight, center: at(0.5, 0.5), corner: at(0.1, 0.1) };
  });
  expect(colors.ratio).toBeCloseTo(2, 1);
  const near = (rgb: number[], hex: string) => rgb.every((v, k) => Math.abs(v - parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16)) <= 24);
  expect(near(colors.center, "#f4c542")).toBe(true);
  expect(near(colors.corner, "#2a7ab0")).toBe(true);

  // 図には文字がないので、数は変わらない
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
});

test("schedule.pdf: 線で描いた工程表を図として描き、中の文字を透明にして重ねる。数はパネルの PDF の分析と同じ", async ({
  context,
  extensionId,
  origin,
}) => {
  const ext = await openTarget(context, extensionId, `${origin}/pdf/schedule.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "schedule"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  const page = viewer.locator(".pdf-page");
  // 題名・前の段落・図・後の段落の順。月や工程の名前は、ばらばらの行にならない
  await expect(page.locator(":scope > *")).toHaveCount(4);
  await expect(page.locator(":scope > *").nth(2)).toHaveJSProperty("tagName", "FIGURE");
  await expect(page.locator(":scope > p", { hasText: "4月" })).toHaveCount(0);
  const figure = viewer.getByTestId("pdf-figure");
  await expect(figure.locator("img")).toHaveJSProperty("complete", true);
  // 図の中の文字: 月の行の後に、工程ごとに見出しと説明を左から。改行した説明（1 行目が短い）はつながない
  const texts = figure.getByTestId("figure-text").locator(":scope > div");
  await expect(texts).toHaveText([
    "工程",
    ...["4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月", "1月", "2月", "3月"],
    "設計",
    "要件の確認",
    "開発",
    "開発した",
    "機能の引き渡し",
    "試験",
    "運用",
  ]);
  // 透明な字を、PDF の字の位置に置く（「工程」は図の左上の近く）
  expect(await texts.first().evaluate((el) => getComputedStyle(el).color)).toBe("rgba(0, 0, 0, 0)");
  const [fig, first] = await Promise.all([figure.boundingBox(), texts.first().boundingBox()]);
  expect(first!.x - fig!.x).toBeLessThan(fig!.width * 0.1);
  expect(first!.y - fig!.y).toBeLessThan(fig!.height * 0.15);
  // 選んでコピーすると、文字ごとに行が分かれる
  const copied = await figure.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el.querySelector('[data-testid="figure-text"]')!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    return getSelection()!.toString();
  });
  expect(copied.split("\n").filter(Boolean).slice(0, 3)).toEqual(["工程", "4月", "5月"]);

  // 図の中の文字も数える（パネルの PDF の分析と同じ数）
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
});

test("turned.pdf: 横向きに置いた構成図を図として描き、中の字を同じ向きに回して重ねる。数はパネルの PDF の分析と同じ", async ({
  context,
  extensionId,
  origin,
}) => {
  const ext = await openTarget(context, extensionId, `${origin}/pdf/turned.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "turned"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  const page = viewer.locator(".pdf-page");
  // 題名・前の段落・図・後の段落の順。図の中の字は、ばらばらの行にならない
  await expect(page.locator(":scope > *")).toHaveCount(4);
  await expect(page.locator(":scope > *").nth(2)).toHaveJSProperty("tagName", "FIGURE");
  const figure = viewer.getByTestId("pdf-figure");
  await expect(figure.locator("img")).toHaveJSProperty("complete", true);
  // 縦長の図（横向きの図を回したまま描く）
  const fig = (await figure.boundingBox())!;
  expect(fig.height).toBeGreaterThan(fig.width * 1.5);
  // 字の向きで見た左（ページの下）から。折り返した名前はつなぎ、並べた語は分ける
  const texts = figure.getByTestId("figure-text").locator(":scope > div");
  await expect(texts).toHaveText(["問題情報管理システム", "CBTシステム", "問題の登録", "ログイン", "受検", "結果確認", "テスト作成サイト"]);
  // 回した透明な字を、PDF の字の位置に置く（「テスト作成サイト」は図の上の方、「問題情報管理システム」は下の方）
  const name = texts.filter({ hasText: "問題情報管理システム" });
  expect(await name.evaluate((el) => getComputedStyle(el).transform)).toMatch(/^matrix\(0, -1, 1, 0,/);
  const [low, high] = await Promise.all([name.boundingBox(), texts.filter({ hasText: "テスト作成サイト" }).boundingBox()]);
  expect(low!.height).toBeGreaterThan(low!.width);
  expect(low!.y).toBeGreaterThan(fig.y + fig.height / 2);
  expect(high!.y + high!.height).toBeLessThan(fig.y + fig.height / 2);

  // 図の中の字も数える（パネルの PDF の分析と同じ数）
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
});

test("figure.pdf: 図の「コピー」で図を PNG の画像としてコピーする。図をこのページの中にドロップしても開かず、ほかから来た画像は開かずに理由を示す", async ({
  context,
  origin,
}) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "figure"));
  const figure = viewer.getByTestId("pdf-figure");
  const img = figure.locator("img");
  await expect(img).toHaveJSProperty("complete", true);

  // ボタンは図にポインターを載せたときに出す
  const button = figure.getByTestId("figure-copy");
  await expect(button).toHaveCSS("opacity", "0");
  await figure.hover();
  await expect(button).toHaveCSS("opacity", "1");
  await button.click();
  await expect(button).toHaveText("コピーしました");
  const copied = await viewer.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item!.getType("image/png");
    const bitmap = await createImageBitmap(blob);
    return { types: item!.types, width: bitmap.width, height: bitmap.height };
  });
  const natural = await img.evaluate((el: HTMLImageElement) => ({ width: el.naturalWidth, height: el.naturalHeight }));
  expect(copied).toEqual({ types: ["image/png"], ...natural });
  await expect(button).toHaveText("コピー");
  // ボタンの文字は、選んだ文字のコピーに入らない
  const selected = await viewer.evaluate(() => {
    getSelection()!.selectAllChildren(document.querySelector("main#content")!);
    return getSelection()!.toString();
  });
  expect(selected).toContain("図 1 連携の概要");
  expect(selected).not.toContain("コピー");

  // 図の画像をファイルとしてドロップする（このページの中からのドラッグか、ほかのウィンドウからか）
  const drop = (fromThisPage: boolean) =>
    img.evaluate(async (el: HTMLImageElement, fromThisPage) => {
      const data = new DataTransfer();
      data.items.add(new File([await (await fetch(el.src)).blob()], "figure.png", { type: "image/png" }));
      if (fromThisPage) el.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: data }));
      document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
      if (fromThisPage) el.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
    }, fromThisPage);
  await drop(true);
  await expect(viewer.getByTestId("error")).toHaveCount(0);
  await drop(false);
  await expect(viewer.getByTestId("error")).toHaveText("画像のファイルは開けません。開けるのはテキスト・Markdown・PDF・Word（.docx）のファイルです。");
  // 表示中の PDF は残す
  await expect(viewer.getByTestId("file-name")).toHaveText("figure.pdf");
  await expect(figure).toHaveCount(1);
});

test("styles.pdf: 太字・斜体・下線・字の大きさ・明朝の段落を反映する。数はパネルの PDF の分析と同じ", async ({ context, extensionId, origin }) => {
  const ext = await openTarget(context, extensionId, `${origin}/pdf/styles.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "styles"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  const page = viewer.locator(".pdf-page");
  // 本文はゴシック（いちばん多い書体）
  await expect(viewer.locator(".pdf-body")).toHaveClass(/pdf-sans/);
  // 段落の数は数えない。長い段落の折り返しの位置は、印刷するフォント（Windows・Linux）で変わり、
  // 段落が分かれることがある（行をつなぐ規則による）。行は中の文で探す
  const lines = page.locator(":scope > p");
  const line = (text: string) => lines.filter({ hasText: text });
  // 題名は太字で、本文より大きい
  const title = lines.first();
  await expect(title).toHaveText("町の図書館だより");
  await expect(title.locator("b")).toHaveText("町の図書館だより");
  const fontSize = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
  const body = await line("平日は夜八時まで").evaluate(fontSize);
  expect(await title.evaluate(fontSize)).toBeGreaterThan(body * 1.5);
  // 行の一部の太字・斜体・下線
  await expect(line("平日は夜八時まで").locator("b")).toHaveText("平日は夜八時まで");
  await expect(line("入り口の右の棚").locator("i")).toHaveText("入り口の右の棚");
  await expect(line("貸出の日から二週間").locator("u")).toHaveText("貸出の日から二週間");
  // 明朝の段落
  await expect(line("読書週間には").locator(".pdf-serif")).toHaveText("読書週間には、昔の町の写真の展示も行います。");
  // 小さい注は本文より小さい
  expect(await line("祝日は夕方五時").evaluate(fontSize)).toBeLessThan(body);

  // 書体はインラインの要素なので、数は変わらない
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
});

test("links.pdf: Web のページへのリンクと文の中の URL は新しいタブで開き、同じ PDF のページへのリンクはその行までスクロールする。数はパネルの PDF の分析と同じ", async ({
  context,
  extensionId,
  origin,
}) => {
  const ext = await openTarget(context, extensionId, `${origin}/pdf/links.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・3 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "links"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 3 ページ");
  const body = viewer.locator(".pdf-body");
  // リンクの注釈の字だけをリンクにする
  const guide = body.getByRole("link", { name: "利用の手引き" });
  await expect(guide).toHaveAttribute("href", "https://example.com/guide");
  await expect(guide).toHaveAttribute("target", "_blank");
  await expect(body.locator("p").filter({ has: viewer.getByRole("link", { name: "利用の手引き" }) })).toHaveText("詳しくは利用の手引きを見てください。");
  // 文の中に書かれた URL もリンクにする
  const manual = body.getByRole("link", { name: "https://example.org/manual" });
  await expect(manual).toHaveAttribute("href", "https://example.org/manual");
  await expect(manual).toHaveAttribute("target", "_blank");

  // 同じ PDF のページへのリンクは、行き先の行がツールバーのすぐ下に来るまでスクロールする。ビューアーの URL の # は変えない
  const toSummary = body.getByRole("link", { name: "まとめの節へ移る" });
  await expect(toSummary).toHaveAttribute("data-pdf-page", "1");
  await expect(toSummary).not.toHaveAttribute("target", /./);
  const heading = viewer.locator('.pdf-page[data-page="2"] p').filter({ hasText: /^まとめ$/ });
  await expect(heading).toHaveCount(1);
  const nearTop = () =>
    heading.evaluate((el) => {
      const bar = document.querySelector<HTMLElement>(".toolbar")!.getBoundingClientRect().bottom;
      const top = el.getBoundingClientRect().top;
      return top >= bar - 1 && top <= bar + 40;
    });
  expect(await nearTop()).toBe(false);
  await toSummary.click();
  await expect.poll(nearTop).toBe(true);
  expect(await viewer.evaluate(() => location.hash)).toBe("");

  // リンクはインラインの要素なので、数は変わらない
  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
});

test("文字のない PDF・パスワード付きの PDF は、理由を示す", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "image-only"));
  await expect(viewer.getByTestId("error")).toHaveText("この PDF には文字のデータがありません（画像だけの PDF など）。");
  await expect(viewer.locator(".pdf-page")).toHaveCount(0);

  await viewer.getByTestId("file-input").setInputFiles(await pdfFile(origin, "password"));
  await expect(viewer.getByTestId("error")).toHaveText("パスワード付きの PDF は分析できません。");

  // 拡張子が違っても、中身が PDF なら PDF として開く
  const basic = await pdfFile(origin, "basic");
  await viewer.getByTestId("file-input").setInputFiles({ ...basic, name: "basic.bin", mimeType: "application/octet-stream" });
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  await expect(viewer.getByTestId("error")).toHaveCount(0);
});
