// ビューアーの PDF のページ表示（docs/viewer-page-view.md）。ページの絵の上に見えない文字の層を置き、mojilytics の数がテキスト表示と
// 同じになること、ハイライトと出現の移動がページの上で使えること、拡大・表示の切り替えで「ページが変更されました」が出ないことを確かめる

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, showWords, countOf } from "../fixtures";
import { openPanelFor, num, pdfFile } from "./helpers";

const total = (panel: Page) => num(panel, '[data-testid="total"]');
const words = (panel: Page) => num(panel, '[data-testid="total-words"]');

/** ページ表示でビューアーを開き、PDF を選ぶ */
async function openPageView(context: BrowserContext, origin: string, name: string) {
  const viewer = await context.newPage();
  await viewer.addInitScript(() => localStorage.setItem("mojilytics-viewer-pdf-view", "page"));
  await viewer.goto(`${origin}/viewer/index.html`);
  await viewer.getByTestId("file-input").setInputFiles(await pdfFile(origin, name));
  await expect(viewer.getByTestId("pdf-view-page")).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.locator("main .pv-page").first()).toBeVisible();
  return viewer;
}

/** 文書の中のハイライトの範囲の文字 */
const highlighted = (viewer: Page, name: string) =>
  viewer.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);

/**
 * 画面の範囲の、暗い（字の）画素の数。スクリーンショットをページの canvas で読む（PNG を読むライブラリを入れない）。
 * ハイライトがページの絵の字を隠していないことを確かめる
 */
async function inkIn(viewer: Page, clip: { x: number; y: number; width: number; height: number }) {
  const png = (await viewer.screenshot({ clip })).toString("base64");
  return viewer.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, img.width, img.height).data;
    let dark = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i]! + px[i + 1]! + px[i + 2]! < 200) dark++;
    return dark;
  }, png);
}

for (const name of ["long-header-footer", "basic", "table", "schedule", "turned", "styles", "links"]) {
  test(`${name}.pdf: テキスト表示とページ表示で、文字の数・語の数が同じ。切り替えても「ページが変更されました」は出ない`, async ({
    context,
    extensionId,
    origin,
  }) => {
    const viewer = await context.newPage();
    await viewer.goto(`${origin}/viewer/index.html`);
    await viewer.getByTestId("file-input").setInputFiles(await pdfFile(origin, name));
    await expect(viewer.getByTestId("pdf-view-text")).toHaveAttribute("aria-pressed", "true");
    await expect(viewer.locator("article.pdf-body")).toBeVisible();
    const panel = await openPanelFor(context, extensionId, viewer);
    const textTotal = await total(panel);
    await showWords(panel);
    const textWords = await words(panel);
    await panel.getByTestId("scope-all").check();
    await expect(panel.getByTestId("total")).toBeVisible();
    const textAll = await total(panel);
    await panel.getByTestId("scope-main").check();

    // ページ表示に切り替える。mojilytics は知らせを出さずに数え直す
    await viewer.getByTestId("pdf-view-page").click();
    await expect(viewer.locator("main .pv-page").first()).toBeVisible();
    await expect(viewer.locator("article.pdf-body")).toHaveCount(0);
    await expect.poll(() => panel.getByTestId("total-words").count().then(async (n) => (n ? words(panel) : -1)), { timeout: 20_000 }).toBe(textWords);
    await expect(panel.getByTestId("changed")).toHaveCount(0);
    await panel.getByTestId("tab-charTypes").click();
    await expect.poll(() => total(panel)).toBe(textTotal);
    await panel.getByTestId("scope-all").check();
    await expect.poll(() => total(panel)).toBe(textAll);
  });
}

