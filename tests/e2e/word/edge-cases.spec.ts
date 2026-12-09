// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// 境界ケース（Phase 7）: 分析できないページ、編集できる領域、辞書の読み込みの失敗。
// mojilytics の tests/e2e/edge-cases.spec.ts から流用した。file:// のページは、テストの Chromium ではファイルへのアクセスが
// 許可されているため確かめられない。エラーの文言の判定は単体テスト（tests/unit/inject-error.test.ts）で確かめる

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, countOf, waitUntilSettled } from "./fixtures";

/** url を開いたタブを対象にしたサイドパネルを開く（分析できるとは限らないので、結果の表示は待たない） */
async function openPanelFor(context: BrowserContext, extensionId: string, url: string, query = ""): Promise<{ target: Page; panel: Page }> {
  const target = await context.newPage();
  await target.goto(url).catch(() => {}); // エラーページになる URL では goto が失敗する
  // chrome:// などの URL は tabs 権限がないと見えないので、開いたばかりのアクティブなタブを対象にする
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id);
  expect(tabId, `タブ ${url}`).toBeDefined();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}${query}`);
  return { target, panel };
}

test.describe("分析できないページでは、理由を表示する", () => {
  test("ブラウザーの内部のページ（chrome://）", async ({ context, extensionId }) => {
    const { panel } = await openPanelFor(context, extensionId, "chrome://version/");
    await expect(panel.getByTestId("error")).toContainText("ブラウザーの内部のページは分析できません");
    await expect(panel.getByTestId("error").locator("summary")).toHaveText("詳細");
  });

  test("読み込みに失敗したときのエラー画面", async ({ context, extensionId }) => {
    const { panel } = await openPanelFor(context, extensionId, "http://127.0.0.1:1/");
    await expect(panel.getByTestId("error")).toContainText("エラー画面は分析できません");
  });
});

test("編集できる領域の文字も数えてハイライトする。書き換えると知らせる", async ({ openPanel }) => {
  const { target, panel } = await openPanel("editable.html");
  expect(await countOf(panel, "政策")).toBe(2);
  await panel.locator('#tabpanel tr[data-key="政策"]').getByTestId("word").click();
  await expect.poll(() => target.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].length)).toBe(2);

  await waitUntilSettled(target);
  await target.bringToFront();
  await target.locator("#editor").click();
  await target.keyboard.press("End");
  await target.keyboard.type("京都の政策。");
  await expect(panel.getByTestId("changed")).toContainText("ページが変更されました");
  // ハイライトしても、編集中の文字は変わらない（DOM を書き換えない）
  expect(await target.locator("#editor").textContent()).toBe("東京都の政策と大阪の政策。京都の政策。");
});

test("辞書を読み込めなかったときは知らせ、「再読み込み」で読み込み直して分析する", async ({ context, extensionId, origin }) => {
  const target = await context.newPage();
  await target.goto(`${origin}/basic.html`);
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, `${origin}/basic.html`);
  const panel = await context.newPage();
  // E2E テスト用のビルドだけ、最初に読み込む辞書の場所を変えられる（ない場所を指定して失敗させる）
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}&dictUrl=${encodeURIComponent(`chrome-extension://${extensionId}/no-dict/`)}`);
  await panel.getByTestId("tab-words").click(); // 解析 Worker は単語のタブを開いたときに起動する
  await expect(panel.getByTestId("analyzer-status")).toContainText("辞書を読み込めませんでした");
  // 知らせは 1 つだけ（解析の失敗を重ねて表示しない）
  await expect(panel.getByTestId("error")).toHaveCount(0);
  await expect(panel.getByTestId("tokenizing")).toHaveCount(0);
  await panel.getByTestId("analyzer-restart").click();
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId("analyzer-status")).toHaveCount(0);
  await expect(panel.getByTestId("error")).toHaveCount(0);
  expect(await countOf(panel, "教育")).toBe(2);
});
