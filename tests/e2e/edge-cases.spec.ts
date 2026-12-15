// 境界ケース（Phase 7）: 分析できないページ、SPA の画面の切り替え、編集できる領域、単語の辞書の読み込みの失敗。
// file:// のページは、テストの Chromium（--load-extension で読み込む）ではファイルへのアクセスが許可されているため確かめられない。
// エラーの文言の判定は単体テスト（tests/unit/inject-error.test.ts）で確かめる

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, countOf, waitUntilSettled } from "./fixtures";

/** url を開いたタブを対象にしたサイドパネルを開く（分析できるとは限らないので、結果の表示は待たない） */
async function openPanelFor(context: BrowserContext, extensionId: string, url: string): Promise<{ target: Page; panel: Page }> {
  const target = await context.newPage();
  await target.goto(url).catch(() => {}); // エラーページになる URL では goto が失敗する
  // chrome:// などの URL は tabs 権限がないと見えないので、開いたばかりのアクティブなタブを対象にする
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id);
  expect(tabId, `タブ ${url}`).toBeDefined();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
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

test("SPA の画面の切り替え（pushState）を知らせる。ページ内リンク（# だけの変化）では知らせない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("spa.html");
  await target.click("#anchor");
  await expect.poll(() => target.evaluate(() => location.hash)).toBe("#section");
  await panel.page.waitForTimeout(1500); // 本文の変更の通知（1 秒待ってから送る）が来ないことも確かめる
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);

  await target.click("#go");
  await expect(panel.page.getByTestId("changed")).toContainText("別の画面に移りました");

  // 「分析」を押すと知らせを消し、新しい画面を数える
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);
  await expect(panel.page.getByTestId("page-title")).toHaveAttribute("data-url", /spa\.html\?page=2$/);
});

test("編集できる領域の文字は、ポップアップを開いてもカーソルを奪わない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("editable.html");
  await panel.page.getByTestId("tab-search").click();
  await panel.page.getByTestId("search-input").fill("葛");
  await expect(panel.page.getByTestId("search-count")).toHaveText("1 / 1 件");

  await target.bringToFront();
  const { x, y } = await target.evaluate(() => {
    const text = document.getElementById("editor")!.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 3);
    range.setEnd(text, 4);
    const r = range.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await target.mouse.click(x, y);
  await expect(target.frameLocator('[data-testid="mojilytics-popup"]').getByTestId("variant-card")).toHaveCount(2);
  await target.waitForTimeout(500); // ポップアップの読み込みの後でフォーカスが移らないことも確かめる
  // カーソルは編集できる領域に残っている（クリックをページに渡し、ポップアップにフォーカスを移さない）
  expect(await target.evaluate(() => document.activeElement?.id)).toBe("editor");
  expect(await target.evaluate(() => getSelection()?.anchorNode?.parentElement?.id)).toBe("editor");
});

test("編集できる領域の単語も数えてハイライトする。書き換えると知らせる", async ({ openWords }) => {
  const { target, panel } = await openWords("word/editable.html");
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
  await target.goto(`${origin}/word/basic.html`);
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, `${origin}/word/basic.html`);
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
  await panel.getByTestId("view-list").check();
  expect(await countOf(panel, "教育")).toBe(2);
});