test("ページ表示: 行をまたぐ語の出現へ移動し、ハイライトがページの上の字に付く", async ({ context, extensionId, origin }) => {
  const viewer = await openPageView(context, origin, "large-3");
  const panel = await openPanelFor(context, extensionId, viewer);
  await showWords(panel);
  const key = await panel.locator("#tabpanel tbody tr[data-key]").first().getAttribute("data-key");
  const count = await countOf(panel, key!);
  expect(count).toBeGreaterThan(1);
  await panel.locator(`#tabpanel tbody tr[data-key="${key}"]`).getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（1 / ${count} 件）`);
  for (let i = 1; i < count; i++) await panel.getByTestId("pick-next").click();
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（${count} / ${count} 件）`);
  await expect.poll(() => highlighted(viewer, "mojilytics-search-current")).toEqual([key]);
  // 今の出現は文字の層（SVG）の字で、画面の中にあり、そのページの絵が描かれている
  const where = await viewer.evaluate(() => {
    const range = [...(CSS.highlights.get("mojilytics-search-current") ?? [])][0] as Range;
    const node = range.startContainer.parentElement!;
    const rect = range.getBoundingClientRect();
    const section = node.closest(".pv-page")!;
    return {
      inLayer: !!node.closest("svg.pv-text"),
      visible: rect.top >= 0 && rect.bottom <= innerHeight && rect.height > 0,
      inPage: (() => {
        const p = section.getBoundingClientRect();
        return rect.left >= p.left && rect.right <= p.right + 1 && rect.top >= p.top && rect.bottom <= p.bottom;
      })(),
      page: Number((section as HTMLElement).dataset.page),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    };
  });
  expect(where).toMatchObject({ inLayer: true, visible: true, inPage: true });
  await expect(viewer.locator(`main .pv-page[data-page="${where.page}"] .pv-image canvas`)).toHaveCount(1, { timeout: 10_000 });
  // ハイライト（不透明な背景）の所でも、ページの絵の字が見える（文字の層を乗算で重ねる）
  await expect.poll(() => inkIn(viewer, where.rect), { timeout: 10_000 }).toBeGreaterThan(20);

  // 拡大しても、文字は変わらないので数え直さず、ハイライトはそのまま
  const before = (await highlighted(viewer, "mojilytics-search")).length;
  await viewer.getByTestId("zoom-in").click();
  await viewer.getByTestId("zoom-in").click();
  await expect(viewer.getByTestId("zoom-input")).not.toHaveValue(/^(?:)$/);
  await viewer.waitForTimeout(500);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  expect((await highlighted(viewer, "mojilytics-search")).length).toBe(before);
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（${count} / ${count} 件）`);
});

test("ページ表示: 拡大率の操作と、ページ番号での移動", async ({ context, origin }) => {
  const viewer = await openPageView(context, origin, "large-3");
  const zoom = viewer.getByTestId("zoom-input");
  // 既定は幅に合わせる
  await expect(viewer.getByTestId("fit-page")).toBeVisible();
  const width = await viewer.locator("main .pv-page").first().evaluate((el) => el.getBoundingClientRect().width);
  const viewport = viewer.viewportSize()!.width;
  expect(width).toBeGreaterThan(viewport * 0.8);
  // ページに合わせると、1 ページ全体が画面に入る
  await viewer.getByTestId("fit-page").click();
  const height = await viewer.locator("main .pv-page").first().evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(viewer.viewportSize()!.height);
  // 拡大率を入れる
  await zoom.fill("100");
  await zoom.press("Enter");
  await expect(zoom).toHaveValue("100%");
  const a4 = await viewer.locator("main .pv-page").first().evaluate((el) => el.getBoundingClientRect().width);
  expect(Math.round(a4)).toBe(Math.round((595.92 * 96) / 72));
  await viewer.getByTestId("zoom-in").click();
  await expect(zoom).toHaveValue("110%");
  await viewer.getByTestId("zoom-out").click();
  await viewer.getByTestId("zoom-out").click();
  await expect(zoom).toHaveValue("90%");
  // 文字サイズ・表示幅はページ表示では出さない
  await expect(viewer.getByTestId("text-size-standard")).toBeHidden();
  await expect(viewer.getByTestId("width-standard")).toBeHidden();
  // ページ番号で移動する
  await viewer.getByTestId("page-input").fill("3");
  await viewer.getByTestId("page-input").press("Enter");
  await expect(viewer.getByTestId("page-input")).toHaveValue("3");
  await expect(viewer.locator('main .pv-page[data-page="3"] .pv-image canvas')).toHaveCount(1, { timeout: 10_000 });
});

test("ページ表示: ヘッダー・フッターは <main> の外の文字の層で、ページの上の同じ位置に重ねる", async ({ context, extensionId, origin }) => {
  const viewer = await openPageView(context, origin, "long-header-footer");
  await expect(viewer.locator("main").getByText("みなと町だより")).toHaveCount(0);
  const margins = viewer.getByTestId("pv-margins");
  await expect(margins.locator("text")).toHaveCount(6);
  // 重ねた箱は、本文のページと同じ位置・大きさ
  const boxes = await viewer.evaluate(() => {
    const a = [...document.querySelectorAll("main .pv-page")].map((e) => e.getBoundingClientRect());
    const b = [...document.querySelectorAll(".pv-margins .pv-page")].map((e) => e.getBoundingClientRect());
    return a.map((r, i) => [r.top - b[i]!.top, r.left - b[i]!.left, r.width - b[i]!.width]);
  });
  expect(boxes.flat().every((d) => Math.abs(d) < 0.5)).toBe(true);
  const panel = await openPanelFor(context, extensionId, viewer);
  const main = await total(panel);
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => total(panel)).toBe(main + (10 + 3) * 3);
});

test("ページ表示: リンクの範囲。同じ PDF のページへのリンクで移動し、戻るで戻る", async ({ context, origin }) => {
  const viewer = await openPageView(context, origin, "links");
  const inner = viewer.locator("main .pv-links a[data-pdf-page]").first();
  await expect(inner).toHaveCount(1);
  const target = Number(await inner.getAttribute("data-pdf-page"));
  await inner.click();
  await expect(viewer.getByTestId("page-input")).toHaveValue(String(target + 1));
  await expect(viewer.getByTestId("nav-back")).toBeEnabled();
  const external = viewer.locator("main .pv-links a[target=_blank]").first();
  await expect(external).toHaveAttribute("href", /^https?:/);
});

test("文字のない PDF は、ページ表示ではページを見せて理由を出し、テキスト表示では理由だけを出す", async ({ context, origin }) => {
  const viewer = await openPageView(context, origin, "image-only");
  await expect(viewer.getByTestId("no-text")).toHaveText("この PDF には文字がないので、mojilytics では分析できません。");
  await expect(viewer.locator("main .pv-image canvas").first()).toBeVisible({ timeout: 10_000 });
  await viewer.getByTestId("pdf-view-text").click();
  await expect(viewer.getByTestId("error")).toHaveText("この PDF には文字のデータがありません（画像だけの PDF など）。");
  await expect(viewer.locator(".pdf-page")).toHaveCount(0);
});

test("ページ表示: 選んでコピーすると、行ごとに改行が入り、つないだ行の中には入らない", async ({ context, origin }) => {
  const viewer = await openPageView(context, origin, "basic");
  const lines = await viewer.evaluate(() => [...document.querySelectorAll("main .pv-text text")].slice(0, 2).map((t) => t.textContent));
  await viewer.bringToFront();
  const copied = await viewer.evaluate(async () => {
    const [a, b] = document.querySelectorAll("main .pv-text text");
    const range = document.createRange();
    range.setStart(a!, 0);
    range.setEnd(b!, b!.childNodes.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    document.execCommand("copy");
    getSelection()!.removeAllRanges();
    return navigator.clipboard.readText();
  });
  expect(copied.replace(/\r\n/g, "\n").replace(/\n+/g, "\n").trim()).toBe(`${lines[0]}\n${lines[1]}`);
});
