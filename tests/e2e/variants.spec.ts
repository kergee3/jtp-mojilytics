import type { Page } from "@playwright/test";
import { test, expect, type Panel } from "./fixtures";

const VS17 = "\u{E0100}";
const VS18 = "\u{E0101}";

/** ページ（メインワールド）から見たハイライトの Range の文字列 */
function highlightedTexts(target: Page, name: string) {
  return target.evaluate((n) => {
    const h = CSS.highlights.get(n);
    return h ? [...h].map((r) => (r as Range).toString()) : null;
  }, name);
}

/** クリップボードの内容（読むにはそのページにフォーカスが必要） */
async function readClipboard(page: Page) {
  await page.bringToFront();
  return page.evaluate(() => navigator.clipboard.readText());
}

/** selector の要素の最初のテキストノードの index 文字目の中心（ビューポート座標）。iframe の中の要素は frame で指定する */
function charCenter(target: Page, selector: string, index: number, frame?: string) {
  return target.evaluate(
    ([sel, i, frameSel]) => {
      const f = frameSel ? (document.querySelector(frameSel) as HTMLIFrameElement) : null;
      const doc = f ? f.contentDocument! : document;
      const text = doc.querySelector(sel)!.firstChild as Text;
      const range = doc.createRange();
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect();
      const fr = f?.getBoundingClientRect();
      const dx = f && fr ? fr.left + f.clientLeft : 0;
      const dy = f && fr ? fr.top + f.clientTop : 0;
      return { x: dx + r.left + r.width / 2, y: dy + r.top + r.height / 2 };
    },
    [selector, index, frame ?? null] as const,
  );
}

async function clickChar(target: Page, selector: string, index: number, frame?: string) {
  await target.bringToFront();
  const { x, y } = await charCenter(target, selector, index, frame);
  await target.mouse.click(x, y);
}

async function openSearch(openPanel: (f: string) => Promise<{ target: Page; panel: Panel }>, fixture = "variants.html") {
  const { target, panel } = await openPanel(fixture);
  await panel.page.getByTestId("tab-search").click();
  return { target, panel, input: panel.page.getByTestId("search-input"), count: panel.page.getByTestId("search-count") };
}

test("ヒットの中の異体字グループの文字に特別ハイライトを付ける（代表字と異体字で別のスタイル）", async ({ openPanel }) => {
  const { target, input, count } = await openSearch(openPanel);
  await input.fill("葛");
  await expect(count).toHaveText("1 / 3 件");
  expect(await highlightedTexts(target, "mojilytics-search-aj1-rep")).toEqual(["葛"]);
  expect(await highlightedTexts(target, "mojilytics-search-aj1-variant")).toEqual(["葛" + VS17]);
  // 同一オリジンの iframe の文字は、その iframe の CSS.highlights に登録する
  const inner = target.frames().find((f) => f !== target.mainFrame())!;
  expect(await inner.evaluate(() => [...(CSS.highlights.get("mojilytics-search-aj1-variant") ?? [])].map((r) => (r as Range).toString()))).toEqual([
    "葛" + VS17,
  ]);

  // ヒットの中でも、異体字グループのない文字（区）には付けない
  await input.fill("飾区");
  await expect(count).toHaveText("1 / 1 件");
  await expect.poll(() => highlightedTexts(target, "mojilytics-search-aj1-rep")).toEqual(["飾"]);
  expect(await highlightedTexts(target, "mojilytics-search-aj1-variant")).toBeNull();
});

