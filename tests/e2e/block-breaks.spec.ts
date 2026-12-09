// 抽出を wordlytics と 1 つにしたこと（spec 12.6）の確認。
// 抽出はブロックの境界と <br> に改行を入れ、改行をつめる要素の中のソースの改行を空白にする。
// 文字の集計は 1.3.0 と同じで、検索はブロックの境界をまたいで一致しない。

import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

function highlightedTexts(target: Page, name: string) {
  return target.evaluate((n) => {
    const h = CSS.highlights.get(n);
    return h ? [...h].map((r) => (r as Range).toString()) : null;
  }, name);
}

test("ブロックの境界の改行は数えず、ソースの改行と pre の改行は空白・制御として 1 字ずつ数える（1.3.0 と同じ数）", async ({ openPanel }) => {
  const { panel } = await openPanel("block-breaks.html");
  // あいうえ / 東京 / 都 / かき / 改行
  expect(await panel.total()).toBe(11);
  expect(await panel.count("hiragana")).toBe(6);
  expect(await panel.count("kanji")).toBe(5);
  // 「あい」と「うえ」の間のソースの改行と、pre の中の改行
  expect(await panel.space()).toBe(2);
});

test("検索はブロックの境界と <br> をまたいで一致しない。境界の改行だけの一致は数えない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("block-breaks.html");
  await panel.page.getByTestId("tab-search").click();
  const input = panel.page.getByTestId("search-input");
  const count = panel.page.getByTestId("search-count");

  await input.fill("東京都");
  await expect(count).toHaveAttribute("data-query", "東京都");
  await expect(count).toHaveText("見つかりません");
  await input.fill("改行");
  await expect(count).toHaveAttribute("data-query", "改行");
  await expect(count).toHaveText("見つかりません");
  await input.fill("東京");
  await expect(count).toHaveText("1 / 1 件");

  // 空白・改行に一致する正規表現: ソースの改行（空白にして照合する）と pre の改行の 2 つ。ブロックの境界の改行は数えない
  await panel.page.getByLabel("正規表現").check();
  await input.fill("\\s");
  await expect(count).toHaveText("1 / 2 件");
  expect(await highlightedTexts(target, "mojilytics-search")).toEqual(["\n", "\n"]);
  // 正規表現では、境界の改行も改行として一致する。一致の端にかかる境界の改行は、その分を除いてハイライトする
  await input.fill("京\\s*都");
  await expect(count).toHaveText("1 / 1 件");
  await input.fill("京\\s");
  await expect(count).toHaveText("1 / 1 件");
  expect(await highlightedTexts(target, "mojilytics-search")).toEqual(["京"]);
});
