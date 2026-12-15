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
  // 前のテストのパネルのタブが手前にあると、ビューアーのフレームが来ず、スクロールに合わせたページ番号が変わらない
  await viewer.bringToFront();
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
  // リンクの範囲は文字の層の下にあり、字の上のクリックは文字の層が受けてリンクに渡す。利用者と同じく、その位置をクリックする
  // 画面に描き終えてから押す（content-visibility: auto のページは、描くまで中身がポインターを受けない）
  await expect(viewer.locator('main .pv-page[data-page="1"] .pv-image canvas')).toHaveCount(1, { timeout: 10_000 });
  await inner.click({ force: true });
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

test("ページ表示: 左に回す・Ctrl+[・Ctrl+] で全ページを回す。文字は変わらないので数え直さず、ハイライトはページの上の字に付いたまま", async ({
  context,
  extensionId,
  origin,
}) => {
  const viewer = await openPageView(context, origin, "basic");
  const panel = await openPanelFor(context, extensionId, viewer);
  const before = await total(panel);
  const page = viewer.locator("main .pv-page").first();
  const size = () => page.evaluate((el) => [el.clientWidth, el.clientHeight] as [number, number]);
  await viewer.getByTestId("zoom-input").fill("100");
  await viewer.getByTestId("zoom-input").press("Enter");
  const [w, h] = await size();
  expect(h).toBeGreaterThan(w);
  // 左に回すと縦横が入れ替わる（文字の層も一緒に回す）
  await viewer.getByTestId("rotate").click();
  await expect.poll(size).toEqual([h, w]);
  await expect(page.locator("svg.pv-text > g")).toHaveAttribute("transform", /rotate\(270\)/);
  await viewer.bringToFront();
  await viewer.keyboard.press("Control+]");
  await expect.poll(size).toEqual([w, h]);
  await viewer.keyboard.press("Control+[");
  await viewer.keyboard.press("Control+[");
  await expect(page.locator("svg.pv-text > g")).toHaveAttribute("transform", /rotate\(180\)/);
  // 数え直さない。ハイライトは回したページの上の、その字の位置に付く
  await showWords(panel);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  const key = await panel.locator("#tabpanel tbody tr[data-key]").first().getAttribute("data-key");
  await panel.locator(`#tabpanel tbody tr[data-key="${key}"]`).getByTestId("word").click();
  await expect.poll(() => highlighted(viewer, "mojilytics-search-current")).toEqual([key]);
  const inside = await viewer.evaluate(() => {
    const range = [...(CSS.highlights.get("mojilytics-search-current") ?? [])][0] as Range;
    const r = range.getBoundingClientRect();
    const p = range.startContainer.parentElement!.closest(".pv-page")!.getBoundingClientRect();
    return r.width > 0 && r.left >= p.left && r.right <= p.right + 1 && r.top >= p.top && r.bottom <= p.bottom;
  });
  expect(inside).toBe(true);
  await panel.getByTestId("tab-charTypes").click();
  expect(await total(panel)).toBe(before);
});

