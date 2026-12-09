// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 13・18: 単語のタブ（spec 8 章・8.1・8.3）。複合語、複合語・用語の中の出現、用語辞書の編集・保存、「用語に登録」、辞書が残ること。

import type { Page } from "@playwright/test";
import { test, expect, countOf, listedWords, showWords } from "../fixtures";

async function highlighted(target: Page): Promise<string[]> {
  return target.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()));
}

const row = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`);

/** 解析をやり直したら印を付ける（「単語に分けています」の表示が出たら） */
async function watchReanalysis(panel: Page): Promise<void> {
  await panel.evaluate(() => {
    const w = window as unknown as { reanalyzed: boolean };
    w.reanalyzed = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="tokenizing"]')) w.reanalyzed = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
}
const reanalyzed = (panel: Page) => panel.evaluate(() => (window as unknown as { reanalyzed: boolean }).reanalyzed);

/** 設定から用語辞書の編集画面を開き、テキストを入れて保存し、一覧に戻る */
async function saveDictionary(panel: Page, text: string): Promise<void> {
  await panel.getByTestId("open-settings").click();
  await panel.getByTestId("edit-terms").click();
  await panel.getByTestId("term-text").fill(text);
  await panel.getByTestId("term-save").click();
  await expect(panel.getByTestId("term-editor")).toHaveCount(0);
  await panel.getByTestId("close-settings").click();
}

test("単語のタブ: 2 回以上出る複合語を 1 語として数え、範囲全体をハイライトする。「複合語・用語だけ」で絞り込む", async ({ openWords }) => {
  const { target, panel } = await openWords("word/terms.html");
  await expect(panel.getByRole("tab", { name: "単語" })).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator(".sub-summary")).toContainText("異なり語数");
  await expect(panel.locator(".words-table thead th")).toHaveText(["順位", "単語", "品詞", "言語", "回数", "割合"]);
  expect(await countOf(panel, "教育政策")).toBe(2);
  await expect(row(panel, "教育政策").locator(".pos")).toHaveText("複合語");
  // winkNLP は learning を動詞にするので、learning analytics は複合語にならない（辞書か「用語に登録」で数える）
  expect(await countOf(panel, "learning analytics")).toBe(0);
  // 複合語の中の 教育 は数えない（「教育の課題」の 1 回だけ）
  expect(await countOf(panel, "教育")).toBe(1);

  await row(panel, "教育政策").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育政策」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target)).toEqual(["教育政策", "教育政策"]);

  await panel.getByTestId("terms-only").check();
  await expect.poll(() => listedWords(panel)).toEqual(["教育政策"]);
  await panel.getByTestId("terms-only").uncheck();
  expect((await listedWords(panel)).length).toBeGreaterThan(2);
});

test("1 語の行を開くと、複合語・用語の中に出た回数と内訳を出す。内訳を押すと、その複合語をハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/terms.html");
  await row(panel, "教育").getByTestId("expand").click();
  const inside = panel.getByTestId("inside");
  await expect(inside).toContainText("複合語・用語の中に 2 回:");
  await expect(inside.getByTestId("inside-item")).toHaveText(["教育政策"]);
  await expect(inside.locator('.inside-item[data-key="教育政策"]')).toHaveAttribute("data-count", "2");
  await inside.getByTestId("inside-item").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育政策」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target)).toEqual(["教育政策", "教育政策"]);
  // 複合語をまとめないときは、中の出現を出さない
  await panel.getByTestId("auto-compounds").uncheck();
  expect(await countOf(panel, "教育")).toBe(3);
  await expect(row(panel, "教育").getByTestId("expand")).toHaveCount(0);
});

test("用語辞書を編集して保存すると、解析し直さずに単語を数え直す。辞書はパネルを開き直しても残る", async ({ openWords, context, extensionId }) => {
  const { target, panel } = await openWords("word/terms.html");
  await panel.getByTestId("tab-words").click();
  expect(await countOf(panel, "AI")).toBe(1);
  await watchReanalysis(panel);

  await panel.getByTestId("open-settings").click();
  await expect(panel.getByTestId("term-dict-count")).toHaveText("0 用語");
  await panel.getByTestId("edit-terms").click();
  await panel.getByTestId("term-text").fill("# 略語\nAI, artificial intelligence, 人工知能\nai\n");
  await expect(panel.getByTestId("term-count")).toHaveText("3 行・1 用語（表記 3）");
  await expect(panel.getByTestId("term-issues")).toContainText("3 行目: 「ai」は 2 行目にもあります");
  await panel.getByTestId("term-save").click();
  await expect(panel.getByTestId("term-dict-count")).toHaveText("1 用語");
  await panel.getByTestId("close-settings").click();

  await expect(row(panel, "AI").locator(".pos")).toHaveText("用語");
  expect(await countOf(panel, "AI")).toBe(3);
  expect(await reanalyzed(panel)).toBe(false);
  await row(panel, "AI").getByTestId("expand").click();
  await expect(panel.getByTestId("breakdown").locator("li")).toHaveCount(3);
  await row(panel, "AI").getByTestId("word").click();
  await expect.poll(() => highlighted(target)).toEqual(["AI", "Artificial intelligence", "人工知能"]);

  // 同じブラウザーでパネルを開き直しても、辞書は残る
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, target.url());
  const again = await context.newPage();
  await again.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await again.getByTestId("tab-words").click();
  await expect(again.locator('#tabpanel tr[data-key="AI"] .pos')).toHaveText("用語");
  await again.getByTestId("open-settings").click();
  await again.getByTestId("edit-terms").click();
  await expect(again.getByTestId("term-text")).toHaveValue("# 略語\nAI, artificial intelligence, 人工知能\nai\n");
  // 取り消すと保存しない
  await again.getByTestId("term-text").fill("");
  await again.getByTestId("term-cancel").click();
  await expect(again.getByTestId("term-dict-count")).toHaveText("1 用語");
});

test("「複合語を 1 語にする」の切り替えは保存し、パネルを開き直しても残る", async ({ openWords, context, extensionId }) => {
  const { target, panel } = await openWords("word/terms.html");
  await expect(panel.getByTestId("auto-compounds")).toBeChecked();
  await panel.getByTestId("auto-compounds").uncheck();
  expect(await countOf(panel, "教育政策")).toBe(0);
  // 「複合語・用語だけ」は、複合語・用語の行がないときは出さない
  await expect(panel.getByTestId("terms-only")).toHaveCount(0);

  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, target.url());
  const again = await context.newPage();
  await again.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await showWords(again);
  await expect(again.getByTestId("auto-compounds")).not.toBeChecked();
  expect(await countOf(again, "教育政策")).toBe(0);
  expect(await countOf(again, "教育")).toBe(3);
});

test("フレーズの行の「用語に登録」で辞書に足すと、単語のタブに用語として出る。複合語の行からも登録できる", async ({ openWords }) => {
  const { panel } = await openWords("word/terms.html");
  await panel.getByTestId("tab-phrases").click();
  await panel.getByTestId("phrase-2").check();
  await row(panel, "learning analytics").getByTestId("word").click();
  await panel.getByTestId("register-term").click();
  await expect(panel.getByTestId("register-status")).toHaveText("「learning analytics」を用語辞書に登録しました");
  // 登録した用語は 1 つの要素になるので、その 2 語のフレーズの行はなくなり、ハイライトも解除する
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  expect(await countOf(panel, "learning analytics")).toBe(0);

  await panel.getByTestId("tab-words").click();
  await expect(row(panel, "learning analytics").locator(".pos")).toHaveText("用語");
  expect(await countOf(panel, "learning analytics")).toBe(2);

  // 複合語の行（「用語に登録」を出す）と、1 語の行（出さない）
  await row(panel, "教育").getByTestId("word").click();
  await expect(panel.getByTestId("register-term")).toHaveCount(0);
  await row(panel, "教育政策").getByTestId("word").click();
  await panel.getByTestId("register-term").click();
  await expect(panel.getByTestId("register-status")).toHaveText("「教育政策」を用語辞書に登録しました");
  await expect(row(panel, "教育政策").locator(".pos")).toHaveText("用語");

  await panel.getByTestId("open-settings").click();
  await expect(panel.getByTestId("term-dict-count")).toHaveText("2 用語");
  await panel.getByTestId("edit-terms").click();
  await expect(panel.getByTestId("term-text")).toHaveValue("learning analytics\n教育政策\n");
});

test("「複合語を 1 語にする」をオフにすると、複合語をまとめない。単語のタブの共起語", async ({ openWords }) => {
  const { panel } = await openWords("word/terms.html");
  await panel.getByTestId("tab-words").click();
  // 共起語は、複合語・用語を 1 語として数える
  await row(panel, "教育政策").getByTestId("word").click();
  await panel.getByTestId("open-cooccur").click();
  await expect(panel.getByTestId("cooccur-heading")).toHaveText("「教育政策」と同じ文に出る語（「教育政策」を含む文 2）");
  await expect(panel.locator(".words-table thead th").nth(1)).toHaveText("単語");
  await expect.poll(() => listedWords(panel)).toEqual(["進める", "見直す"]);
  await row(panel, "進める").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育政策」と「進める」（同じ文 1）の出現（1 / 2 件）");
  await panel.getByTestId("cooccur-back").click();

  await panel.getByTestId("auto-compounds").uncheck();
  expect(await countOf(panel, "教育政策")).toBe(0);
  expect(await countOf(panel, "教育")).toBe(3);
});