test("サイドパネル: 選んだヒットの候補を表示し、クリックでコピーする", async ({ openPanel }) => {
  const { panel, input, count } = await openSearch(openPanel);
  await input.fill("葛");
  await expect(count).toHaveText("1 / 3 件");
  await expect(panel.page.locator(".hit-list .has-variants")).toHaveCount(3);

  const cards = panel.page.getByTestId("variant-panel").getByTestId("variant-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toHaveAttribute("data-kind", "rep");
  await expect(cards.nth(0)).toHaveClass(/selected/); // 1 件目は IVS なしの 葛（代表字）
  await expect(cards.nth(0)).toContainText("ページに 1 回");
  await expect(cards.nth(1)).toContainText("ページに 2 回"); // 本文と iframe の 葛+E0100

  await cards.nth(1).click();
  await expect(panel.page.getByTestId("toast")).toContainText("U+845B U+E0100");
  expect(await readClipboard(panel.page)).toBe("葛" + VS17);

  await cards.nth(0).click();
  await expect(panel.page.getByTestId("toast")).toContainText("U+845B）");
  expect(await readClipboard(panel.page)).toBe("葛"); // 代表字は VS を付けない

  await input.press("Enter"); // 2 件目: 葛+E0100
  await expect(count).toHaveText("2 / 3 件");
  await expect(cards.nth(1)).toHaveClass(/selected/);
});

test("単独コードポイントの異体字（侮 U+FA30）は IVS シーケンスでコピーする", async ({ openPanel }) => {
  const { panel, input, count } = await openSearch(openPanel);
  await input.fill("侮");
  await expect(count).toHaveText("1 / 2 件");
  await input.press("Enter");
  await expect(count).toHaveText("2 / 2 件");
  const selected = panel.page.getByTestId("variant-panel").locator(".variant-card.selected");
  await expect(selected).toHaveAttribute("data-kind", "variant");
  await expect(selected).toContainText("単独 U+FA30");
  await selected.click();
  expect(await readClipboard(panel.page)).toBe("侮" + VS18);
});

test("ページ内ポップアップ: 特別ハイライトの文字をクリックすると候補を表示し、コピーできる", async ({ openPanel }) => {
  const { target, panel, input, count } = await openSearch(openPanel);
  await input.fill("葛");
  await expect(count).toHaveText("1 / 3 件");

  await clickChar(target, "#link", 0);
  const popup = target.locator('[data-testid="mojilytics-popup"]');
  await expect(popup).toBeVisible();
  expect(new URL(target.url()).hash).toBe(""); // リンクには移動しない
  const frame = target.frameLocator('[data-testid="mojilytics-popup"]');
  const cards = frame.getByTestId("variant-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toHaveClass(/selected/);

  // Esc で閉じる。keydown で iframe が消えるので、閉じたのを確かめてから keyup を送る
  // （press だと、消えかけの iframe に keyup が送られて応答が返らず、待ち続けることがある）
  await expect(cards.nth(0)).toBeFocused();
  await target.keyboard.down("Escape");
  await expect(popup).toHaveCount(0);
  await target.keyboard.up("Escape");

  // もう一度開いて、候補をクリックしてコピーする。
  // ポップアップ（別プロセスの iframe）は開いた直後に高さが変わり、その直後のクリックは、Chrome が当たり判定を
  // 更新する前だと iframe に届かず外側のページに届く（40〜60 回に 1 回ほど。外側では自分の UI へのクリックとして無視する）。
  // 人の操作では起きない間合いなので、トーストが出るまでクリックし直す
  await clickChar(target, "#link", 0);
  await expect(async () => {
    await cards.nth(1).click();
    await expect(frame.getByTestId("toast")).toContainText("U+845B U+E0100", { timeout: 1000 });
  }).toPass();
  expect(await readClipboard(panel.page)).toBe("葛" + VS17);

  // 外側のクリックで閉じる
  await clickChar(target, "#link", 0);
  await expect(popup).toBeVisible();
  await target.mouse.click(5, 5);
  await expect(popup).toHaveCount(0);

  // ヒットでない文字（飾）をクリックしても開かない
  await clickChar(target, "#link", 1);
  await expect(popup).toHaveCount(0);
});

test("ページ内ポップアップ: 同一オリジンの iframe の中の文字でも開く", async ({ openPanel }) => {
  const { target, input, count } = await openSearch(openPanel);
  await input.fill("葛");
  await expect(count).toHaveText("1 / 3 件");
  await clickChar(target, "#inner", 2, "#frame");
  const cards = target.frameLocator('[data-testid="mojilytics-popup"]').getByTestId("variant-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toHaveClass(/selected/); // iframe の中は 葛+E0100
});

test("ページ内ポップアップ: ページの CSP（default-src 'none'）でも表示できる", async ({ openPanel }) => {
  const { target, input, count } = await openSearch(openPanel, "csp-strict-variants.html");
  await input.fill("葛");
  await expect(count).toHaveText("1 / 1 件");
  await clickChar(target, "#link", 0);
  await expect(target.frameLocator('[data-testid="mojilytics-popup"]').getByTestId("variant-card")).toHaveCount(2);
});

test("navigator.clipboard が使えないときは Offscreen Document でコピーする", async ({ openPanel }) => {
  const { panel } = await openPanel("variants.html");
  const ok = await panel.page.evaluate((text) => chrome.runtime.sendMessage({ type: "copyText", text }), "辻" + VS17);
  expect(ok).toBe(true);
  expect(await readClipboard(panel.page)).toBe("辻" + VS17);
});
