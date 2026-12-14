// ファイルビューアーの文字サイズ（docs/viewer-spec.md 3.4）。「標準・大・特大」を選ぶと本文の文字の大きさが変わり、
// 表示の幅も同じ字数（標準の幅は 48 字）になる。ツールバーの文字は変えない。選んだ大きさを覚える

import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { openViewer } from "./helpers";

const LONG = Array.from({ length: 120 }, (_, i) => `段落${i + 1}。${"文字の大きさを確かめるための文章です。".repeat(12)}`).join("\n\n");
const file = { name: "大きさ.md", mimeType: "text/markdown", buffer: Buffer.from(LONG) };

const sizes = (viewer: Page) =>
  viewer.evaluate(() => {
    const main = getComputedStyle(document.querySelector("main")!);
    return { text: main.fontSize, maxWidth: main.maxWidth, toolbar: getComputedStyle(document.querySelector(".toolbar")!).fontSize };
  });

test("文字サイズを「標準・大・特大」から選び、選んだ大きさを次に開いたときも使う。幅は同じ字数のまま", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, file);
  await viewer.setViewportSize({ width: 1600, height: 900 });

  await expect(viewer.getByTestId("text-size-standard")).toHaveAttribute("aria-pressed", "true");
  expect(await sizes(viewer)).toEqual({ text: "14px", maxWidth: "672px", toolbar: "14px" });

  await viewer.getByTestId("text-size-large").click();
  expect(await sizes(viewer)).toEqual({ text: "16px", maxWidth: "768px", toolbar: "14px" });
  await viewer.getByTestId("text-size-xlarge").click();
  await expect(viewer.getByTestId("text-size-xlarge")).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.getByTestId("text-size-standard")).toHaveAttribute("aria-pressed", "false");
  expect(await sizes(viewer)).toEqual({ text: "18px", maxWidth: "864px", toolbar: "14px" });
  // 広い幅も 72 字のまま
  await viewer.getByTestId("width-wide").click();
  expect((await sizes(viewer)).maxWidth).toBe("1296px");

  // 覚えた大きさは、開き直したときにも使う（最初に描くときから）
  await viewer.reload();
  await expect(viewer.getByTestId("text-size-xlarge")).toHaveAttribute("aria-pressed", "true");
  expect((await sizes(viewer)).text).toBe("18px");

  // 標準に戻すと、次も標準
  await viewer.getByTestId("text-size-standard").click();
  await viewer.reload();
  await expect(viewer.getByTestId("text-size-standard")).toHaveAttribute("aria-pressed", "true");
  expect((await sizes(viewer)).text).toBe("14px");
});

test("文字サイズを変えても、ツールバーの下にあった段落を読み続けられる", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, file);
  await viewer.setViewportSize({ width: 1600, height: 900 });
  await viewer.evaluate(() => {
    const p = [...document.querySelectorAll("main p")].find((el) => el.textContent!.startsWith("段落60。"))!;
    window.scrollTo({ top: p.getBoundingClientRect().top + window.scrollY - document.querySelector(".toolbar")!.getBoundingClientRect().bottom, behavior: "instant" });
  });
  const paragraphAtTop = () =>
    viewer.evaluate(() => {
      const bottom = document.querySelector(".toolbar")!.getBoundingClientRect().bottom;
      const p = [...document.querySelectorAll("main p")].find((el) => el.getBoundingClientRect().bottom > bottom + 1);
      return Number(p?.textContent?.match(/^段落(\d+)/)?.[1]);
    });
  expect(await paragraphAtTop()).toBe(60);
  for (const size of ["xlarge", "large", "standard"]) {
    await viewer.getByTestId(`text-size-${size}`).click();
    expect(await paragraphAtTop()).toBe(60);
  }
});
