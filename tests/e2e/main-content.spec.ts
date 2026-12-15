// 本文の自動検出と読み上げ専用の文字（spec 3.1・3.5）。文字の集計（検索の件数）と、単語のタブの一覧の両方で確かめる
// （抽出は 1 つなので、2.0.0 で wordlytics の main-content.spec.ts と 1 つにした）。
// フィクスチャー main-content.html は、国会会議録検索システムの発言のページの形（左に発言目次、右に発言の本文）をまねたもの。

import type { Page } from "@playwright/test";
import { test, expect, countOf, listedWords, showWords, waitUntilSettled, type Panel } from "./fixtures";

/** ページに登録したハイライトの、Range の文字列の一覧 */
async function highlighted(target: Page, name: string): Promise<string[]> {
  return target.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}

/** 検索タブで query を検索し、ヒットの数を返す（見つからなければ 0） */
async function hits(panel: Panel, query: string): Promise<number> {
  const page = panel.page;
  if (!(await page.getByTestId("search-input").isVisible())) await page.getByTestId("tab-search").click();
  await page.getByTestId("search-input").fill(query);
  // 前の検索語の結果が残っていることがあるので、この検索語の結果が届くまで待つ
  const count = page.getByTestId("search-count");
  await expect(count).toHaveAttribute("data-query", query);
  const m = /\/ ([\d,]+) 件/.exec(await count.innerText());
  return m ? Number(m[1]!.replace(/,/g, "")) : 0;
}

test("既定の範囲は「本文」。発言の本文だけを数え、発言目次・ヘッダー・フッターは数えない", async ({ openPanel }) => {
  const { panel } = await openPanel("main-content.html");
  await expect(panel.page.getByTestId("scope-main")).toBeChecked();
  await expect(panel.page.getByTestId("main-label")).toHaveText("（本文）");
  await expect(panel.page.getByTestId("show-main")).toBeVisible();
  await expect(panel.page.getByTestId("main-not-found")).toHaveCount(0);
  expect(await hits(panel, "政策")).toBe(2); // 本文の外の段落（#last）の 1 回は数えない
  expect(await hits(panel, "投資")).toBe(2);
  for (const outside of ["目次", "印刷", "森英介", "PDF", "会議録", "Copyright", "要旨"]) expect(await hits(panel, outside), outside).toBe(0);

  // 単語のタブも同じ範囲を数える
  await showWords(panel.page);
  expect(await countOf(panel.page, "政策")).toBe(2);
  expect(await countOf(panel.page, "投資")).toBe(2);
  const words = await listedWords(panel.page);
  for (const outside of ["目次", "印刷", "森", "PDF", "会議", "Copyright", "要旨"]) expect(words).not.toContain(outside);
});

test("「すべて」では本文の外も数える。読み上げ専用の文字（切り抜き・1px の箱・字下げ・文字の大きさ 0）は数えない", async ({ openPanel }) => {
  const { panel } = await openPanel("main-content.html");
  const mainTotal = await panel.total();
  await panel.page.getByTestId("scope-all").check();
  await expect(panel.page.getByTestId("main-label")).toHaveCount(0);
  await expect(panel.page.getByTestId("show-main")).toHaveCount(0);
  await expect.poll(() => panel.total()).toBeGreaterThan(mainTotal);
  expect(await hits(panel, "政策")).toBe(3);
  // 表示されている文字（親を font-size:0 にして子で戻したものを含む）
  expect(await hits(panel, "目次")).toBe(2); // 見出し「発言目次」と、font-size:0 の親の中の「目次」
  expect(await hits(panel, "印刷")).toBe(1);
  expect(await hits(panel, "PDF")).toBe(1); // 表の見出しの 1 回だけ
  for (const hidden of ["ダウンロード", "該当", "発言者情報", "スクリーン", "補助", "お気に入り"]) expect(await hits(panel, hidden), hidden).toBe(0);

  await showWords(panel.page);
  expect(await countOf(panel.page, "政策")).toBe(3);
  expect(await countOf(panel.page, "目次")).toBe(2);
  expect(await countOf(panel.page, "印刷")).toBe(1);
  expect(await countOf(panel.page, "PDF")).toBe(1);
  const words = await listedWords(panel.page);
  for (const hidden of ["ダウンロード", "対象", "該当", "情報", "スクリーン", "リーダー", "補助", "テキスト", "気に入り"]) expect(words).not.toContain(hidden);
});

