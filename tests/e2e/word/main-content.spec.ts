// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 17: 本文の自動検出と読み上げ専用の文字（spec 3.4）。
// フィクスチャー main-content.html は、国会会議録検索システムの発言のページの形（左に発言目次、右に発言の本文）をまねたもの。

import type { Page } from "@playwright/test";
import { test, expect, countOf, listedWords, waitUntilSettled } from "./fixtures";

/** ページに登録したハイライトの、Range の文字列の一覧 */
async function highlighted(target: Page, name: string): Promise<string[]> {
  return target.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}

const wordButton = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`).getByTestId("word");

test("既定の範囲は「本文」。発言の本文だけを数え、発言目次・ヘッダー・フッターは数えない", async ({ openPanel }) => {
  const { panel } = await openPanel("main-content.html");
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  await expect(panel.getByTestId("main-label")).toHaveText("（本文）");
  await expect(panel.getByTestId("show-main")).toBeVisible();
  await expect(panel.getByTestId("main-not-found")).toHaveCount(0);
  expect(await countOf(panel, "政策")).toBe(2); // 本文の外の段落（#last）の 1 回は数えない
  expect(await countOf(panel, "投資")).toBe(2);
  const words = await listedWords(panel);
  for (const outside of ["目次", "印刷", "森", "PDF", "会議", "Copyright", "要旨"]) expect(words).not.toContain(outside);
});

test("「すべて」では本文の外も数える。読み上げ専用の文字（切り抜き・1px の箱・字下げ・文字の大きさ 0）は数えない", async ({ openPanel }) => {
  const { panel } = await openPanel("main-content.html");
  await panel.getByTestId("scope-all").check();
  await expect(panel.getByTestId("main-label")).toHaveCount(0);
  await expect.poll(() => countOf(panel, "政策")).toBe(3);
  // 表示されている文字（親を font-size:0 にして子で戻したものを含む）
  expect(await countOf(panel, "目次")).toBe(2); // 見出し「発言目次」と、font-size:0 の親の中の「目次」
  expect(await countOf(panel, "印刷")).toBe(1);
  expect(await countOf(panel, "PDF")).toBe(1); // 表の見出しの 1 回だけ
  const words = await listedWords(panel);
  for (const hidden of ["ダウンロード", "対象", "該当", "情報", "スクリーン", "リーダー", "補助", "テキスト", "気に入り"]) expect(words).not.toContain(hidden);
});

test("設定「非表示のテキストを含める」では、読み上げ専用の文字も数える", async ({ openPanel }) => {
  const { panel } = await openPanel("main-content.html");
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => countOf(panel, "政策")).toBe(3);
  await panel.getByTestId("open-settings").click();
  await expect(panel.getByTestId("settings")).toContainText("非表示のテキストを含める");
  await panel.getByTestId("setting-includeHidden").check();
  await panel.getByTestId("close-settings").click();
  await expect.poll(() => countOf(panel, "ダウンロード")).toBe(3);
  expect(await countOf(panel, "PDF")).toBe(4);
  // 発言者情報 は 3 回出るので複合語になる
  expect(await countOf(panel, "発言者情報")).toBe(3);
  expect(await countOf(panel, "補助")).toBe(1);
});

test("本文の単語をクリックすると、本文の中の出現だけをハイライトする", async ({ openPanel }) => {
  const { target, panel } = await openPanel("main-content.html");
  await wordButton(panel, "政策").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["政策", "政策"]);
  const inSpeech = await target.evaluate(() =>
    [...(CSS.highlights.get("mojilytics-search") ?? [])].every((r) => document.getElementById("speech")!.contains((r as Range).startContainer)),
  );
  expect(inSpeech).toBe(true);
});

test("「範囲を表示」で、本文として数えた文字に色を付ける。もう一度押すと消す。再分析でも消える", async ({ openPanel }) => {
  const { target, panel } = await openPanel("main-content.html");
  const button = panel.getByTestId("show-main");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await highlighted(target, "mojilytics-main")).join("")).toContain("演説に先立ち");
  const painted = (await highlighted(target, "mojilytics-main")).join("");
  expect(painted).toContain("御清聴ありがとうございました。");
  for (const outside of ["目次", "森英介", "要旨", "Copyright", "023"]) expect(painted).not.toContain(outside);
  // 単語のハイライトは本文の色の上に出す
  expect(await target.evaluate(() => CSS.highlights.get("mojilytics-main")!.priority)).toBeLessThan(100);

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => highlighted(target, "mojilytics-main")).toEqual([]);

  await button.click();
  await expect.poll(async () => (await highlighted(target, "mojilytics-main")).length).toBeGreaterThan(0);
  await panel.getByTestId("analyze").click();
  await expect(panel.getByTestId("show-main")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => highlighted(target, "mojilytics-main")).toEqual([]);
});

test("本文らしい文章が見つからないページでは、ページ全体を数えてそう表示する", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  await expect(panel.getByTestId("main-not-found")).toHaveText("本文らしい文章が見つからなかったため、ページ全体を数えました。");
  await expect(panel.getByTestId("main-label")).toHaveCount(0);
  await expect(panel.getByTestId("show-main")).toHaveCount(0);
  expect(await countOf(panel, "Apple")).toBe(1);
});

test("本文の外が変わっても知らせない。本文が変わったら知らせる", async ({ openPanel }) => {
  const { target, panel } = await openPanel("main-content.html");
  await waitUntilSettled(target);
  await target.evaluate(() => document.getElementById("side")!.insertAdjacentHTML("beforeend", "<p>新しい目次の項目を加えました。</p>"));
  await target.waitForTimeout(1500); // 変更の通知を待つ時間（1 秒）より長く待つ
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  await target.evaluate(() => document.getElementById("speech")!.insertAdjacentHTML("beforeend", "<br>追加の発言です。"));
  await expect(panel.getByTestId("changed")).toContainText("ページが変更されました");
});
