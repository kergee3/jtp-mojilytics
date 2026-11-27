import { test, expect } from "./fixtures";

test("文字種ごとの文字数を数える", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  // 漢字かなカナABC123。😀（<title> は数えない）
  expect(await panel.total()).toBe(14);
  expect(await panel.count("kanji")).toBe(2);
  expect(await panel.count("hiragana")).toBe(2);
  expect(await panel.count("katakana")).toBe(2);
  expect(await panel.count("latin")).toBe(3);
  expect(await panel.count("digit")).toBe(3);
  expect(await panel.count("symbol")).toBe(1);
  expect(await panel.count("emoji")).toBe(1);
  expect(await panel.count("other")).toBe(0);
});

test("除外する要素・非表示・ルビ・拡張機能の UI を数えない", async ({ openPanel }) => {
  const { panel } = await openPanel("exclusions.html");
  // 数えるのは 表示 / 見（visibility:visible で戻した子）/ 漢（ルビは除外）/ あ い / 図（SVG の text）
  expect(await panel.count("kanji")).toBe(5);
  expect(await panel.count("hiragana")).toBe(2);
  expect(await panel.count("katakana")).toBe(0);
  expect(await panel.total()).toBe(7);
  // 「あ い」の間の空白だけ。空白だけのテキストノードは数えない
  expect(await panel.space()).toBe(1);
});

test("open / closed の Shadow DOM とスロットの中身を数える", async ({ openPanel }) => {
  const { panel } = await openPanel("shadow.html");
  // 開く / 閉じる / 影 / 光（スロットに入る light DOM）
  expect(await panel.count("kanji")).toBe(4);
  expect(await panel.count("hiragana")).toBe(3);
  expect(await panel.total()).toBe(7);
});

test("同一オリジンの iframe だけ数える", async ({ openPanel }) => {
  const { panel } = await openPanel("iframe.html");
  // 親 + srcdoc の 子供。クロスオリジンの iframe（basic.html）は数えない
  expect(await panel.count("kanji")).toBe(3);
  expect(await panel.total()).toBe(3);
});

test("ページが変更されたら通知し、再分析で数え直す", async ({ openPanel }) => {
  const { target, panel } = await openPanel("basic.html");
  expect(await panel.total()).toBe(14);
  await target.evaluate(() => (document.getElementById("dynamic")!.textContent = "追加"));
  await expect(panel.page.getByTestId("changed")).toBeVisible({ timeout: 5000 });
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("changed")).toBeHidden();
  await expect.poll(() => panel.total()).toBe(16);
  expect(await panel.count("kanji")).toBe(4);
});
