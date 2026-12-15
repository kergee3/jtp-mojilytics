// ファイルビューアーの文字サイズ（docs/viewer-spec.md 3.4）。ツールバーの「−」「割合」「+」（PDF のページ表示の拡大と同じ形）で
// 本文の文字の大きさが変わり、表示の幅も同じ字数（標準の幅は 48 字）になる。ツールバーの文字は変えない。選んだ大きさを覚える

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

test("文字サイズを「−」「+」と欄で選び、選んだ大きさを次に開いたときも使う。幅は同じ字数のまま", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, file);
  await viewer.setViewportSize({ width: 1600, height: 900 });
  const input = viewer.getByTestId("text-size-input");

  await expect(input).toHaveValue("100%");
  expect(await sizes(viewer)).toEqual({ text: "14px", maxWidth: "672px", toolbar: "14px" });

  // 「+」は 115・130…%（2026-12-15 までの「大」「特大」にあたる）
  await viewer.getByTestId("text-size-in").click();
  await expect(input).toHaveValue("115%");
  expect(await sizes(viewer)).toEqual({ text: "16.1px", maxWidth: "772.8px", toolbar: "14px" });
  await viewer.getByTestId("text-size-in").click();
  await expect(input).toHaveValue("130%");
  expect(await sizes(viewer)).toEqual({ text: "18.2px", maxWidth: "873.6px", toolbar: "14px" });
  // 広い幅も 72 字のまま
  await viewer.getByTestId("width-wide").click();
  expect((await sizes(viewer)).maxWidth).toBe("1310.4px");
  await viewer.getByTestId("width-standard").click();

  // 欄に入れる（全角・% なしも。80〜200% に収める）
  await input.fill("１５０");
  await input.press("Enter");
  await expect(input).toHaveValue("150%");
  expect((await sizes(viewer)).text).toBe("21px");
  await input.fill("500");
  await input.press("Enter");
  await expect(input).toHaveValue("200%");
  await expect(viewer.getByTestId("text-size-in")).toBeDisabled();
  await input.fill("10");
  await input.press("Enter");
  await expect(input).toHaveValue("80%");
  await expect(viewer.getByTestId("text-size-out")).toBeDisabled();
  await viewer.getByTestId("text-size-in").click();
  await expect(input).toHaveValue("90%");

  // 覚えた大きさは、開き直したときにも使う（最初に描くときから）
  await viewer.reload();
  await expect(viewer.getByTestId("text-size-input")).toHaveValue("90%");
  expect((await sizes(viewer)).text).toBe("12.6px");

  // 標準に戻すと、次も標準
  await viewer.getByTestId("text-size-in").click();
  await viewer.reload();
  await expect(viewer.getByTestId("text-size-input")).toHaveValue("100%");
  expect((await sizes(viewer)).text).toBe("14px");
  expect(await viewer.evaluate(() => localStorage.getItem("mojilytics-viewer-text-size"))).toBeNull();
});

test("前の版で覚えた「大」「特大」は、115%・130% として使う", async ({ context, origin }) => {
  const olds: [string, string, string][] = [
    ["large", "115%", "16.1px"],
    ["xlarge", "130%", "18.2px"],
  ];
  for (const [old, percent, px] of olds) {
    const viewer = await context.newPage();
    await viewer.addInitScript((v) => localStorage.setItem("mojilytics-viewer-text-size", v), old);
    await viewer.goto(`${origin}/viewer/index.html`);
    await expect(viewer.getByTestId("text-size-input")).toHaveValue(percent);
    expect(await viewer.evaluate(() => getComputedStyle(document.querySelector("main")!).fontSize)).toBe(px);
    await viewer.close();
  }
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
  for (const direction of ["in", "in", "out", "out", "out"]) {
    await viewer.getByTestId(`text-size-${direction}`).click();
    expect(await paragraphAtTop()).toBe(60);
  }
});
