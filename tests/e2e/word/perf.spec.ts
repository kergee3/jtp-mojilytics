// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// 単語の解析の性能の計測（wordlytics の spec 15 章）。通常のテストでは実行しない。wordlytics の tests/e2e/perf.spec.ts から流用した。
//   $env:PERF = "1"; npx playwright test tests/e2e/word/perf.spec.ts --reporter=line
// 実際のページも計測するときは PERF_URLS に URL をカンマ区切りで指定する（インターネットへの接続が必要）。

import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

test.skip(!process.env.PERF, "PERF=1 のときだけ実行する");
test.setTimeout(300_000);

/**
 * サイドパネルで計測する: 抽出（Content Script 内、ページを止める時間）・解析（Worker 内）、
 * パネルを開いてから一覧が出るまで（辞書の読み込みを含む初回）と、再分析で一覧が出るまで（読み込み済み）、
 * 最も多い単語のハイライト（クリックから件数の表示まで）
 */
async function measure(panel: Page, label: string, openedAt: number) {
  const report: Record<string, string | number> = { page: label };
  // 解析 Worker は単語のタブを開いたときに起動する（spec 12.5）
  await panel.getByTestId("tab-words").click({ timeout: 120_000 });
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 120_000 });
  report["初回（辞書の読み込みを含む）"] = `${Date.now() - openedAt} ms`;
  const timing = panel.getByTestId("word-timing");
  report["文字数"] = Number(await timing.getAttribute("data-chars"));
  report["抽出（Content Script 内）"] = `${await panel.getByTestId("timing").getAttribute("data-elapsed-ms")} ms`;
  report["解析（Worker 内）"] = `${await timing.getAttribute("data-tokenize-ms")} ms`;
  report["延べ語数"] = (await panel.getByTestId("total-words").textContent())!;

  const t0 = Date.now();
  await panel.getByTestId("analyze").click();
  await expect(panel.getByTestId("tokenizing")).toBeVisible({ timeout: 120_000 });
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 120_000 });
  report["再分析（読み込み済み）"] = `${Date.now() - t0} ms`;
  report["再分析の解析（Worker 内）"] = `${await timing.getAttribute("data-tokenize-ms")} ms`;

  // 単語のタブ（既定。spec 8.1）の「複合語を 1 語にする」の切り替え。目標は 200 ms 以内（spec 15 章）
  for (const on of [false, true]) {
    const t1 = Date.now();
    await panel.getByTestId("auto-compounds").setChecked(on);
    await expect(panel.getByTestId("auto-compounds")).toBeChecked({ checked: on });
    await expect(panel.locator("#tabpanel tbody tr[data-key]").first()).toBeVisible();
    report[`複合語を 1 語にする: ${on ? "オン" : "オフ"}`] = `${Date.now() - t1} ms（${await panel.getByTestId("distinct-words").textContent()} 行）`;
  }

  const top = panel.locator("#tabpanel tbody tr[data-key]").first();
  const key = await top.getAttribute("data-key");
  const t2 = Date.now();
  await top.getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toContainText("件");
  report[`ハイライト「${key}」`] = `${Date.now() - t2} ms（${await panel.getByTestId("pick-status").textContent()}）`;

  // 共起語（spec 11 章。Phase 12 の完了条件: 10 万文字で 50 ms 以内）。ハイライトしている最も多い単語の共起語
  // Playwright の expect は、最初の確認で見つからないと 100 ms 待ってから確かめ直すので、パネルの中で、
  // ボタンのクリックから行が DOM に入って次の描画のフレームが来るまでを測る
  const cooccurMs = await panel.evaluate(async () => {
    const t = performance.now();
    document.querySelector<HTMLElement>('[data-testid="open-cooccur"]')!.click();
    while (!document.querySelector('[data-testid="cooccur"] tbody tr')) await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => requestAnimationFrame(r));
    return Math.round(performance.now() - t);
  });
  report[`共起語の一覧「${key}」`] = `${cooccurMs} ms（${await panel.locator("#tabpanel tbody tr[data-key]").count()} 行を表示）`;
  await panel.getByTestId("cooccur-back").click();

  // フレーズのタブ（spec 10 章。目標は 10 万文字で 200 ms 以内）
  await panel.getByTestId("pick-clear").click();
  const t3 = Date.now();
  await panel.getByTestId("tab-phrases").click();
  await expect(panel.locator(".sub-summary")).toContainText("異なりフレーズ数");
  await expect(panel.locator("#tabpanel tbody tr[data-key]").first()).toBeVisible();
  report["フレーズへの切り替え（3 語）"] = `${Date.now() - t3} ms（${await panel.getByTestId("distinct-words").textContent()} 行）`;
  const t4 = Date.now();
  await panel.getByTestId("phrase-2").check();
  await expect(panel.getByTestId("phrase-2")).toBeChecked();
  await expect(panel.locator("#tabpanel tbody tr[data-key]").first()).toBeVisible();
  report["2 語への切り替え"] = `${Date.now() - t4} ms（${await panel.getByTestId("distinct-words").textContent()} 行）`;
  await panel.getByTestId("phrase-3").check();
  const topPhrases = await panel.locator("#tabpanel tbody tr[data-key]").evaluateAll((rows) =>
    rows.slice(0, 40).map((r) => `${(r as HTMLElement).dataset.key}(${(r as HTMLElement).dataset.count})`),
  );
  report["フレーズの上位"] = topPhrases.join(" ");

  // 単語のタブに戻す
  const t6 = Date.now();
  await panel.getByTestId("tab-words").click();
  await expect(panel.locator(".sub-summary")).toContainText("異なり語数");
  await expect(panel.locator("#tabpanel tbody tr[data-key]").first()).toBeVisible();
  report["単語への切り替え"] = `${Date.now() - t6} ms（${await panel.getByTestId("distinct-words").textContent()} 行）`;
  report["単語の上位"] = (
    await panel.locator("#tabpanel tbody tr[data-key]").evaluateAll((rows) =>
      rows.slice(0, 40).map((r) => `${(r as HTMLElement).dataset.key}(${(r as HTMLElement).dataset.count})`),
    )
  ).join(" ");
  // 自動の複合語の上位（規則の確認用。spec 8.2）
  await panel.getByTestId("terms-only").check();
  const topCompounds = await panel.locator("#tabpanel tbody tr[data-key]").evaluateAll((rows) =>
    rows.slice(0, 40).map((r) => `${(r as HTMLElement).dataset.key}(${(r as HTMLElement).dataset.count})`),
  );
  report["複合語の上位"] = topCompounds.join(" ");

  // ワードクラウド（spec 12 章。Phase 14 の完了条件: 100 語の配置と描画が 100 ms 以内）。単語のタブの上位 100 行。
  // パネルの中で、「クラウド」の選択から語が DOM に入り、それを描いたフレームが終わるまで（requestAnimationFrame を 2 回）を測る。
  // パネルの幅を変えた直後のフレームは一覧の描き直しを含むので、そのフレームが終わってから測る。
  // 100 万文字のページでは、直前の操作の後始末が続いていて、すぐに測ると 80 ms ほど長くなるので、1 秒待ってから測る
  await panel.getByTestId("terms-only").uncheck();
  await panel.waitForTimeout(1000);
  for (const width of [360, 600]) {
    await panel.setViewportSize({ width, height: 900 });
    const cloudMs = await panel.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await frame();
      const t = performance.now();
      document.querySelector<HTMLElement>('[data-testid="view-cloud"]')!.click();
      while (!document.querySelector('[data-testid="cloud-word"]')) await new Promise((r) => setTimeout(r, 0));
      await frame();
      return Math.round(performance.now() - t);
    });
    const cloud = panel.getByTestId("cloud");
    report[`ワードクラウド（パネルの幅 ${width}px）`] =
      `${cloudMs} ms（配置 ${await cloud.getAttribute("data-layout-ms")} ms。${await panel.getByTestId("cloud-note").textContent()}）`;
    await panel.getByTestId("view-list").check();
  }
  console.log(JSON.stringify(report, null, 2));
}

for (const chars of [100_000, 1_000_000]) {
  test(`生成したページ（${chars.toLocaleString()} 文字）`, async ({ context, extensionId, origin }) => {
    const url = `${origin}/large.html?chars=${chars}`;
    const target = await context.newPage();
    await target.goto(url);
    const [sw] = context.serviceWorkers();
    const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, url);
    const panel = await context.newPage();
    const openedAt = Date.now();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
    await measure(panel, `large.html?chars=${chars}`, openedAt);
  });
}

for (const url of (process.env.PERF_URLS ?? "").split(",").filter(Boolean)) {
  test(`実際のページ ${url}`, async ({ context, extensionId }) => {
    const target = await context.newPage();
    await target.goto(url, { waitUntil: "load", timeout: 120_000 });
    const [sw] = context.serviceWorkers();
    const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, target.url());
    const panel = await context.newPage();
    const openedAt = Date.now();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
    await measure(panel, url, openedAt);
  });
}
