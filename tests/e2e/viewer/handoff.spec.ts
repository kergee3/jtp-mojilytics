// 「ビューアーで開く」（spec 3.7・viewer-spec 4.5。2.2.0 から）。PDF のパネルのボタンで、テスト用サーバーのビューアーを開き、
// Content Script を通して PDF を渡す。ビューアーの URL は chrome.storage.local の viewerUrlOverride で差し替える
// （E2E 用のビルドだけ読む）。パネルはタブに固定して開くので、開いたビューアーのタブに対象を移して分析する

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, openTarget, showWords, countOf } from "../fixtures";

/** 渡す先のビューアーの URL を差し替える（パネルを開く前に呼ぶ。パネルは開いたときに読む） */
async function setViewerUrl(context: BrowserContext, url: string) {
  const [sw] = context.serviceWorkers();
  await sw!.evaluate((u) => chrome.storage.local.set({ viewerUrlOverride: u }), url);
}

/** パネルの「ビューアーで開く」を押し、開いたタブを返す */
async function openInViewer(context: BrowserContext, panel: Page): Promise<Page> {
  const [viewer] = await Promise.all([context.waitForEvent("page"), panel.getByTestId("open-in-viewer").click()]);
  return viewer;
}

const total = async (panel: Page) => Number((await panel.getByTestId("total").innerText()).replace(/[^\d]/g, ""));

test("「ビューアーで開く」で PDF をビューアーに渡し、そのタブを分析する。ハイライトと出現の移動もできる", async ({ context, extensionId, origin }) => {
  await setViewerUrl(context, `${origin}/viewer/index.html`);
  const { target: pdfTab, panel } = await openTarget(context, extensionId, `${origin}/pdf/long-header-footer.pdf`);
  await expect(panel.getByTestId("pdf-label")).toHaveText("PDF・3 ページ");
  await expect(panel.getByTestId("pdf-note")).toContainText("ビューアーで開くと使えます。");
  const pdfTotal = await total(panel);

  const viewer = await openInViewer(context, panel);
  // ビューアーが受け取って表示する。受け取ったら URL の番号を消す
  await expect(viewer.getByTestId("file-name")).toHaveText("long-header-footer.pdf");
  await expect(viewer.getByTestId("pdf-info")).toHaveText("PDF・3 ページ");
  await expect(viewer).toHaveTitle("long-header-footer.pdf - mojilytics ビューアー");
  await expect(viewer.getByTestId("pdf-margins")).toBeVisible();
  expect(viewer.url()).toBe(`${origin}/viewer/index.html`);
  // 元のタブの右隣に開く
  const [sw] = context.serviceWorkers();
  const [pdfIndex, viewerIndex] = await sw!.evaluate(
    async (urls) => {
      const tabs = await chrome.tabs.query({});
      return urls.map((u) => tabs.find((t) => t.url === u)?.index);
    },
    [pdfTab.url(), viewer.url()],
  );
  expect(viewerIndex).toBe(pdfIndex! + 1);

  // パネルは渡し終えてからビューアーのタブを分析する。「本文」は PDF のパネルの数と同じ（ヘッダー・フッターは本文の外）
  await expect(panel.getByTestId("main-label")).toBeVisible();
  await expect(panel.getByTestId("page-title")).toHaveText("long-header-footer.pdf - mojilytics ビューアー");
  expect(await total(panel)).toBe(pdfTotal);
  await expect(panel.getByTestId("changed")).toHaveCount(0);

  // ページの中のハイライトと出現の移動
  await showWords(panel);
  const key = await panel.locator("#tabpanel tbody tr[data-key]").first().getAttribute("data-key");
  const count = await countOf(panel, key!);
  expect(count).toBeGreaterThan(1);
  await panel.locator(`#tabpanel tbody tr[data-key="${key}"]`).getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（1 / ${count} 件）`);
  await panel.getByTestId("pick-next").click();
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${key}」の出現（2 / ${count} 件）`);
  await expect
    .poll(() => viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search-current") ?? [])].map((r) => (r as Range).toString())))
    .toEqual([key]);
});

