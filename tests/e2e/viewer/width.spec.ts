// ファイルビューアーの表示の幅（docs/viewer-spec.md 3.3）。「標準・広い・画面幅」を選ぶと本文の最大幅が変わり、選んだ幅を覚える

import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { openViewer } from "./helpers";

// 折り返す長さの段落を並べた Markdown（幅を変えると段落の高さが変わる）
const LONG = Array.from({ length: 120 }, (_, i) => `段落${i + 1}。${"文字の幅を確かめるための文章です。".repeat(12)}`).join("\n\n");
const file = { name: "幅.md", mimeType: "text/markdown", buffer: Buffer.from(LONG) };

const mainBox = (viewer: Page) =>
  viewer.evaluate(() => {
    const main = document.querySelector("main")!;
    const style = getComputedStyle(main);
    // 余白を除いた本文の幅
    const width = main.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return { maxWidth: style.maxWidth, width };
  });

/** ツールバーのすぐ下にある段落の番号 */
const paragraphAtTop = (viewer: Page) =>
  viewer.evaluate(() => {
    const bottom = document.querySelector(".toolbar")!.getBoundingClientRect().bottom;
    const p = [...document.querySelectorAll("main p")].find((el) => el.getBoundingClientRect().bottom > bottom + 1);
    return Number(p?.textContent?.match(/^段落(\d+)/)?.[1]);
  });

test("表示の幅を「標準・広い・画面幅」から選び、選んだ幅を次に開いたときも使う", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, file);
  await viewer.setViewportSize({ width: 1600, height: 900 });

  // 標準: 48em（本文の文字は 14px。1 行 48 文字）
  await expect(viewer.getByTestId("width-standard")).toHaveAttribute("aria-pressed", "true");
  expect(await mainBox(viewer)).toEqual({ maxWidth: "672px", width: 672 });

  await viewer.getByTestId("width-wide").click();
  await expect(viewer.getByTestId("width-wide")).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.getByTestId("width-standard")).toHaveAttribute("aria-pressed", "false");
  expect(await mainBox(viewer)).toEqual({ maxWidth: "1008px", width: 1008 });

  await viewer.getByTestId("width-full").click();
  const full = await mainBox(viewer);
  expect(full.maxWidth).toBe("none");
  expect(full.width).toBe(await viewer.evaluate(() => document.documentElement.clientWidth - 48));

  // 覚えた幅は、開き直したときにも使う（最初に描くときから）
  await viewer.reload();
  await expect(viewer.getByTestId("width-full")).toHaveAttribute("aria-pressed", "true");
  expect((await mainBox(viewer)).maxWidth).toBe("none");

  // 標準に戻すと、次も標準
  await viewer.getByTestId("width-standard").click();
  await viewer.reload();
  await expect(viewer.getByTestId("width-standard")).toHaveAttribute("aria-pressed", "true");
  expect((await mainBox(viewer)).maxWidth).toBe("672px");
});

test("幅を変えても、ツールバーの下にあった段落を読み続けられる", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, file);
  await viewer.setViewportSize({ width: 1600, height: 900 });
  await viewer.evaluate(() => {
    const p = [...document.querySelectorAll("main p")].find((el) => el.textContent!.startsWith("段落60。"))!;
    window.scrollTo({ top: p.getBoundingClientRect().top + window.scrollY - document.querySelector(".toolbar")!.getBoundingClientRect().bottom, behavior: "instant" });
  });
  expect(await paragraphAtTop(viewer)).toBe(60);

  await viewer.getByTestId("width-full").click();
  expect(await paragraphAtTop(viewer)).toBe(60);
  await viewer.getByTestId("width-wide").click();
  expect(await paragraphAtTop(viewer)).toBe(60);
  await viewer.getByTestId("width-standard").click();
  expect(await paragraphAtTop(viewer)).toBe(60);
});