test("設定「非表示のテキストを含める」では、読み上げ専用の文字も数える", async ({ openPanel }) => {
  const { panel } = await openPanel("main-content.html");
  await panel.page.getByTestId("scope-all").check();
  await expect.poll(() => hits(panel, "政策")).toBe(3);
  await panel.page.getByTestId("open-settings").click();
  await panel.page.getByRole("checkbox", { name: /非表示のテキストを含める/ }).check();
  await panel.page.getByRole("button", { name: "閉じる" }).click();
  await expect.poll(() => hits(panel, "ダウンロード")).toBe(3);
  expect(await hits(panel, "PDF")).toBe(4);
  expect(await hits(panel, "発言者情報")).toBe(3);
  expect(await hits(panel, "補助")).toBe(1);
  expect(await hits(panel, "お気に入り")).toBe(1);

  await showWords(panel.page);
  expect(await countOf(panel.page, "ダウンロード")).toBe(3);
  expect(await countOf(panel.page, "PDF")).toBe(4);
  // 発言者情報 は 3 回出るので複合語になる
  expect(await countOf(panel.page, "発言者情報")).toBe(3);
  expect(await countOf(panel.page, "補助")).toBe(1);
});

test("本文で検索すると、本文の中のヒットだけをハイライトする", async ({ openPanel }) => {
  const { target, panel } = await openPanel("main-content.html");
  expect(await hits(panel, "政策")).toBe(2);
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["政策", "政策"]);
  const inSpeech = await target.evaluate(() =>
    [...(CSS.highlights.get("mojilytics-search") ?? [])].every((r) => document.getElementById("speech")!.contains((r as Range).startContainer)),
  );
  expect(inSpeech).toBe(true);
});

test("本文の単語をクリックすると、本文の中の出現だけをハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("main-content.html");
  await panel.locator('#tabpanel tr[data-key="政策"]').getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["政策", "政策"]);
  const inSpeech = await target.evaluate(() =>
    [...(CSS.highlights.get("mojilytics-search") ?? [])].every((r) => document.getElementById("speech")!.contains((r as Range).startContainer)),
  );
  expect(inSpeech).toBe(true);
});

test("「範囲を表示」で、本文として数えた文字に色を付ける。もう一度押すと消す。「分析」でも消える", async ({ openPanel }) => {
  const { target, panel } = await openPanel("main-content.html");
  const button = panel.page.getByTestId("show-main");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await highlighted(target, "mojilytics-main")).join("")).toContain("演説に先立ち");
  const painted = (await highlighted(target, "mojilytics-main")).join("");
  expect(painted).toContain("御清聴ありがとうございました。");
  for (const outside of ["目次", "森英介", "要旨", "Copyright", "023"]) expect(painted).not.toContain(outside);
  // 分類と検索のハイライトは、本文の色の上に出す
  expect(await target.evaluate(() => CSS.highlights.get("mojilytics-main")!.priority)).toBeLessThan(1);

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => highlighted(target, "mojilytics-main")).toEqual([]);

  await button.click();
  await expect.poll(async () => (await highlighted(target, "mojilytics-main")).length).toBeGreaterThan(0);
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("show-main")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => highlighted(target, "mojilytics-main")).toEqual([]);
});

test("本文らしい文章が見つからないページでは、ページ全体を数えてそう表示する", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  await expect(panel.page.getByTestId("scope-main")).toBeChecked();
  await expect(panel.page.getByTestId("main-not-found")).toHaveText("本文らしい文章が見つからなかったため、ページ全体を数えました。");
  await expect(panel.page.getByTestId("main-label")).toHaveCount(0);
  await expect(panel.page.getByTestId("show-main")).toHaveCount(0);
  expect(await panel.count("kanji")).toBe(2);
});

test("本文の外が変わっても知らせない。本文が変わったら知らせる", async ({ openPanel }) => {
  const { target, panel } = await openPanel("main-content.html");
  await waitUntilSettled(target);
  await target.evaluate(() => document.getElementById("side")!.insertAdjacentHTML("beforeend", "<p>新しい目次の項目を加えました。</p>"));
  await target.waitForTimeout(1500); // 変更の通知を待つ時間（1 秒）より長く待つ
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);
  await target.evaluate(() => document.getElementById("speech")!.insertAdjacentHTML("beforeend", "<br>追加の発言です。"));
  await expect(panel.page.getByTestId("changed")).toContainText("ページが変更されました");
});
