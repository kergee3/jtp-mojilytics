// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 12: 共起語（spec 11 章）。開き方、ハイライト、並び順、一覧に戻る、コピー。
// フィクスチャー cooccur.html: 「政策」を含む文 4（#c は 1 つのブロック）、「推進」を含む文 4、両方を含む文 2（#c と #d は別のブロック）

import type { Page } from "@playwright/test";
import { test, expect, countOf, listedWords } from "../fixtures";

async function highlighted(target: Page): Promise<string[]> {
  return target.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()));
}

async function clipboard(panel: Page): Promise<string> {
  return (await panel.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");
}

const row = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`);

test("ハイライトしている語の「共起語」で一覧を出し、行をクリックすると両方の語の出現をハイライトする。「一覧に戻る」で対象の語のハイライトに戻る", async ({
  openWords,
}) => {
  const { target, panel } = await openWords("word/cooccur.html");
  // ハイライトしていないときは「共起語」ボタンはない
  await expect(panel.getByTestId("open-cooccur")).toHaveCount(0);
  await row(panel, "政策").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 4 件）");
  await panel.getByTestId("open-cooccur").click();

  const heading = panel.getByTestId("cooccur-heading");
  await expect(heading).toHaveText("「政策」と同じ文に出る語（「政策」を含む文 4）");
  await expect(heading).toBeFocused();
  await expect(panel.locator(".words-table thead th")).toHaveText(["順位", "単語", "品詞", "言語", "共起回数", "関連度"]);
  await expect.poll(() => listedWords(panel)).toEqual(["推進", "予算"]);
  expect(await countOf(panel, "推進")).toBe(2);
  await expect(row(panel, "推進")).toHaveAttribute("data-dice", "0.50");

  await row(panel, "推進").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」と「推進」（同じ文 2）の出現（1 / 4 件）");
  await expect.poll(() => highlighted(target)).toEqual(["政策", "推進", "政策", "推進"]);
  await expect(row(panel, "推進").getByTestId("word")).toHaveAttribute("aria-current", "true");
  await panel.keyboard.press("ArrowRight");
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」と「推進」（同じ文 2）の出現（2 / 4 件）");

  await panel.getByTestId("cooccur-back").click();
  await expect(panel.getByTestId("cooccur")).toHaveCount(0);
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 4 件）");
  await expect.poll(() => highlighted(target)).toEqual(["政策", "政策", "政策", "政策"]);
  await expect(row(panel, "政策").getByTestId("word")).toBeFocused();
});

test("関連度順では共起回数が 1 の語を出さない。コピーの列。タブを切り替えると元の一覧に戻る", async ({ openWords }) => {
  const { target, panel } = await openWords("word/cooccur.html");
  await row(panel, "政策").getByTestId("word").click();
  await panel.getByTestId("open-cooccur").click();
  await expect.poll(() => listedWords(panel)).toEqual(["推進", "予算"]);
  await panel.getByTestId("order-dice").check();
  await expect.poll(() => listedWords(panel)).toEqual(["推進"]);

  await panel.getByTestId("copy").click();
  const lines = (await clipboard(panel)).split("\n").map((l) => l.split("\t"));
  expect(lines).toEqual([
    ["順位", "語", "品詞", "言語", "共起回数", "関連度", "対象の語"],
    ["1", "推進", "名詞", "日本語", "2", "0.50", "政策"],
  ]);

  // 文字列の絞り込みは共起語の一覧だけのもの
  await panel.getByTestId("order-count").check();
  await panel.getByTestId("cooccur-filter").fill("予");
  await expect.poll(() => listedWords(panel)).toEqual(["予算"]);

  // 相手の語をハイライトしてからタブを切り替えると、元の一覧と対象の語のハイライトに戻る
  await row(panel, "予算").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」と「予算」（同じ文 1）の出現（1 / 2 件）");
  await panel.getByTestId("tab-phrases").click();
  await expect(panel.getByTestId("cooccur")).toHaveCount(0);
  await expect.poll(() => highlighted(target)).toHaveLength(4);
  // 出現の行は、その出現を始めた単語のタブにだけ出す（spec 12.4）
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect(panel.getByTestId("open-cooccur")).toHaveCount(0);
  await panel.getByTestId("tab-words").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 4 件）");
  await expect(panel.getByTestId("open-cooccur")).toBeVisible();
});

test("言語の絞り込みで対象の語が一覧から消えたら、共起語の一覧を閉じる", async ({ openWords }) => {
  const { panel } = await openWords("word/cooccur.html");
  await row(panel, "政策").getByTestId("word").click();
  await panel.getByTestId("open-cooccur").click();
  await expect(panel.getByTestId("cooccur")).toBeVisible();
  await panel.getByTestId("lang-en").check();
  await expect(panel.getByTestId("cooccur")).toHaveCount(0);
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
});
