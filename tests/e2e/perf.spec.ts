// 性能の計測（spec 20 章）。通常のテストでは実行しない。
//   $env:PERF = "1"; npx playwright test tests/e2e/perf.spec.ts --reporter=line
// 実際のページも計測するときは PERF_URLS に URL をカンマ区切りで指定する（インターネットへの接続が必要）。
// PDF（2.1.0 から）は、生成した PDF と、PERF_PDF_URLS に指定した実際の PDF を測る。
// 2.0.0 で wordlytics の perf.spec.ts（単語の解析の計測）と 1 つにした。生成したページは、文字は large.html（異体字を含む）、
// 単語は word/large.html（日英混在）で測る。実際のページは、同じパネルで文字・単語の順に測る。

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, waitUntilSettled } from "./fixtures";

test.skip(!process.env.PERF, "PERF=1 のときだけ実行する");
test.setTimeout(300_000);

type Report = Record<string, string | number>;

/** 操作してから結果が表示されるまでの時間（ms） */
async function time(report: Report, name: string, fn: () => Promise<void>) {
  const t0 = Date.now();
  await fn();
  report[name] = `${Date.now() - t0} ms`;
}

/**
 * url を開き、そのタブを対象にしたサイドパネルを開く（文字種のタブの結果が出るまで待つ）。読み込み完了（load）の後で
 * 本文を入れるページ（国会会議録の会議録全体の表示など）があるので、その後の変化を自動で数え直す時間が過ぎてから開く
 */
async function open(context: BrowserContext, extensionId: string, url: string): Promise<Page> {
  const target = await context.newPage();
  await target.goto(url, { waitUntil: "load", timeout: 120_000 });
  await waitUntilSettled(target);
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, target.url());
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await expect(panel.getByTestId("total")).toBeVisible({ timeout: 120_000 });
  return panel;
}

/**
 * 文字の分析: 再分析・ハイライト・検索の、操作してから結果が表示されるまでの時間（サイドパネルで計測。入力を待つ 300ms などを含む）と、
 * Content Script 内の処理時間（ページのメインスレッドを止める時間）、抽出したテキストと集計をパネルに送る時間
 */
async function measureChars(panel: Page, report: Report) {
  await time(report, "再分析", async () => {
    await panel.getByTestId("analyze").click();
    await expect(panel.getByTestId("analyze")).toHaveText("再分析", { timeout: 120_000 });
    await expect(panel.getByTestId("analyze")).toBeEnabled({ timeout: 120_000 });
    await expect(panel.getByTestId("total")).toBeVisible();
  });
  const timing = panel.getByTestId("timing");
  report["文字数"] = await panel.getByTestId("total").innerText();
  // テキストノードの数と処理時間は、総文字数の行のツールチップ（title）と data 属性にある
  report["分析（Content Script 内）"] = (await timing.getAttribute("title")) ?? "";
  const elapsed = Number(await timing.getAttribute("data-elapsed-ms"));
  const roundtrip = Number(await timing.getAttribute("data-roundtrip-ms"));
  report["パネルに届くまで（分析を除く。送受信）"] = `${roundtrip - elapsed} ms（頼んでから届くまで ${roundtrip} ms）`;

  await panel.getByTestId("tab-kanji").click();
  await time(report, "ハイライト（常用外）", async () => {
    await panel.getByLabel("常用外", { exact: true }).check();
    await expect(panel.getByTestId("highlight-result")).toContainText("箇所", { timeout: 120_000 });
  });
  report["ハイライトの結果"] = await panel.getByTestId("highlight-result").innerText();
  report["ハイライト（Content Script 内）"] = `${await panel.getByTestId("highlight-result").getAttribute("data-elapsed-ms")} ms`;
  await panel.getByLabel("常用外", { exact: true }).uncheck();

  await panel.getByTestId("tab-search").click();
  for (const q of ["葛", "の"]) {
    await time(report, `検索「${q}」`, async () => {
      await panel.getByTestId("search-input").fill(q);
      // この検索語の結果が届くまで待つ（見つからないページもある）
      await expect(panel.getByTestId("search-count")).toHaveAttribute("data-query", q, { timeout: 120_000 });
      await expect(panel.getByTestId("search-count")).toContainText(/件|見つかりません/);
    });
    report[`検索「${q}」の件数`] = await panel.getByTestId("search-count").innerText();
    report[`検索「${q}」（Content Script 内）`] = `${await panel.getByTestId("search-count").getAttribute("data-elapsed-ms")} ms`;
  }
  await panel.getByTestId("search-input").fill("");
}

const rowsOf = (panel: Page) => panel.locator("#tabpanel tbody tr[data-key]");

/** 一覧の上位 40 行（語（回数）） */
const topRows = (panel: Page) =>
  rowsOf(panel).evaluateAll((rows) => rows.slice(0, 40).map((r) => `${(r as HTMLElement).dataset.key}(${(r as HTMLElement).dataset.count})`).join(" "));

/**
 * 単語・フレーズの分析: 単語のタブの初回（解析 Worker の起動と辞書の読み込みを含む）、解析（Worker 内）、再分析、
 * 一覧の切り替え、ハイライト、共起語、フレーズ、タブの切り替え、ワードクラウド
 */
