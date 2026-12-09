// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 11・18: フレーズ（spec 10 章。もとの N-gram）。タブ、語数の切り替え、ハイライト、表記の内訳、コピー、選択部分。
// フィクスチャー ngram.html: 教育政策 は 3 回出るので複合語（1 つの要素）になる

import type { Page } from "@playwright/test";
import { test, expect, countOf, listedWords } from "../fixtures";

async function highlighted(target: Page): Promise<string[]> {
  return target.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()));
}

async function clipboard(panel: Page): Promise<string> {
  return (await panel.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");
}

const row = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`);

test("フレーズのタブに、続けて出る 3 語の並びを回数の順に出す。複合語の途中から始まる並びは数えない", async ({ openWords }) => {
  const { target, panel } = await openWords("word/ngram.html");
  const words = await panel.getByTestId("total-words").textContent();
  await panel.getByTestId("tab-phrases").click();
  await expect(panel.getByRole("tab", { name: "フレーズ" })).toHaveAttribute("aria-selected", "true");
  // 既定は 3 語・2 回以上。「教育政策の推進」の中の「政策の推進」は数えない（教育政策 は 1 つの要素）
  await expect(panel.getByTestId("phrase-3")).toBeChecked();
  await expect.poll(() => listedWords(panel)).toEqual(["政策の推進"]);
  expect(await countOf(panel, "政策の推進")).toBe(2);
  // ヘッダーの延べ語数は単語の数のまま。異なり数はフレーズの数
  await expect(panel.getByTestId("total-words")).toHaveText(words!);
  await expect(panel.locator(".sub-summary")).toContainText("異なりフレーズ数 1");
  await expect(panel.locator(".words-table thead th")).toHaveText(["順位", "フレーズ", "言語", "回数", "割合"]);

  await row(panel, "政策の推進").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策の推進」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target)).toEqual(["政策の推進", "政策の推進"]);

  // 1 回のものも表示すると、複合語を 1 つの要素にした並び（教育政策を進める）も出る
  await panel.getByTestId("phrase-all").check();
  await expect.poll(() => listedWords(panel)).toContain("教育政策を進める");
  await row(panel, "教育政策を進める").getByTestId("word").click();
  // タグをまたぐ並び（教<b>育</b>政策を進める）も 1 つとしてハイライトする
  await expect.poll(() => highlighted(target)).toEqual(["教育政策を進める"]);
});

test("2 語に切り替える。表記の内訳を選ぶと、その表記の出現だけをハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/ngram.html");
  await panel.getByTestId("tab-phrases").click();
  await row(panel, "政策の推進").getByTestId("word").click();
  await panel.getByTestId("phrase-2").check();
  // 語数を変えると同じ行はないので、ハイライトを解除する
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  // 2 語では「教育政策」（名詞だけ）も「政策の」（末尾が機能語）も数えない
  await expect.poll(() => listedWords(panel)).toEqual(["learning analytics"]);

  // learning analytics と Learning analytics（i 要素をまたぐ）は、見出し語の並びが同じなので 1 行
  const r = row(panel, "learning analytics");
  await r.getByTestId("expand").click();
  const items = panel.getByTestId("breakdown").locator("li");
  await expect(items).toHaveCount(2);
  await panel.getByTestId("breakdown").locator('li[data-surface="Learning analytics"]').getByTestId("surface").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「Learning analytics」（フレーズ learning analytics）の出現（1 / 1 件）");
  await expect.poll(() => highlighted(target)).toEqual(["Learning analytics"]);
});

test("「複合語を 1 語にする」をオフにしても、フレーズは変わらない", async ({ openWords }) => {
  const { panel } = await openWords("word/ngram.html");
  await panel.getByTestId("auto-compounds").uncheck();
  expect(await countOf(panel, "教育政策")).toBe(0);
  await panel.getByTestId("tab-phrases").click();
  await expect.poll(() => listedWords(panel)).toEqual(["政策の推進"]);
  expect(await countOf(panel, "政策の推進")).toBe(2);
});

test("コピーの列と、選択部分のフレーズ", async ({ openWords }) => {
  const { target, panel } = await openWords("word/ngram.html");
  await panel.getByTestId("tab-phrases").click();
  await panel.getByTestId("copy").click();
  const lines = (await clipboard(panel)).split("\n").map((l) => l.split("\t"));
  expect(lines[0]).toEqual(["順位", "フレーズ", "見出し語の並び", "言語", "回数", "割合", "表記の内訳"]);
  expect(lines[1]!.slice(0, 5)).toEqual(["1", "政策の推進", "政策 の 推進", "日本語", "2"]);

  // 「教育政策を見直す。教育政策の推進。」だけを選んで分析する
  await target.evaluate(() => getSelection()!.selectAllChildren(document.getElementById("b")!));
  await panel.getByTestId("scope-selection").check();
  await expect(panel.getByTestId("scope-label")).toBeVisible();
  // 選んだ範囲では 教育政策 は 2 回なので複合語になり、「政策の推進」は数えない
  await panel.getByTestId("phrase-all").check();
  await expect.poll(() => listedWords(panel)).toEqual(["教育政策を見直す", "教育政策の推進"]);
});

test("最後が動詞のフレーズは、見出しを見出し語にし（影響を受ける）、ハイライトは後ろの助動詞まで含める（影響を受けた）", async ({ openWords }) => {
  const { target, panel } = await openWords("word/phrases.html");
  await panel.getByTestId("tab-phrases").click();
  await expect.poll(() => listedWords(panel)).toEqual(["影響を受ける"]);
  await row(panel, "影響を受ける").getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「影響を受ける」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target)).toEqual(["影響を受けた", "影響を受ける"]);
  await row(panel, "影響を受ける").getByTestId("expand").click();
  await expect(panel.getByTestId("breakdown").locator("li")).toHaveCount(2);
  await panel.getByTestId("breakdown").locator('li[data-surface="影響を受けた"]').getByTestId("surface").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「影響を受けた」（フレーズ 影響を受ける）の出現（1 / 1 件）");
  await expect.poll(() => highlighted(target)).toEqual(["影響を受けた"]);
});
