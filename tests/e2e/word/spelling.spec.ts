// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 10: 表記の統合（spec 8.4）。設定で一覧が変わること、まとめた行のハイライト、「ゆれ」の印、絞り込み、コピーの列。

import type { Page } from "@playwright/test";
import { test, expect, countOf, listedWords } from "../fixtures";

/** ページに登録したハイライトの、Range の文字列の一覧 */
async function highlighted(target: Page): Promise<string[]> {
  return target.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()));
}

/** クリップボードの文字列（Windows では改行が \r\n になるので \n にそろえる） */
async function clipboard(panel: Page): Promise<string> {
  return (await panel.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");
}

async function setSetting(panel: Page, key: string, on: boolean) {
  await panel.getByTestId("open-settings").click();
  await panel.getByTestId(`setting-${key}`).setChecked(on);
  await panel.getByTestId("close-settings").click();
}

const row = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`);

test("表記ゆれをまとめると、読み取り直さずに単語の行がまとまる。まとめた行をクリックすると、すべての表記の出現をハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/spelling.html");
  await panel.getByTestId("tab-words").click();
  expect(await countOf(panel, "子供")).toBe(2);
  expect(await countOf(panel, "子ども")).toBe(1);
  await expect(panel.getByTestId("merged-only")).toHaveCount(0);
  const timing = await panel.getByTestId("word-timing").getAttribute("title");

  await setSetting(panel, "mergeSpellingVariants", true);
  await expect.poll(() => countOf(panel, "子供")).toBe(3);
  expect(await countOf(panel, "子ども")).toBe(0);
  expect(await countOf(panel, "サーバー")).toBe(2);
  await expect(panel.getByTestId("word-timing")).toHaveAttribute("title", timing!);
  // まとめた行には「ゆれ」の印（CSS の生成内容）と説明
  const word = row(panel, "子供").getByTestId("word");
  await expect(word).toHaveClass(/merged/);
  expect(await word.evaluate((e) => getComputedStyle(e, "::after").content)).toBe('"ゆれ"');
  await expect(word).toHaveAccessibleDescription("表記ゆれをまとめた行（子供・子ども）");
  await expect(row(panel, "学校").getByTestId("word")).not.toHaveClass(/merged/);

  // ハイライトの件数は回数と同じ。タグをまたぐ サー<b>バー</b> も 1 つ
  await word.click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「子供」の出現（1 / 3 件）");
  await expect.poll(() => highlighted(target)).toEqual(["子ども", "子供", "子供"]);
  await row(panel, "サーバー").getByTestId("word").click();
  await expect.poll(() => highlighted(target)).toEqual(["サーバー", "サーバ"]);

  // オフに戻すと、ハイライトしていた語（サーバー）の行に付け直す
  await setSetting(panel, "mergeSpellingVariants", false);
  await expect.poll(() => countOf(panel, "子ども")).toBe(1);
  await expect(panel.getByTestId("pick-status")).toHaveText("「サーバー」の出現（1 / 1 件）");
});

test("「ゆれのある行だけ」で絞り込み、コピーに「まとめた見出し語」の列が入る。一覧を選んでコピーしても「ゆれ」の印は入らない", async ({ openWords }) => {
  const { panel } = await openWords("word/spelling.html");
  await panel.getByTestId("tab-words").click();
  await setSetting(panel, "mergeSpellingVariants", true);
  await panel.getByTestId("merged-only").check();
  await expect.poll(() => listedWords(panel)).toEqual(["子供", "サーバー"]);

  await panel.getByTestId("copy").click();
  const lines = (await clipboard(panel)).split("\n").map((l) => l.split("\t"));
  expect(lines[0]).toEqual(["順位", "単語", "種類", "品詞", "言語", "回数", "割合", "表記の内訳", "複合語・用語の中の回数", "複合語・用語の中の内訳", "まとめた見出し語"]);
  expect(lines[1]!.at(-1)).toBe("子供 子ども");

  // 一覧の表を選んで Ctrl+C でコピーしても、印は単語につながらない
  await panel.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(".words-table tbody")!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await panel.keyboard.press("Control+C");
  const copied = await clipboard(panel);
  expect(copied).not.toContain("ゆれ");
  expect(copied.split("\n").map((l) => l.split("\t")[1]?.trim())).toContain("子供");
});

test("異体字（IVS の有無）はいつもまとめ、表記の内訳を選ぶとその表記だけをハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/spelling.html");
  // 葛飾区 は 2 回出るので複合語になる。1 語の 葛飾 で確かめるため、複合語をまとめない
  await panel.getByTestId("auto-compounds").uncheck();
  await expect.poll(() => countOf(panel, "葛飾")).toBe(2);
  expect(await countOf(panel, "葛\u{E0100}飾")).toBe(0);
  // 表記ゆれをまとめる設定がオフでも「ゆれのある行だけ」は出さない（異体字は表記ゆれとして扱わない）
  await expect(panel.getByTestId("merged-only")).toHaveCount(0);
  await row(panel, "葛飾").getByTestId("expand").click();
  await expect(panel.getByTestId("breakdown").locator("li")).toHaveCount(2);
  await panel.getByTestId("breakdown").locator('li[data-surface="葛飾"]').getByTestId("surface").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「葛飾」（単語 葛飾）の出現（1 / 1 件）");
  await expect.poll(() => highlighted(target)).toEqual(["葛飾"]);
});
