// キーボード操作とスクリーンリーダー向けの情報（Phase 7）、「このデータについて」。

import { test, expect } from "./fixtures";

test("タブを ← → で切り替えられる", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  const page = panel.page;
  await page.getByRole("tab", { name: "文字種" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "漢字分類" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "漢字分類" })).toBeFocused();
  await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "tab-kanji");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft"); // 先頭から ← で最後のタブ
  await expect(page.getByRole("tab", { name: "検索" })).toHaveAttribute("aria-selected", "true");
});

test("表の行をキーボードで開閉できる", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  const toggle = panel.page.locator('tr[data-char-type="kanji"] .row-toggle');
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await panel.page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel.page.getByTestId("char-list")).toBeVisible();
  await panel.page.keyboard.press("Space");
  await expect(panel.page.getByTestId("char-list")).toHaveCount(0);
});

test("ヒット一覧はリストボックスとして ↑ ↓ で選べる", async ({ openPanel }) => {
  const { panel } = await openPanel("search.html");
  const page = panel.page;
  await page.getByTestId("tab-search").click();
  await page.getByRole("searchbox", { name: "ページ内を検索" }).fill("長崎");
  const count = page.getByTestId("search-count");
  await expect(count).toHaveText("1 / 3 件");
  await expect(count).toHaveAttribute("role", "status");

  const list = page.getByRole("listbox", { name: "ヒット一覧" });
  await list.focus();
  await page.keyboard.press("ArrowDown");
  await expect(count).toHaveText("2 / 3 件");
  await expect(list).toHaveAttribute("aria-activedescendant", "hit-1");
  await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(count).toHaveText("3 / 3 件");
  await page.keyboard.press("Home");
  await expect(count).toHaveText("1 / 3 件");
});

test("候補カードは、コピーされる内容を読み上げ用の名前に持つ", async ({ openPanel }) => {
  const { panel } = await openPanel("variants.html");
  await panel.page.getByTestId("tab-search").click();
  await panel.page.getByTestId("search-input").fill("葛");
  await expect(panel.page.getByRole("button", { name: /^異体字 U\+845B U\+E0100、CID 1481/ })).toBeVisible();
  await expect(panel.page.getByRole("group", { name: "「葛」の字形の候補" })).toBeVisible();
});

test("設定の「このデータについて」に版を表示し、ライセンス表記を開ける", async ({ openPanel, extensionId }) => {
  const { panel } = await openPanel("basic.html");
  await panel.page.getByTestId("open-settings").click();
  const about = panel.page.getByTestId("about");
  await expect(about).toContainText("IVD 2026-08-03");
  await expect(about).toContainText("Unicode 18.0.0");
  await expect(about).toContainText("教育漢字 1,026");
  // ライセンス表記のページを開ける（日本語が化けずに表示される）
  const [notices] = await Promise.all([panel.page.context().waitForEvent("page"), about.getByRole("button", { name: "データ・ソフトウェア・辞書のライセンス表記" }).click()]);
  await expect(notices).toHaveURL(new RegExp(`chrome-extension://${extensionId}/licenses.html#notices$`));
  await expect(notices.getByRole("heading", { name: "mojilytics のライセンス表記" })).toBeVisible();
  await expect(notices.locator("#notices")).toContainText("文字データは、次の資料から");
  await expect(notices.locator("#notices table").first()).toContainText("Ideographic Variation Database");
  await expect(notices.locator("#license p").nth(1)).toHaveText("Copyright (c) 2026 kergee");
});

test("設定でサイドパネルの文字の大きさを変えられる（標準・大・特大）", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  const page = panel.page;
  const zoom = () => page.evaluate(() => document.documentElement.style.zoom);
  const totalHeight = async () => (await page.getByTestId("total").boundingBox())!.height;
  await expect.poll(zoom).toBe("1.15");
  const normal = await totalHeight();

  await page.getByTestId("open-settings").click();
  await page.getByLabel("特大（二回り大きい）").check();
  await expect.poll(zoom).toBe("1.495"); // 標準（115%）の 130%
  await page.getByLabel("大（一回り大きい）").check();
  await expect.poll(zoom).toBe("1.3225"); // 標準の 115%
  await page.getByRole("button", { name: "閉じる" }).click();
  expect(await totalHeight()).toBeGreaterThan(normal * 1.1);

  // 開き直しても保たれる
  await page.reload();
  await expect.poll(zoom).toBe("1.3225");
  await page.getByTestId("open-settings").click();
  await page.getByLabel("標準").check();
  await expect.poll(zoom).toBe("1.15");
});