test("ページ表示: Ctrl + ホイールでポインターの下の場所を動かさずに拡大する。Ctrl + +・-・0。テキスト表示ではブラウザーに任せる", async ({
  context,
  origin,
}) => {
  const viewer = await openPageView(context, origin, "large-3");
  const zoom = viewer.getByTestId("zoom-input");
  await viewer.getByTestId("page-input").fill("2");
  await viewer.getByTestId("page-input").press("Enter");
  await viewer.bringToFront();
  const point = { x: 300, y: 400 };
  /** 画面の点の下にある、ページの中の割合の位置 */
  const spot = () =>
    viewer.evaluate(({ x, y }) => {
      const page = [...document.querySelectorAll("main .pv-page")].find((el) => {
        const r = el.getBoundingClientRect();
        return r.top <= y && y <= r.bottom;
      })!;
      const r = page.getBoundingClientRect();
      return { page: page.getAttribute("data-page"), fx: (x - r.left) / r.width, fy: (y - r.top) / r.height };
    }, point);
  const before = await spot();
  const percent = await zoom.inputValue();
  await viewer.mouse.move(point.x, point.y);
  await viewer.keyboard.down("Control");
  await viewer.mouse.wheel(0, -100);
  await viewer.mouse.wheel(0, -100);
  await viewer.keyboard.up("Control");
  await expect(zoom).not.toHaveValue(percent);
  // 拡大しても、ポインターの下はページの同じ場所
  const after = await spot();
  expect(after.page).toBe(before.page);
  expect(Math.abs(after.fx - before.fx)).toBeLessThan(0.01);
  expect(Math.abs(after.fy - before.fy)).toBeLessThan(0.01);
  // Ctrl + 0 で幅に合わせるに戻し、Ctrl + = と Ctrl + - は「+」「−」と同じ段階
  await viewer.keyboard.press("Control+0");
  await expect(zoom).toHaveValue(percent);
  await expect(viewer.getByTestId("fit-page")).toBeVisible();
  await zoom.fill("100");
  await zoom.press("Enter");
  await viewer.locator("main").click({ position: { x: 5, y: 5 } });
  await viewer.keyboard.press("Control+=");
  await expect(zoom).toHaveValue("110%");
  await viewer.keyboard.press("Control+-");
  await viewer.keyboard.press("Control+-");
  await expect(zoom).toHaveValue("90%");
  // テキスト表示では、ページの拡大を変えない（ブラウザーの拡大になる）
  await viewer.getByTestId("pdf-view-text").click();
  const prevented = await viewer.evaluate(() => {
    const e = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(prevented).toBe(false);
});

test("サイドバー: 縮小版で移動して戻るで戻る。しおりで行き先へ移動する。テキスト表示でも使え、mojilytics は数えない", async ({
  context,
  extensionId,
  origin,
}) => {
  const viewer = await openPageView(context, origin, "links");
  const panel = await openPanelFor(context, extensionId, viewer);
  const before = await total(panel);
  await viewer.bringToFront();
  await viewer.getByTestId("sidebar-toggle").click();
  const sidebar = viewer.getByTestId("pdf-sidebar");
  await expect(sidebar).toHaveAttribute("data-mojilytics-ui", "");
  const thumbs = sidebar.getByTestId("thumb");
  await expect(thumbs).toHaveCount(await viewer.locator("main .pv-page").count());
  await expect(thumbs.first()).toHaveAttribute("aria-current", "page");
  await expect(thumbs.first().locator("canvas")).toHaveCount(1, { timeout: 10_000 });
  // 本文はサイドバーの右に寄る（ページは重ならない）
  const left = await viewer.locator("main .pv-page").first().evaluate((el) => el.getBoundingClientRect().left);
  expect(left).toBeGreaterThanOrEqual(200);
  // 縮小版で 2 ページ目へ移動し、戻るで戻る
  await thumbs.nth(1).click();
  await expect(viewer.getByTestId("page-input")).toHaveValue("2");
  await expect(thumbs.nth(1)).toHaveAttribute("aria-current", "page");
  await viewer.getByTestId("nav-back").click();
  await expect(viewer.getByTestId("page-input")).toHaveValue("1");
  // しおり（見出しから作ったもの）で「まとめ」へ移動する。行き先の見出しがツールバーのすぐ下に来る
  await sidebar.getByTestId("sidebar-outline").click();
  const items = sidebar.getByTestId("outline-item");
  await expect(items.filter({ hasText: "まとめ" })).toHaveCount(1);
  const headingTop = async () =>
    viewer.evaluate(() => {
      const t = [...document.querySelectorAll("main text, main h2, main p")].find((e) => e.textContent?.trim() === "まとめ")!;
      return t.getBoundingClientRect().top - document.querySelector(".toolbar")!.getBoundingClientRect().bottom;
    });
  await items.filter({ hasText: "まとめ" }).click();
  await expect(viewer.getByTestId("page-input")).toHaveValue("2");
  expect(Math.abs(await headingTop())).toBeLessThan(40);
  // テキスト表示でも、しおりで同じ見出しへ移動する
  await viewer.getByTestId("pdf-view-text").click();
  await expect(sidebar).toBeVisible();
  await viewer.evaluate(() => window.scrollTo(0, 0));
  await sidebar.getByTestId("sidebar-outline").click();
  await items.filter({ hasText: "まとめ" }).click();
  await expect.poll(headingTop).toBeLessThan(40);
  expect(await headingTop()).toBeGreaterThanOrEqual(0);
  // サイドバーの文字（ページ番号・しおり）は数えない
  await panel.getByTestId("analyze").click();
  await expect.poll(() => total(panel)).toBe(before);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  await viewer.getByTestId("sidebar-toggle").click();
  await expect(sidebar).toHaveCount(0);
});

test("ページ表示: 字をマウスのドラッグで選んでコピーできる。リンクの字も選べ、クリックするとリンクをたどる", async ({ context, origin }) => {
  const viewer = await openPageView(context, origin, "links");
  // 画面に描き終えてから操作する（content-visibility: auto のページは、描くまで中身がポインターを受けない）
  await expect(viewer.locator('main .pv-page[data-page="1"] .pv-image canvas')).toHaveCount(1, { timeout: 10_000 });
  /** 文字の層の字 s を画面に出し、その画面の位置（始めと終わりの字の真ん中） */
  const glyphs = (s: string) =>
    viewer.evaluate((s) => {
      const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const i = n.data.indexOf(s);
        if (i < 0) continue;
        n.parentElement!.scrollIntoView({ block: "center", behavior: "instant" });
        const at = (k: number) => {
          const r = document.createRange();
          r.setStart(n!, k);
          r.setEnd(n!, k + 1);
          const q = r.getBoundingClientRect();
          return { x: q.left + q.width / 2, y: q.top + q.height / 2 };
        };
        return { from: at(i), to: at(i + s.length - 1) };
      }
      throw new Error(`no text: ${s}`);
    }, s);
  const drag = async (s: string) => {
    const { from, to } = await glyphs(s);
    await viewer.mouse.move(from.x - 3, from.y);
    await viewer.mouse.down();
    await viewer.mouse.move(to.x + 3, to.y, { steps: 8 });
    await viewer.mouse.up();
    return viewer.evaluate(() => getSelection()!.toString());
  };
  // 普通の字
  expect(await drag("図書館の本は")).toBe("図書館の本は");
  await viewer.keyboard.press("Control+c");
  expect(await viewer.evaluate(() => navigator.clipboard.readText())).toBe("図書館の本は");
  // リンクの字（同じ PDF のページへのリンク）も選べ、選んだときはリンクをたどらない
  expect(await drag("まとめの節へ移る")).toBe("まとめの節へ移る");
  await expect(viewer.getByTestId("page-input")).toHaveValue("1");
  await expect(viewer.getByTestId("nav-back")).toBeDisabled();
  // 字を選ばずにクリックすると、下のリンクをたどる。ポインターはリンクの上で指の形
  const { from } = await glyphs("まとめの節へ移る");
  await viewer.mouse.click(5, from.y + 200);
  await viewer.mouse.move(from.x + 10, from.y);
  expect(await viewer.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, { x: from.x + 10, y: from.y })).toBe("pointer");
  await viewer.mouse.click(from.x + 10, from.y);
  await expect(viewer.getByTestId("page-input")).not.toHaveValue("1");
  await expect(viewer.getByTestId("nav-back")).toBeEnabled();
});
