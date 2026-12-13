// ファイルビューアーの URL の入力（docs/viewer-spec.md 4.3）。テスト用サーバーの 127.0.0.1 と localhost は別の出どころになるので、
// localhost の URL で CORS を確かめる（?cors=1 を付けると、サーバーが CORS を許すヘッダーを付ける。fixtures.ts）

import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { openPanelFor, num } from "./helpers";

async function openUrl(viewer: Page, url: string) {
  await viewer.getByTestId("url-input").fill(url);
  await viewer.getByTestId("open-url").click();
}

test("同じ出どころ・CORS を許すサーバーのファイルを、URL で開く。形式は Content-Type と拡張子で決める", async ({ context, extensionId, origin }) => {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);

  // CORS を許す別の出どころの Markdown（text/markdown）
  const cross = origin.replace("127.0.0.1", "localhost");
  await openUrl(viewer, `${cross}/files/memo.md?cors=1`);
  await expect(viewer.getByTestId("file-name")).toHaveText("memo.md");
  await expect(viewer.getByTestId("view-rendered")).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.locator("main h1")).toHaveText("町内会のお知らせ");
  await expect(viewer.locator("main p")).toHaveText("来月の清掃活動は、雨の場合も予定どおり行います。");
  await expect(viewer).toHaveTitle("memo.md - mojilytics ビューアー");

  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await num(panel, '[data-testid="total"]')).toBeGreaterThan(0);

  // 同じ出どころの PDF（application/pdf）とテキスト
  await openUrl(viewer, `${origin}/pdf/basic.pdf`);
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 1 ページ");
  await expect(viewer.getByTestId("file-name")).toHaveText("basic.pdf");
  await openUrl(viewer, `${origin}/files/memo.txt`);
  await expect(viewer.locator("main pre")).toHaveText("これはテキストのファイルです。URL を入力して開きます。\n");
});

test("読めない URL は理由と、ダウンロードしてドロップする案内を出す。表示中のファイルは残す", async ({ context, origin }) => {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);
  await openUrl(viewer, `${origin}/files/memo.txt`);
  await expect(viewer.getByTestId("file-name")).toHaveText("memo.txt");
  const error = viewer.getByTestId("error");

  // CORS を許さない別の出どころ
  const cross = origin.replace("127.0.0.1", "localhost");
  await openUrl(viewer, `${cross}/files/memo.md`);
  await expect(error).toContainText("このサーバーのファイルは直接読めません");
  await expect(error).toContainText("ダウンロードして、この画面にドロップしてください");
  await expect(viewer.getByTestId("file-name")).toHaveText("memo.txt");

  await openUrl(viewer, `${origin}/files/none.txt`);
  await expect(error).toHaveText("ファイルを読み込めませんでした（HTTP 404）。");

  // Web ページは、ビューアーではなくそのページを分析してもらう
  await openUrl(viewer, `${origin}/basic.html`);
  await expect(error).toContainText("この URL は Web ページです");

  await openUrl(viewer, "javascript:alert(1)");
  await expect(error).toContainText("URL が正しくありません");

  // パソコンの中のファイルのパス（エクスプローラーの「パスのコピー」）は、開き方を案内する
  await openUrl(viewer, '"C:\\webapp\\note\\published\\kanji-digital-1.md"');
  await expect(error).toContainText("パソコンの中のファイルは、パスでは開けません");
  await expect(error).toContainText("mojilytics のパネルの「ビューアーで開く」");

  // 読めたら警告を消す
  await openUrl(viewer, `${origin}/files/memo.md`);
  await expect(viewer.getByTestId("file-name")).toHaveText("memo.md");
  await expect(error).toHaveCount(0);
});
