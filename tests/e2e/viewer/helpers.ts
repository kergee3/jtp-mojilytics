// ファイルビューアーの E2E の共通部品。ビューアーはテスト用サーバーの /viewer/ にある（fixtures.ts）

import type { BrowserContext, Page } from "@playwright/test";
import { expect } from "../fixtures";

/** ビューアーを開いてファイルを選ぶ */
export async function openViewer(context: BrowserContext, origin: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);
  await viewer.getByTestId("file-input").setInputFiles(file);
  await expect(viewer.getByTestId("file-name")).toHaveText(file.name);
  return viewer;
}

/** テスト用サーバーの PDF（tests/fixtures/pdf/ の HTML を印刷したもの）を、ファイルとして選べる形にする */
export const pdfFile = async (origin: string, name: string) => ({
  name: `${name}.pdf`,
  mimeType: "application/pdf",
  buffer: Buffer.from(await (await fetch(`${origin}/pdf/${name}.pdf`)).arrayBuffer()),
});

/** ビューアーのタブを対象にしたサイドパネルを開き、文字種のタブの結果を待つ */
export async function openPanelFor(context: BrowserContext, extensionId: string, viewer: Page) {
  const [sw] = context.serviceWorkers();
  const url = viewer.url();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, url);
  expect(tabId, "ビューアーのタブ").toBeDefined();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await expect(panel.getByTestId("total")).toBeVisible();
  return panel;
}

/** パネルの要素の数字（「1,234 文字」→ 1234） */
export const num = async (panel: Page, selector: string) => Number((await panel.locator(selector).innerText()).replace(/[^\d]/g, ""));
