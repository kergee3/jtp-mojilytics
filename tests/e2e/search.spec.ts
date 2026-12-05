import type { Page } from "@playwright/test";
import { test, expect, type Panel } from "./fixtures";

const VS17 = "\u{E0100}";

/** ページ（メインワールド）から見たハイライトの Range の文字列 */
function highlightedTexts(target: Page, name: string) {
  return target.evaluate((n) => {
    const h = CSS.highlights.get(n);
    return h ? [...h].map((r) => (r as Range).toString()) : null;
  }, name);
}

async function openSearch(openPanel: (f: string) => Promise<{ target: Page; panel: Panel }>) {
  const { target, panel } = await openPanel("search.html");
  await panel.page.getByTestId("tab-search").click();
  return { target, panel, input: panel.page.getByTestId("search-input"), count: panel.page.getByTestId("search-count") };
}

test("タグをまたぐ文字列も見つけ、すべてのヒットをハイライトする", async ({ openPanel }) => {
  const { target, panel, input, count } = await openSearch(openPanel);
  await input.fill("長崎");
  await expect(count).toHaveText("1 / 3 件");
  expect(await highlightedTexts(target, "mojilytics-search")).toEqual(["長崎", "長崎", "長崎"]);
  expect(await highlightedTexts(target, "mojilytics-search-current")).toEqual(["長崎"]);
  await expect(panel.page.getByTestId("hit-list").locator("li")).toHaveCount(3);
});

test("異体字を同一視する（葛+IVS、侮 U+FA30）。オフにすると区別する", async ({ openPanel }) => {
  const { target, panel, input, count } = await openSearch(openPanel);
  await input.fill("葛");
  await expect(count).toHaveText("1 / 2 件");
  expect(await highlightedTexts(target, "mojilytics-search")).toEqual(["葛", "葛" + VS17]);

  await input.fill("侮");
  await expect(count).toHaveText("1 / 2 件");

  await panel.page.getByLabel("異体字を同一視").uncheck();
  await expect(count).toHaveText("1 / 1 件");
  await input.fill("葛");
  await expect(count).toHaveText("1 / 1 件");
});

test("ひらがな/カタカナ・全角/半角・大文字/小文字のオプション", async ({ openPanel }) => {
  const { panel, input, count } = await openSearch(openPanel);
  await input.fill("かたかな");
  await expect(count).toHaveText("1 / 1 件");
  await panel.page.getByLabel("ひらがな/カタカナ同一視").check();
  await expect(count).toHaveText("1 / 2 件");

  await input.fill("abc");
  await expect(count).toHaveText("1 / 1 件");
  await panel.page.getByLabel("全角/半角同一視").check();
  await expect(count).toHaveText("1 / 2 件");
  await input.fill("ABC");
  await expect(count).toHaveText("1 / 2 件");
  await panel.page.getByLabel("大文字/小文字を区別").check();
  await expect(count).toHaveText("1 / 1 件"); // ＡＢＣ（全角を半角にすると ABC）だけ
});

test("正規表現と、不正な正規表現のエラー表示", async ({ openPanel }) => {
  const { panel, input, count } = await openSearch(openPanel);
  await panel.page.getByLabel("正規表現").check();
  await input.fill("長.?崎");
  await expect(count).toHaveText("1 / 3 件");
  await input.fill("(");
  await expect(panel.page.getByText("正規表現が正しくありません")).toBeVisible();
});

test("ヒットの移動（Enter・↑・一覧のクリック）と、選んだヒットへのスクロール", async ({ openPanel }) => {
  const { target, panel, input, count } = await openSearch(openPanel);
  await input.fill("長崎");
  await expect(count).toHaveText("1 / 3 件");
  expect(await target.evaluate(() => window.scrollY)).toBe(0);

  await input.press("Enter");
  await expect(count).toHaveText("2 / 3 件");
  await input.press("ArrowUp");
  await expect(count).toHaveText("1 / 3 件");
  await input.press("ArrowUp"); // 先頭から前へ戻ると最後のヒット
  await expect(count).toHaveText("3 / 3 件");
  // 最後のヒット（3000px 下の #far）が画面に入るようにスクロールしている
  await expect.poll(() => target.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await expect(target.locator("#far")).toBeInViewport();

  await panel.page.getByTestId("hit-list").locator("li").first().click();
  await expect(count).toHaveText("1 / 3 件");
  await expect.poll(() => target.evaluate(() => window.scrollY)).toBeLessThan(1000);
});

test("「再分析」ボタンで検索語とオプションを初めに戻し、検索のハイライトを消す。タブはそのまま", async ({ openPanel }) => {
  const { target, panel, input, count } = await openSearch(openPanel);
  await panel.page.getByLabel("ひらがな/カタカナ同一視").check();
  await input.fill("かたかな");
  await expect(count).toHaveText("1 / 2 件");

  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("tab-search")).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveValue("");
  await expect(panel.page.getByLabel("ひらがな/カタカナ同一視")).not.toBeChecked();
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toBeNull();
});

test("検索語を消すと検索のハイライトも消える", async ({ openPanel }) => {
  const { target, input, count } = await openSearch(openPanel);
  await input.fill("長崎");
  await expect(count).toHaveText("1 / 3 件");
  await input.fill("");
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toBeNull();
  expect(await highlightedTexts(target, "mojilytics-search-current")).toBeNull();
});

test("設定でオンにしたときだけ、日本の異体字（髙/高 など）も同一視し、「異体字で一致」と示す", async ({ openPanel }) => {
  const { panel } = await openPanel("jp-variants.html");
  const page = panel.page;
  await page.getByTestId("tab-search").click();
  const input = page.getByTestId("search-input");
  const count = page.getByTestId("search-count");
  await input.fill("高橋");
  await expect(count).toHaveText("1 / 1 件"); // 既定では 髙橋 は一致しない
  await expect(page.getByText("異体字を同一視", { exact: true })).toBeVisible();

  await page.getByTestId("open-settings").click();
  await page.getByLabel("「異体字を同一視」で、日本の異体字も同じ字とみなす", { exact: false }).check();
  await page.getByRole("button", { name: "閉じる" }).click();
  await page.getByTestId("tab-search").click();
  await expect(page.getByText("異体字を同一視（日本の異体字も）")).toBeVisible();
  await expect(count).toHaveText("1 / 2 件");
  const items = page.getByTestId("hit-list").locator("li");
  await expect(items.nth(0)).toContainText("異体字で一致"); // 髙橋
  await expect(items.nth(1)).not.toContainText("異体字で一致"); // 高橋

  await input.fill("渡辺");
  await expect(count).toHaveText("1 / 2 件");
});
