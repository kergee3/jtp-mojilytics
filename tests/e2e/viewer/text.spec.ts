// ファイルビューアー（docs/viewer-spec.md。Phase 18）のテキスト。ビルド（.output/viewer）をテスト用サーバーの /viewer/ で開き、
// ファイルを選んで表示し、そのタブを mojilytics で分析する。

import { test, expect, showWords, countOf, waitUntilSettled } from "../fixtures";
import { openViewer, openPanelFor, num, pdfFile } from "./helpers";

// 「日本語のテキスト。ABC 123」の Shift_JIS（Node.js には Shift_JIS のエンコーダーがないので、バイト列で書く）
const SJIS = Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x82, 0xcc, 0x83, 0x65, 0x83, 0x4c, 0x83, 0x58, 0x83, 0x67, 0x81, 0x42, 0x41, 0x42, 0x43, 0x20, 0x31, 0x32, 0x33]);

test("Shift_JIS のテキストを自動で判定して表示し、mojilytics で本文だけを数える", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, { name: "日本語.txt", mimeType: "text/plain", buffer: SJIS });
  await expect(viewer.getByTestId("content")).toHaveText("日本語のテキスト。ABC 123");
  await expect(viewer.getByTestId("encoding").locator("option:checked")).toHaveText("自動（Shift_JIS）");
  await expect(viewer).toHaveTitle("日本語.txt - mojilytics ビューアー");
  // ファイルを開いたら、ツールバーの名前は読み上げだけにする
  await expect(viewer.getByTestId("app-name")).toHaveClass(/visually-hidden/);
  await expect(viewer.getByTestId("app-name")).toHaveText("mojilytics ビューアー");

  const panel = await openPanelFor(context, extensionId, viewer);
  // 本文（<main>）を見つけ、ツールバー（data-mojilytics-ui）は数えない
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  expect(await num(panel, '[data-testid="total"]')).toBe(15);
  expect(await num(panel, 'tr[data-char-type="kanji"] [data-field="count"]')).toBe(3);
  expect(await num(panel, 'tr[data-char-type="katakana"] [data-field="count"]')).toBe(4);
  // 「すべて」でもツールバーの文字は数えない
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => num(panel, '[data-testid="total"]')).toBe(15);

  // 検索のハイライトはビューアーのページに付く
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("テキスト");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  expect(await viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()))).toEqual(["テキスト"]);

  await showWords(panel);
  expect(await countOf(panel, "テキスト")).toBe(1);
});

test("分析した後に別のファイルを開くと、「ページが変更されました」を出さずに自動で数え直す。PDF は読み終えてから数える", async ({
  context,
  extensionId,
  origin,
}) => {
  const viewer = await openViewer(context, origin, { name: "日本語.txt", mimeType: "text/plain", buffer: SJIS });
  const panel = await openPanelFor(context, extensionId, viewer);
  const total = () => num(panel, '[data-testid="total"]');
  expect(await total()).toBe(15);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("文章");
  await expect(panel.getByTestId("search-count")).toHaveText("見つかりません");
  // 読み込み直後の自動の数え直し（spec 20 章）の時間が過ぎてから開く
  await waitUntilSettled(viewer);

  await viewer.getByTestId("file-input").setInputFiles({ name: "次.txt", mimeType: "text/plain", buffer: Buffer.from("次の文章です。別の文章も数える。") });
  await expect(panel.getByTestId("page-title")).toHaveText("次.txt - mojilytics ビューアー");
  await expect.poll(total).toBe(16);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  // 検索は付け直す
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 2 件");

  // PDF は、読み込みの途中（読めたページまでの表示）では数えず、知らせも出さない。読み終えたら数え直す
  await viewer.getByTestId("file-input").setInputFiles(await pdfFile(origin, "large-300"));
  await expect(viewer.getByTestId("pdf-loading")).toBeVisible();
  await expect(viewer.getByTestId("pdf-loading")).toHaveCount(0, { timeout: 60_000 });
  await expect(panel.getByTestId("page-title")).toHaveText("large-300.pdf - mojilytics ビューアー");
  expect(await total()).toBeGreaterThan(300 * 1000);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
});

test("文字コードを選び直すと読み直し、読めない文字があれば知らせる", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, { name: "sjis.txt", mimeType: "text/plain", buffer: SJIS });
  await expect(viewer.getByTestId("replaced")).toHaveCount(0);
  await viewer.getByTestId("encoding").selectOption("utf-8");
  await expect(viewer.getByTestId("replaced")).toBeVisible();
  await expect(viewer.getByTestId("content")).toContainText("�");
  await viewer.getByTestId("encoding").selectOption("auto");
  await expect(viewer.getByTestId("content")).toHaveText("日本語のテキスト。ABC 123");
  await expect(viewer.getByTestId("replaced")).toHaveCount(0);
});

test("ファイルをドロップして開く", async ({ context, origin }) => {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);
  const text = "ドロップした文章です。";
  const dataTransfer = await viewer.evaluateHandle((t) => {
    const dt = new DataTransfer();
    dt.items.add(new File([t], "drop.txt", { type: "text/plain" }));
    return dt;
  }, text);
  await viewer.dispatchEvent("body", "dragenter", { dataTransfer });
  await expect(viewer.locator(".drop-overlay")).toBeVisible();
  await viewer.dispatchEvent("body", "drop", { dataTransfer });
  await expect(viewer.locator(".drop-overlay")).toHaveCount(0);
  await expect(viewer.getByTestId("content")).toHaveText(text);
  await expect(viewer.getByTestId("file-name")).toHaveText("drop.txt");
});

test("メニューのライセンス表記のページに、含めているソフトウェアのライセンスの全文がある。メニューと「このアプリについて」は数えない", async ({
  context,
  extensionId,
  origin,
}) => {
  const viewer = await openViewer(context, origin, { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("短い文章です。") });
  await viewer.getByTestId("app-menu").click();
  const [licenses] = await Promise.all([context.waitForEvent("page"), viewer.getByRole("menuitem", { name: "ライセンス表記" }).click()]);
  await expect(licenses).toHaveTitle("mojilytics ビューアーのライセンス表記");
  for (const name of ["PDF.js", "Adobe CMap", "marked", "DOMPurify", "Preact"]) {
    await expect(licenses.locator("#texts h3", { hasText: name })).toHaveCount(1);
  }
  await expect(licenses.locator("#license")).toContainText("MIT License");
  await licenses.close();

  // 「このアプリについて」を開いたままでも、ファイルの文字だけを数える
  await viewer.bringToFront();
  await viewer.getByTestId("app-menu").click();
  await viewer.getByTestId("menu-about").click();
  await expect(viewer.getByTestId("about")).toBeVisible();
  const panel = await openPanelFor(context, extensionId, viewer);
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => num(panel, '[data-testid="total"]')).toBe(7);
});
