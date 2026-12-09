// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 5: 選択部分の分析（spec 3.4）、設定（spec 13 章）。

import type { Page } from "@playwright/test";
import { test, expect, listedWords, countOf, showWords } from "../fixtures";

/** ページの選択を、要素 id の子ノード（index 番目）と位置で作る（mojilytics の tests/e2e/selection.spec.ts から流用） */
async function select(target: Page, start: [string, number, number], end: [string, number, number]) {
  await target.evaluate(
    ([s, e]) => {
      const node = ([id, index]: [string, number, number]) => {
        const children = document.getElementById(id)!.childNodes;
        return children[index < 0 ? children.length + index : index]!;
      };
      getSelection()!.setBaseAndExtent(node(s), s[2], node(e), e[2]);
    },
    [start, end] as const,
  );
}

async function useSelection(panel: Page) {
  await panel.getByTestId("scope-selection").check();
  await expect(panel.getByTestId("scope-label")).toBeVisible();
}

test("選択部分だけを単語に分ける。選択の端が単語の途中なら、選んだ文字だけで分ける", async ({ openWords }) => {
  const { target, panel } = await openWords("word/selection.html");
  // 「教育政策を…」の 2 文字目（育）から、「東京と大阪の政策。」の「大阪」の 1 文字目（大）まで
  await select(target, ["a", 0, 1], ["b", 0, 4]);
  await useSelection(panel);
  const words = await listedWords(panel);
  expect(words).toEqual(expect.arrayContaining(["政策", "school", "learn", "analytics", "東京"]));
  expect(words).not.toContain("教育");
  expect(words).not.toContain("大阪");
  expect(await countOf(panel, "政策")).toBe(1);
  await expect(panel.getByTestId("selection-note")).toBeVisible();

  // 「すべて」に戻すと、ページ全体を数える（入力欄・visibility:hidden・ルビは数えない）
  await panel.getByTestId("scope-all").check();
  await expect(panel.getByTestId("scope-label")).toHaveCount(0);
  await expect.poll(() => countOf(panel, "政策")).toBe(3);
});

test("選択部分の単語をクリックすると、選択部分の中の出現だけをハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/selection.html");
  await select(target, ["b", 0, 0], ["d", 0, 6]);
  await useSelection(panel);
  await panel.locator('#tabpanel tr[data-key="政策"]').getByTestId("word").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 2 件）");
});

test("選択がないときは案内し、「すべてを分析」でページ全体を分析する", async ({ openWords }) => {
  const { panel } = await openWords("word/selection.html");
  await panel.getByTestId("scope-selection").check();
  await expect(panel.getByTestId("idle")).toContainText("ページで分析したい部分を選択してから");
  await panel.getByTestId("analyze-all").click();
  await expect(panel.getByTestId("total-words")).toBeVisible();
  await expect(panel.getByTestId("scope-all")).toBeChecked();
});

test("選択した部分に数える文字がないときは、そう表示する", async ({ openWords }) => {
  const { target, panel } = await openWords("word/selection.html");
  await select(target, ["hidden", 0, 0], ["hidden", 0, 3]);
  await panel.getByTestId("scope-selection").check();
  await expect(panel.getByTestId("idle")).toContainText("選択した部分に数えられる文字がありません");
});

test("分析した後に別の範囲を選ぶと知らせる。選択を解除しただけでは知らせない", async ({ openWords }) => {
  const { target, panel } = await openWords("word/selection.html");
  await select(target, ["a", 0, 0], ["a", 0, 4]);
  await useSelection(panel);
  await target.evaluate(() => getSelection()!.removeAllRanges());
  await target.waitForTimeout(600);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  await select(target, ["d", 0, 0], ["d", 0, 4]);
  await expect(panel.getByTestId("changed")).toContainText("選択範囲が変わりました");
});

test("設定: 機能語・数字を含めると、読み取り直さずに一覧が変わる。設定は保存される", async ({ openWords, context, extensionId }) => {
  const { panel } = await openWords("word/basic.html");
  expect(await countOf(panel, "を")).toBe(0);
  const timing = await panel.getByTestId("word-timing").getAttribute("title");
  await panel.getByTestId("open-settings").click();
  await panel.getByTestId("setting-includeFunction").check();
  await panel.getByTestId("close-settings").click();
  await expect.poll(() => countOf(panel, "を")).toBe(1);
  await expect(panel.getByTestId("distinct-words")).not.toContainText("機能語");
  // 読み取り直していない（抽出・解析の時間の表示が同じ）
  await expect(panel.getByTestId("word-timing")).toHaveAttribute("title", timing!);
  expect(await panel.evaluate(async () => ((await chrome.storage.sync.get("settings")).settings as { includeFunction: boolean }).includeFunction)).toBe(true);

  // 開き直しても設定が残る
  const again = await context.newPage();
  await again.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${new URL(panel.url()).searchParams.get("tabId")}`);
  await showWords(again);
  expect(await countOf(again, "を")).toBe(1);
});

test("設定: ルビを含めると読み取り直し、ルビは親の語とつながらない", async ({ openWords }) => {
  const { panel } = await openWords("word/ruby.html");
  await panel.getByTestId("open-settings").click();
  await panel.getByTestId("setting-includeRuby").check();
  await panel.getByTestId("close-settings").click();
  await expect.poll(async () => (await listedWords(panel)).join(" ")).toMatch(/かんじ|がくしゅう/);
  const words = await listedWords(panel);
  expect(words).toContain("漢字");
  expect(words).not.toContain("漢字かんじ");
});

test("設定: 文字の大きさ。このデータについてに解析器の版を表示する", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.getByTestId("open-settings").click();
  await expect(panel.getByTestId("about")).toContainText("@patdx/kuromoji 1.0.4");
  await expect(panel.getByTestId("about")).toContainText("wink-eng-lite-web-model");
  await panel.getByTestId("panel-size-large").check();
  await expect.poll(() => panel.evaluate(() => document.documentElement.style.zoom)).toBe("1.3225");
});