async function measureWords(panel: Page, report: Report) {
  // 解析 Worker は単語のタブを初めて開いたときに起動する（spec 9.8）。表示の既定はクラウドなので（spec 17 章）、
  // 語数が出るまでと、クラウドを描き終えるまでを分けて記録する
  const t0 = Date.now();
  await panel.getByTestId("tab-words").click({ timeout: 120_000 });
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 120_000 });
  report["単語のタブの初回（辞書の読み込みを含む）"] = `${Date.now() - t0} ms`;
  await expect(panel.getByTestId("cloud-word").first()).toBeVisible({ timeout: 120_000 });
  report["単語のタブの初回（クラウドを描き終えるまで）"] =
    `${Date.now() - t0} ms（配置 ${await panel.getByTestId("cloud").getAttribute("data-layout-ms")} ms）`;
  // ここからは一覧で測る（選んだ表示は設定に保存する）
  await panel.getByTestId("view-list").check();
  const timing = panel.getByTestId("word-timing");
  report["抽出したテキストの長さ"] = Number(await timing.getAttribute("data-chars"));
  report["解析（Worker 内）"] = `${await timing.getAttribute("data-tokenize-ms")} ms`;
  report["延べ語数"] = (await panel.getByTestId("total-words").textContent())!;

  await time(report, "再分析（読み込み済み）", async () => {
    await panel.getByTestId("analyze").click();
    await expect(panel.getByTestId("tokenizing")).toBeVisible({ timeout: 120_000 });
    await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 120_000 });
  });
  report["再分析の解析（Worker 内）"] = `${await timing.getAttribute("data-tokenize-ms")} ms`;

  // 「複合語を 1 語にする」の切り替え（目標は 200 ms 以内）
  for (const on of [false, true]) {
    const t1 = Date.now();
    await panel.getByTestId("auto-compounds").setChecked(on);
    await expect(panel.getByTestId("auto-compounds")).toBeChecked({ checked: on });
    await expect(rowsOf(panel).first()).toBeVisible();
    report[`複合語を 1 語にする: ${on ? "オン" : "オフ"}`] = `${Date.now() - t1} ms（${await panel.getByTestId("distinct-words").textContent()} 行）`;
  }

  const top = rowsOf(panel).first();
  const key = await top.getAttribute("data-key");
  const t2 = Date.now();
  await top.getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toContainText("件");
  report[`ハイライト「${key}」`] = `${Date.now() - t2} ms（${await panel.getByTestId("pick-status").textContent()}）`;

  // 共起語（目標は 10 万文字で 50 ms 以内）。Playwright の expect は、最初の確認で見つからないと 100 ms 待ってから確かめ直すので、
  // パネルの中で、ボタンのクリックから行が DOM に入って次の描画のフレームが来るまでを測る
  const cooccurMs = await panel.evaluate(async () => {
    const t = performance.now();
    document.querySelector<HTMLElement>('[data-testid="open-cooccur"]')!.click();
    while (!document.querySelector('[data-testid="cooccur"] tbody tr')) await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => requestAnimationFrame(r));
    return Math.round(performance.now() - t);
  });
  report[`共起語の一覧「${key}」`] = `${cooccurMs} ms（${await rowsOf(panel).count()} 行を表示）`;
  await panel.getByTestId("cooccur-back").click();
  await panel.getByTestId("pick-clear").click();

  // フレーズのタブ（目標は 10 万文字で 200 ms 以内）
  await time(report, "フレーズのタブへの切り替え（3 語）", async () => {
    await panel.getByTestId("tab-phrases").click();
    await expect(panel.locator(".sub-summary")).toContainText("異なりフレーズ数");
    await expect(rowsOf(panel).first()).toBeVisible();
  });
  await time(report, "2 語への切り替え", async () => {
    await panel.getByTestId("phrase-2").check();
    await expect(panel.getByTestId("phrase-2")).toBeChecked();
    await expect(rowsOf(panel).first()).toBeVisible();
  });
  await panel.getByTestId("phrase-3").check();
  report["フレーズの上位"] = await topRows(panel);

  // タブの切り替え（分析済み。目標は 200 ms 以内）。単語のタブは一覧の描画まで、文字のタブは表の描画まで
  const tabs: [string, () => Promise<void>][] = [
    ["tab-words", () => expect(panel.locator(".sub-summary")).toContainText("異なり語数")],
    ["tab-charTypes", () => expect(panel.locator('tr[data-char-type="kanji"]')).toBeVisible()],
    // PDF では、ハイライトの操作の代わりに注記を出す
    ["tab-kanji", () => expect(panel.getByLabel("常用外", { exact: true }).or(panel.getByTestId("no-page-highlight"))).toBeVisible()],
    ["tab-search", () => expect(panel.getByTestId("search-input")).toBeVisible()],
    ["tab-phrases", () => expect(panel.locator(".sub-summary")).toContainText("異なりフレーズ数")],
    ["tab-words", () => expect(panel.locator(".sub-summary")).toContainText("異なり語数")],
  ];
  for (const [tab, done] of tabs) {
    await time(report, `タブの切り替え → ${tab.slice(4)}`, async () => {
      await panel.getByTestId(tab).click();
      await done();
    });
  }
  await expect(rowsOf(panel).first()).toBeVisible();
  report["単語の上位"] = await topRows(panel);
  // 自動の複合語の上位（規則の確認用）
  await panel.getByTestId("terms-only").check();
  report["複合語の上位"] = await topRows(panel);
  await panel.getByTestId("terms-only").uncheck();

  // ワードクラウド（100 語の配置と描画が 100 ms 以内）。単語のタブの上位 100 行。
  // パネルの中で、「クラウド」の選択から語が DOM に入り、それを描いたフレームが終わるまで（requestAnimationFrame を 2 回）を測る。
  // パネルの幅を変えた直後のフレームは一覧の描き直しを含むので、そのフレームが終わってから測る。
  // 100 万文字のページでは、直前の操作の後始末が続いていて、すぐに測ると 80 ms ほど長くなるので、1 秒待ってから測る
  await panel.waitForTimeout(1000);
  for (const width of [360, 800]) {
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
}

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
