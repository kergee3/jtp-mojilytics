// 性能の計測（spec 20 章）。通常のテストでは実行しない。
//   $env:PERF = "1"; npx playwright test tests/e2e/perf.spec.ts --reporter=line
// 実際のページも計測するときは PERF_URLS に URL をカンマ区切りで指定する（インターネットへの接続が必要）。
// PDF（2.1.0 から）は、生成した PDF と、PERF_PDF_URLS に指定した実際の PDF を測る。
// 2.0.0 で wordlytics の perf.spec.ts（単語の解析の計測）と 1 つにした。生成したページは、文字は large.html（異体字を含む）、
// 単語は word/large.html（日英混在）で測る。実際のページは、同じパネルで文字・単語の順に測る。

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { measureChars, measureWords, open, time, type Report } from "./perf-helpers";

test.skip(!process.env.PERF, "PERF=1 のときだけ実行する");
test.setTimeout(300_000);

for (const chars of [100_000, 1_000_000, 3_000_000]) {
  test(`文字: 生成したページ（${chars.toLocaleString()} 文字）`, async ({ context, extensionId, origin }) => {
    const label = `large.html?chars=${chars}`;
    const panel = await open(context, extensionId, `${origin}/${label}`);
    const report: Report = { page: label };
    await measureChars(panel, report);
    console.log(JSON.stringify(report, null, 2));
  });
}

for (const chars of [100_000, 1_000_000]) {
  test(`単語: 生成したページ（${chars.toLocaleString()} 文字）`, async ({ context, extensionId, origin }) => {
    const label = `word/large.html?chars=${chars}`;
    const panel = await open(context, extensionId, `${origin}/${label}`);
    const report: Report = { page: label };
    await measureWords(panel, report);
    console.log(JSON.stringify(report, null, 2));
  });
}

/**
 * PDF の分析（spec 3.6）: 開いてから結果が出るまで、読み込み（Content Script の fetch）・受け渡し（base64 にしてポートで送る）・
 * 取り出し（パネルの pdf.js）・集計の時間、パネルの JavaScript のメモリー、設定の切り替え（読み直さない）、再分析（読み直す）、検索
 */
async function measurePdf(context: BrowserContext, extensionId: string, url: string, report: Report): Promise<Page> {
  const target = await context.newPage();
  await target.goto(url, { waitUntil: "load", timeout: 300_000 });
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, target.url());
  const panel = await context.newPage();
  const t0 = Date.now();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await expect(panel.getByTestId("pdf-label")).toBeVisible({ timeout: 300_000 });
  report["パネルを開いてから結果が出るまで"] = `${Date.now() - t0} ms`;
  const timing = panel.getByTestId("timing");
  report["ページ数"] = await panel.getByTestId("pdf-label").innerText();
  report["文字数"] = await panel.getByTestId("total").innerText();
  report["内訳"] = (await timing.getAttribute("title")) ?? "";
  report["頼んでから PDF が届くまで"] = `${await timing.getAttribute("data-roundtrip-ms")} ms`;
  const heap = () => panel.evaluate(() => Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1024 / 1024));
  report["パネルの JS ヒープ（分析後）"] = `${await heap()} MB`;

  await time(report, "ヘッダー・フッターを含める設定の切り替え（読み直さない）", async () => {
    const before = await panel.getByTestId("total").innerText();
    await panel.getByTestId("open-settings").click();
    await panel.getByTestId("setting-pdfHeaderFooter").click();
    await panel.getByRole("button", { name: "閉じる" }).click();
    await expect(panel.getByTestId("pdf-label")).toBeVisible();
    report["切り替え前後の文字数"] = `${before} → ${await panel.getByTestId("total").innerText()}`;
  });
  await time(report, "再分析（PDF を読み直す）", async () => {
    await panel.getByTestId("analyze").click();
    await expect(panel.getByTestId("analyze")).toBeEnabled({ timeout: 300_000 });
    await expect(panel.getByTestId("pdf-label")).toBeVisible({ timeout: 300_000 });
  });
  report["再分析の内訳"] = (await timing.getAttribute("title")) ?? "";

  await panel.getByTestId("tab-search").click();
  for (const q of ["教育データ", "の"]) {
    await time(report, `検索「${q}」`, async () => {
      await panel.getByTestId("search-input").fill(q);
      await expect(panel.getByTestId("search-count")).toHaveAttribute("data-query", q, { timeout: 120_000 });
      await expect(panel.getByTestId("search-count")).toContainText(/件|見つかりません/);
    });
    report[`検索「${q}」の件数`] = `${await panel.getByTestId("search-count").innerText()}（${await panel.getByTestId("search-count").getAttribute("data-elapsed-ms")} ms）`;
  }
  await panel.getByTestId("search-input").fill("");
  await panel.getByTestId("tab-charTypes").click();
  report["パネルの JS ヒープ（最後）"] = `${await heap()} MB`;
  return panel;
}

// 生成した PDF（1 ページに約 1,500 字）。初回は PDF を印刷して作るので、開くまでに時間がかかる
for (const pages of [14, 100, 500]) {
  test(`PDF: 生成した PDF（${pages} ページ）`, async ({ context, extensionId, origin }) => {
    const report: Report = { page: `pdf/large-${pages}.pdf` };
    const panel = await measurePdf(context, extensionId, `${origin}/pdf/large-${pages}.pdf`, report);
    console.log(JSON.stringify(report, null, 2));
    if (pages === 100) {
      const words: Report = { page: `pdf/large-${pages}.pdf` };
      await measureWords(panel, words);
      console.log(JSON.stringify(words, null, 2));
    }
  });
}

// 大きさの上限（30 MB）に近い PDF。base64 にすると約 39 MB のメッセージになる
test("PDF: 大きさの上限に近い PDF（29 MB）", async ({ context, extensionId, origin }) => {
  const report: Report = { page: "pdf/padded-29.pdf" };
  await measurePdf(context, extensionId, `${origin}/pdf/padded-29.pdf`, report);
  console.log(JSON.stringify(report, null, 2));
});

// 実際の PDF（PERF_PDF_URLS に URL をカンマ区切りで指定する）
for (const url of (process.env.PERF_PDF_URLS ?? "").split(",").filter(Boolean)) {
  test(`PDF: 実際の PDF ${url}`, async ({ context, extensionId }) => {
    const report: Report = { page: url };
    await measurePdf(context, extensionId, url, report);
    console.log(JSON.stringify(report, null, 2));
  });
}

for (const url of (process.env.PERF_URLS ?? "").split(",").filter(Boolean)) {
  test(`実際のページ ${url}`, async ({ context, extensionId }) => {
    const panel = await open(context, extensionId, url);
    const chars: Report = { page: url };
    await measureChars(panel, chars);
    console.log(JSON.stringify(chars, null, 2));
    const words: Report = { page: url };
    await measureWords(panel, words);
    console.log(JSON.stringify(words, null, 2));
  });
}
