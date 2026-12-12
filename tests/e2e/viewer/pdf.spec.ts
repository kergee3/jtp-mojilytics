// ファイルビューアーの PDF のテキスト表示（docs/viewer-spec.md 4.4）。PDF はテスト用サーバーの pdf/<名前>.pdf（fixtures.ts の pdfFixture）を
// 読んで、ファイルとして選ぶ。拡張機能のパネルの PDF の分析（tests/e2e/pdf.spec.ts）と同じ数になることも確かめる

import { test, expect, openTarget, showWords, countOf } from "../fixtures";
import { openViewer, openPanelFor, num } from "./helpers";

const pdfFile = async (origin: string, name: string) => ({
  name: `${name}.pdf`,
  mimeType: "application/pdf",
  buffer: Buffer.from(await (await fetch(`${origin}/pdf/${name}.pdf`)).arrayBuffer()),
});

const total = (panel: Parameters<typeof num>[0]) => num(panel, '[data-testid="total"]');

test("PDF をページごとのテキストにし、ヘッダー・フッターは本文の外に置く。「本文」はパネルの PDF の分析と同じ数", async ({
  context,
  extensionId,
  origin,
}) => {
  // 拡張機能のパネルで PDF を分析したときの数（ヘッダー・フッターは既定で数えない）
  const ext = await openTarget(context, extensionId, `${origin}/pdf/long-header-footer.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・3 ページ");
  const pdfTotal = await total(ext.panel);

  const viewer = await openViewer(context, origin, await pdfFile(origin, "long-header-footer"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("PDF・3 ページ");
  await expect(viewer.getByTestId("pdf-progress")).toHaveCount(0);
  const pages = viewer.locator(".pdf-page");
  await expect(pages).toHaveCount(3);
  await expect(pages.first().locator("p").first()).toHaveText("春の行事");
  // ヘッダー・フッターは <main> の外に、ページごとに置く
  await expect(viewer.locator("main").getByText("みなと町だより")).toHaveCount(0);
  const margins = viewer.getByTestId("pdf-margins");
  await expect(margins.locator(".margin-page")).toHaveCount(3);
  await expect(margins.locator(".margin-page").nth(1).locator("p")).toHaveText(["みなと町だより特集号", "- 2 -"]);

  const panel = await openPanelFor(context, extensionId, viewer);
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  await expect(panel.getByTestId("show-main")).toBeVisible();
  expect(await total(panel)).toBe(pdfTotal);
  // 「すべて」ではヘッダー・フッターも数える。「みなと町だより特集号」（10 字）と「- n -」（3 字）の 3 ページ分。ページ番号の見出しは数えない
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => total(panel)).toBe(pdfTotal + (10 + 3) * 3);
});

test("行をまたぐ語をつないで表示し、ページの中でハイライト・出現の移動ができる", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "large-3"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("PDF・3 ページ");
  const panel = await openPanelFor(context, extensionId, viewer);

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

test("basic.pdf: 行・セルで折り返した語をつなぎ、検索のハイライトがページに付く", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "basic"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("PDF・1 ページ");
  const panel = await openPanelFor(context, extensionId, viewer);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("コミュニケーション");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  await panel.getByTestId("search-input").fill("セキュリティ");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  expect(await viewer.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()))).toEqual([
    "セキュリティ",
  ]);
});

test("table.pdf: 罫線で囲まれた表を、結合セルも含めて表の形で表示する。数はパネルの PDF の分析と同じ", async ({ context, extensionId, origin }) => {
  // 拡張機能のパネルの PDF の分析でも、セルの中で折り返した語がつながる
  const ext = await openTarget(context, extensionId, `${origin}/pdf/table.pdf`);
  await expect(ext.panel.getByTestId("pdf-label")).toHaveText("PDF・1 ページ");
  const pdfTotal = await total(ext.panel);
  await ext.panel.getByTestId("tab-search").click();
  await ext.panel.getByTestId("search-input").fill("各教科の授業時数");
  await expect(ext.panel.getByTestId("search-count")).toHaveText("1 / 1 件");

  const viewer = await openViewer(context, origin, await pdfFile(origin, "table"));
  await expect(viewer.getByTestId("pdf-info")).toHaveText("PDF・1 ページ");
  const page = viewer.locator(".pdf-page");
  // 題名・前の段落・表・備考の順
  await expect(page.locator(":scope > p, :scope > table")).toHaveCount(4);
  await expect(page.locator(":scope > *").nth(3)).toHaveJSProperty("tagName", "TABLE");
  const rows = page.locator(".pdf-table tr");
  await expect(rows).toHaveCount(4);
  expect(await rows.evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => {
    const cell = td as HTMLTableCellElement;
    return cell.textContent + (cell.rowSpan > 1 ? `[r${cell.rowSpan}]` : "") + (cell.colSpan > 1 ? `[c${cell.colSpan}]` : "");
  })))).toEqual([
    ["区分[c2]", "第1学年", "第2学年"],
    ["各教科の授業時数[r2]", "国語", "306", "315"],
    ["算数", "136", "175"],
    ["総授業時数[c2]", "850", "910"],
  ]);

  const panel = await openPanelFor(context, extensionId, viewer);
  expect(await total(panel)).toBe(pdfTotal);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("各教科の授業時数");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
});

test("文字のない PDF・パスワード付きの PDF は、理由を示す", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "image-only"));
  await expect(viewer.getByTestId("error")).toHaveText("この PDF には文字のデータがありません（画像だけの PDF など）。");
  await expect(viewer.locator(".pdf-page")).toHaveCount(0);

  await viewer.getByTestId("file-input").setInputFiles(await pdfFile(origin, "password"));
  await expect(viewer.getByTestId("error")).toHaveText("パスワード付きの PDF は分析できません。");

  // 拡張子が違っても、中身が PDF なら PDF として開く
  const basic = await pdfFile(origin, "basic");
  await viewer.getByTestId("file-input").setInputFiles({ ...basic, name: "basic.bin", mimeType: "application/octet-stream" });
  await expect(viewer.getByTestId("pdf-info")).toHaveText("PDF・1 ページ");
  await expect(viewer.getByTestId("error")).toHaveCount(0);
});
