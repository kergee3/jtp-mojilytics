// 性能の計測（spec 10 章）。通常のテストでは実行しない。
//   $env:PERF = "1"; npx playwright test tests/e2e/perf.spec.ts
// 実際のページも計測するときは PERF_URLS に URL をカンマ区切りで指定する（インターネットへの接続が必要）。

import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

test.skip(!process.env.PERF, "PERF=1 のときだけ実行する");
test.setTimeout(300_000);

/**
 * 操作してから結果が表示されるまでの時間（サイドパネルで計測。入力を待つ 300ms などを含む）と、
 * Content Script 内の処理時間（ページのメインスレッドを止める時間）を記録する
 */
async function measure(panel: Page, label: string) {
  const report: Record<string, string | number> = { page: label };
  const time = async (name: string, fn: () => Promise<void>) => {
    const t0 = Date.now();
    await fn();
    report[name] = `${Date.now() - t0} ms`;
  };

  await time("再分析", async () => {
    await panel.getByTestId("analyze").click();
    await expect(panel.getByTestId("analyze")).toHaveText("再分析", { timeout: 120_000 });
    await expect(panel.getByTestId("analyze")).toBeEnabled({ timeout: 120_000 });
    await expect(panel.getByTestId("total")).toBeVisible();
  });
  report["文字数"] = await panel.getByTestId("total").innerText();
  // テキストノードの数と処理時間は、総文字数の行のツールチップ（title）にある
  report["分析（Content Script 内）"] = (await panel.getByTestId("timing").getAttribute("title")) ?? "";

  await panel.getByTestId("tab-kanji").click();
  await time("ハイライト（常用外）", async () => {
    await panel.getByLabel("常用外", { exact: true }).check();
    await expect(panel.getByTestId("highlight-result")).toContainText("箇所", { timeout: 120_000 });
  });
  report["ハイライトの結果"] = await panel.getByTestId("highlight-result").innerText();
  report["ハイライト（Content Script 内）"] = `${await panel.getByTestId("highlight-result").getAttribute("data-elapsed-ms")} ms`;
  await panel.getByLabel("常用外", { exact: true }).uncheck();

  await panel.getByTestId("tab-search").click();
  for (const q of ["葛", "の"]) {
    await time(`検索「${q}」`, async () => {
      await panel.getByTestId("search-input").fill(q);
      await expect(panel.getByTestId("search-count")).toContainText("件", { timeout: 120_000 });
    });
    report[`検索「${q}」の件数`] = await panel.getByTestId("search-count").innerText();
    report[`検索「${q}」（Content Script 内）`] = `${await panel.getByTestId("search-count").getAttribute("data-elapsed-ms")} ms`;
  }
  console.log(JSON.stringify(report, null, 2));
}

for (const chars of [100_000, 1_000_000, 3_000_000]) {
  test(`生成したページ（${chars.toLocaleString()} 文字）`, async ({ openPanel }) => {
    const { panel } = await openPanel(`large.html?chars=${chars}`);
    await measure(panel.page, `large.html?chars=${chars}`);
  });
}

for (const url of (process.env.PERF_URLS ?? "").split(",").filter(Boolean)) {
  test(`実際のページ ${url}`, async ({ context, extensionId }) => {
    const target = await context.newPage();
    await target.goto(url, { waitUntil: "load", timeout: 120_000 });
    const [sw] = context.serviceWorkers();
    const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, target.url());
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
    await expect(panel.getByTestId("total")).toBeVisible({ timeout: 120_000 });
    await measure(panel, url);
  });
}
