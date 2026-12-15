// PDF の分析（spec 3.6。2.1.0 から）。テスト用の PDF は tests/fixtures/pdf/<名前>.html を印刷して作る（fixtures.ts の pdfFixture）。
// Chrome の PDF ビューアーのタブに Content Script を注入し、PDF を読み直してサイドパネルの pdf.js で文字を取り出す。

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test, expect, openTarget, showWords, countOf } from "./fixtures";

test("PDF の文字を数える。行をまたぐ語・表のセルの中で折り返した語もつなぐ", async ({ openPanel, context, extensionId, origin }) => {
  const { panel } = await openPanel("pdf/basic.pdf");
  const page = panel.page;
  await expect(page.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  await expect(page.getByTestId("page-title")).toHaveText("PDF の基本");
  // 取り出しにかかった時間を、時間の表示の属性に入れる
  await expect(page.getByTestId("timing")).toHaveAttribute("data-pdf-extract-ms", /^\d+$/);

  // 元の HTML と同じ文字数（行・ページの間に入れた改行は数えない）
  const pdfTotal = await panel.total();
  const html = await openTarget(context, extensionId, `${origin}/pdf/basic.html`);
  await expect(html.panel.getByTestId("total")).toBeVisible();
  await html.panel.getByTestId("scope-all").check();
  await expect.poll(async () => Number((await html.panel.getByTestId("total").innerText()).replace(/[^\d]/g, ""))).toBe(pdfTotal);

  // Chrome の印刷で部首の文字（⽇ U+2F47）として書き出された漢字も、元の漢字として数える
  await showWords(page);
  expect(await countOf(page, "コミュニケーション")).toBe(1);
  expect(await countOf(page, "セキュリティ")).toBe(1);
  expect(await countOf(page, "日常")).toBe(1);
});

test("PDF では「すべて」だけを数え、ページの中のハイライトと出現への移動は出さない", async ({ openPanel }) => {
  const { panel } = await openPanel("pdf/basic.pdf");
  const page = panel.page;
  await expect(page.getByTestId("scope-all")).toBeChecked();
  await expect(page.getByTestId("scope-main")).toBeDisabled();
  await expect(page.getByTestId("scope-selection")).toBeDisabled();
  await expect(page.getByTestId("pdf-note")).toContainText("ページの中のハイライトと出現への移動は使えません");

  await page.getByTestId("tab-kanji").click();
  await expect(page.getByTestId("no-page-highlight")).toBeVisible();

  // 単語を選ぶと件数だけを出し（◀ ▶ はない）、共起語は使える
  await showWords(page);
  await page.locator('#tabpanel tbody tr[data-key="コミュニケーション"]').getByTestId("word").click();
  await expect(page.getByTestId("pick-status")).toHaveText("「コミュニケーション」の出現 1 件");
  await expect(page.getByTestId("pick-next")).toHaveCount(0);
  await expect(page.getByTestId("open-cooccur")).toBeVisible();

  // 検索はパネルの中で行い、行をまたぐ語も見つける
  await page.getByTestId("tab-search").click();
  await page.getByTestId("search-input").fill("ケーション");
  await expect(page.getByTestId("search-count")).toHaveText("1 / 1 件");
  await expect(page.getByTestId("hit-list").locator("li")).toHaveCount(1);
});

test("ヘッダー・フッター・ページ番号は既定では数えず、設定で数える（PDF は読み直さない）", async ({ openPanel, requests }) => {
  const { panel } = await openPanel("pdf/header-footer.pdf");
  const page = panel.page;
  await expect(page.getByTestId("pdf-label")).toHaveText("PDF・3 ページ");
  await expect(page.getByTestId("pdf-note")).toContainText("ヘッダー・フッター・ページ番号（6 行）は数えていません");
  const without = await panel.total();
  const fetched = requests.get("pdf/header-footer.pdf");

  await page.getByTestId("open-settings").click();
  await page.getByTestId("setting-pdfHeaderFooter").check();
  await page.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByTestId("pdf-note")).toContainText("ヘッダー・フッター・ページ番号（6 行）も数えています");
  // 「みなと町だより　特集号」（全角空白を除いて 10 字）と「- 1 -」（3 字）の 3 ページ分
  expect(await panel.total()).toBe(without + (10 + 3) * 3);

  // ルビの設定を変えたときも、Content Script が持っている PDF を使う（同じ URL なので読み直さない）
  await page.getByTestId("open-settings").click();
  await page.getByTestId("setting-includeRuby").click();
  await page.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByTestId("pdf-label")).toBeVisible();
  expect(requests.get("pdf/header-footer.pdf")).toBe(fetched);

  // 「分析」は PDF を読み直す
  await page.getByTestId("analyze").click();
  await expect.poll(() => requests.get("pdf/header-footer.pdf")).toBe(fetched! + 1);
  await expect(page.getByTestId("pdf-label")).toHaveText("PDF・3 ページ");
});

test("パソコンの中の PDF（file://）は、Content Script ではなくパネルが読む", async ({ context, extensionId, origin }) => {
  // Content Script からは file:// の PDF を読めない（ページの出どころが file:// になるため）。
  // Playwright で読み込んだ拡張機能は「ファイルの URL へのアクセスを許可する」がオンになっている
  const dir = await mkdtemp(join(tmpdir(), "mojilytics-e2e-"));
  const file = join(dir, "basic.pdf");
  await writeFile(file, Buffer.from(await (await fetch(`${origin}/pdf/basic.pdf`)).arrayBuffer()));
  const { panel } = await openTarget(context, extensionId, pathToFileURL(file).href);
  await expect(panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ", { timeout: 20_000 });
  await expect(panel.getByTestId("page-title")).toHaveText("PDF の基本");
  await showWords(panel);
  expect(await countOf(panel, "コミュニケーション")).toBe(1);
});

test("文字のない PDF・パスワード付きの PDF・大きすぎる PDF は、理由を示す", async ({ context, extensionId, origin }) => {
  const cases: [string, string, string][] = [
    ["image-only", "idle", "この PDF には文字のデータがありません"],
    ["password", "idle", "パスワード付きの PDF は分析できません"],
    ["too-large", "error", "PDF が大きすぎるため分析できません（31 MB。上限は 30 MB）"],
  ];
  for (const [name, testId, message] of cases) {
    const { panel } = await openTarget(context, extensionId, `${origin}/pdf/${name}.pdf`);
    await expect(panel.getByTestId(testId), name).toContainText(message, { timeout: 20_000 });
    await panel.close();
  }
});

test("PDF から Web ページに移って「分析」を押すと、選んでいた範囲（本文）で数える", async ({ openPanel, origin }) => {
  const { target, panel } = await openPanel("pdf/basic.pdf");
  const page = panel.page;
  await expect(page.getByTestId("scope-all")).toBeChecked();
  await target.goto(`${origin}/main-content.html`);
  await page.getByTestId("analyze").click();
  await expect(page.getByTestId("pdf-label")).toHaveCount(0);
  await expect(page.getByTestId("scope-main")).toBeChecked();
  await expect(page.getByTestId("scope-main")).toBeEnabled();
  await expect(page.getByTestId("show-main")).toBeVisible();
});