test("パソコンの中の PDF（パネルが読んだもの）も渡せる", async ({ context, extensionId, origin }) => {
  await setViewerUrl(context, `${origin}/viewer/index.html`);
  const dir = await mkdtemp(join(tmpdir(), "mojilytics-e2e-"));
  const file = join(dir, "資料 basic.pdf");
  await writeFile(file, Buffer.from(await (await fetch(`${origin}/pdf/basic.pdf`)).arrayBuffer()));
  const { panel } = await openTarget(context, extensionId, pathToFileURL(file).href);
  await expect(panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ", { timeout: 20_000 });
  const viewer = await openInViewer(context, panel);
  // ファイル名は URL の最後の部分（エンコードを戻したもの）
  await expect(viewer.getByTestId("file-name")).toHaveText("資料 basic.pdf");
  // basic.pdf は文章が短い（200 字未満）ので、mojilytics は本文を見つけずにページ全体を数える
  await expect(panel.getByTestId("page-title")).toHaveText("資料 basic.pdf - mojilytics ビューアー");
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("セキュリティ");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  expect(await viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()))).toEqual([
    "セキュリティ",
  ]);
});

test("ビューアーでないページ・版の合わないビューアー・開けなかったビューアーには、理由を示す", async ({ context, extensionId, origin }) => {
  // Web ページのパネルにはボタンを出さない
  const web = await openTarget(context, extensionId, `${origin}/basic.html`);
  await expect(web.panel.getByTestId("total")).toBeVisible();
  await expect(web.panel.getByTestId("open-in-viewer")).toHaveCount(0);
  await web.panel.close();

  const cases: [string, string, string?][] = [
    // 印（meta）のないページには渡さない
    ["basic.html", "ビューアーを開けませんでした。もう一度お試しください。"],
    ["handoff/old-viewer.html", "このビューアーは、お使いの mojilytics からは開けません。mojilytics を更新してください。"],
    ["handoff/failing-viewer.html", "ビューアーで PDF を開けませんでした。", "テスト用の理由"],
  ];
  for (const [page, message, detail] of cases) {
    await setViewerUrl(context, `${origin}/${page}`);
    const { panel } = await openTarget(context, extensionId, `${origin}/pdf/basic.pdf`);
    await expect(panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
    const viewer = await openInViewer(context, panel);
    await expect(panel.getByTestId("error"), page).toContainText(message);
    if (detail) await expect(panel.getByTestId("error").locator("pre")).toHaveText(detail);
    // 失敗しても開いたタブは閉じない
    expect(viewer.isClosed()).toBe(false);
    await panel.close();
  }
});

test("ビューアー: 番号があるのに届かなければ、30 秒で案内を出して番号を消す", async ({ context, origin }) => {
  const viewer = await context.newPage();
  await viewer.clock.install();
  await viewer.goto(`${origin}/viewer/index.html#handoff=abc`);
  await expect(viewer.getByTestId("handoff-waiting")).toHaveText("mojilytics から PDF を受け取っています…");
  await expect(viewer.locator(".welcome")).toHaveCount(0);
  await viewer.clock.fastForward(31_000);
  await expect(viewer.getByTestId("error")).toHaveText(
    "mojilytics から PDF を受け取れませんでした。PDF のタブに戻って、mojilytics のパネルの「ビューアーで開く」をもう一度押してください。",
  );
  await expect(viewer.getByTestId("handoff-waiting")).toHaveCount(0);
  await expect(viewer.locator(".welcome")).toBeVisible();
  expect(viewer.url()).toBe(`${origin}/viewer/index.html`);
});

test("ビューアー: 番号の違うものは受け取らない。待っている間にファイルを選んだら待つのをやめる", async ({ context, origin }) => {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html#handoff=abc`);
  // 番号の違うもの（ページの中から送っても、番号が合わなければ受け取らない）
  await viewer.evaluate(() => {
    const data = new TextEncoder().encode("%PDF-1.4").buffer;
    window.postMessage({ type: "mojilytics:handoff", protocol: 1, token: "other", name: "x.pdf", mimeType: "application/pdf", data }, location.origin, [data]);
  });
  await expect(viewer.getByTestId("handoff-waiting")).toBeVisible();
  await expect(viewer.getByTestId("file-name")).toHaveCount(0);

  await viewer.getByTestId("file-input").setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("日本語の文章です。") });
  await expect(viewer.getByTestId("file-name")).toHaveText("a.txt");
  await expect(viewer.getByTestId("handoff-waiting")).toHaveCount(0);
  expect(viewer.url()).toBe(`${origin}/viewer/index.html`);
});
