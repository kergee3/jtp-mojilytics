// 選択部分の分析（spec 3.4・18 章）。

import type { Page } from "@playwright/test";
import { test, expect, type Panel } from "./fixtures";

/** ページの選択を、要素 id の子ノード（index 番目）と位置で作る。end の index に -1 を渡すと最後の子 */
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

async function useSelection(panel: Panel) {
  await panel.page.getByTestId("scope-selection").check();
  await expect(panel.page.getByTestId("scope-label")).toBeVisible();
}

test("選択部分だけを数える（ノードの途中から途中まで、タグをまたぐ範囲）", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  // 「あいうえお漢字カナ」の 3 文字目から、「港区」の 1 文字目まで
  await select(target, ["a", 0, 2], ["b", -1, 1]);
  await useSelection(panel);
  // うえお漢字カナ / 東京 / 都 / 港
  expect(await panel.total()).toBe(11);
  expect(await panel.count("kanji")).toBe(6);
  expect(await panel.count("hiragana")).toBe(3);
  expect(await panel.count("katakana")).toBe(2);

  // 「すべて」に戻すと、ページ全体を数える
  await expect(panel.page.getByTestId("selection-note")).toBeVisible(); // 選択の色でハイライトが見えにくいことの案内

  await panel.page.getByTestId("scope-all").check();
  await expect(panel.page.getByTestId("scope-label")).toHaveCount(0);
  await expect(panel.page.getByTestId("selection-note")).toHaveCount(0);
  await expect.poll(() => panel.total()).toBeGreaterThan(11);
});

test("選択部分の中でも、非表示・ルビ・script・入力欄は数えない。Shadow DOM の中身は数え、iframe の中身は数えない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await select(target, ["a", 0, 0], ["d", 0, 5]);
  await useSelection(panel);
  // あいうえお漢字カナ / 東京都港区 / 漢字（ルビは除く）/ 影の文字（Shadow DOM）/ 最後の段落
  expect(await panel.total()).toBe(25);
  expect(await panel.count("kanji")).toBe(16);
  expect(await panel.count("hiragana")).toBe(7);
});

test("選択部分が display:contents の要素の中にあっても数える", async ({ openPanel }) => {
  const { target, panel } = await openPanel("display-contents.html");
  await select(target, ["vis", 0, 0], ["vis", 0, 2]); // 可視
  await useSelection(panel);
  expect(await panel.total()).toBe(2);
  expect(await panel.count("kanji")).toBe(2);
});

test("選択部分の検索とハイライトは、その範囲の中だけで、位置も合う", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await select(target, ["a", 0, 5], ["a", 0, 9]); // 漢字カナ
  await useSelection(panel);
  expect(await panel.total()).toBe(4);
  await panel.page.getByTestId("tab-search").click();
  const input = panel.page.getByTestId("search-input");
  const count = panel.page.getByTestId("search-count");
  const highlighted = () =>
    target.evaluate(() => {
      const h = CSS.highlights.get("mojilytics-search");
      return h ? [...h].map((r) => (r as Range).toString()) : null;
    });
  await input.fill("カナ");
  await expect(count).toHaveText("1 / 1 件");
  expect(await highlighted()).toEqual(["カナ"]);
  // 範囲の外にある「漢字」（ルビの段落・最後の段落）は見つけない
  await input.fill("漢字");
  await expect(count).toHaveText("1 / 1 件");
  expect(await highlighted()).toEqual(["漢字"]);
});

test("選択がないときは案内し、「すべてを分析」でページ全体を数える", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await target.evaluate(() => getSelection()!.removeAllRanges());
  await panel.page.getByTestId("scope-selection").check();
  await expect(panel.page.getByTestId("idle")).toContainText("分析したい部分を選択してから");
  await panel.page.getByTestId("analyze-all").click();
  await expect(panel.page.getByTestId("scope-all")).toBeChecked();
  await expect(panel.page.getByTestId("total")).toBeVisible();
  await expect(panel.page.getByTestId("scope-label")).toHaveCount(0);
});

test("選択した部分に数える文字がなければ、そう知らせる", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  // 非表示の段落の中だけを選ぶ
  await target.evaluate(() => {
    const hidden = document.querySelector('p[style="display:none"]')!;
    getSelection()!.setBaseAndExtent(hidden.firstChild!, 0, hidden.firstChild!, 3);
  });
  await panel.page.getByTestId("scope-selection").check();
  await expect(panel.page.getByTestId("idle")).toContainText("選択した部分に数えられる文字がありません");
});

test("選択を解除しても通知しない。別の範囲を選ぶと通知し、選択がないときの「分析」は前回の範囲を数え直す", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await select(target, ["a", 0, 0], ["a", 0, 5]); // あいうえお
  await useSelection(panel);
  expect(await panel.total()).toBe(5);

  // 選択の解除（ページのクリックなど）では通知しない
  await target.evaluate(() => getSelection()!.removeAllRanges());
  await panel.page.waitForTimeout(800);
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);

  // 選択がないまま「分析」を押すと、前回の範囲を数え直す
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("scope-label")).toBeVisible();
  expect(await panel.total()).toBe(5);

  // 別の範囲を選ぶと通知する
  await select(target, ["d", 0, 0], ["d", 0, 5]);
  await expect(panel.page.getByTestId("changed")).toContainText("選択範囲が変わりました");
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);
  await expect.poll(() => panel.total()).toBe(5);
  expect(await panel.count("kanji")).toBe(4); // 最後の段落
});

test("同一オリジンの iframe の中の選択を数える", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await target.evaluate(() => {
    getSelection()!.removeAllRanges();
    const frame = document.getElementById("frame") as HTMLIFrameElement;
    const doc = frame.contentDocument!;
    const text = doc.getElementById("child")!.firstChild!;
    frame.focus();
    doc.getSelection()!.setBaseAndExtent(text, 0, text, 2); // 子供
  });
  await useSelection(panel);
  expect(await panel.total()).toBe(2);
  expect(await panel.count("kanji")).toBe(2);
});

test("Shadow DOM の中の選択を、その中の位置で数える", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await target.evaluate(() => {
    const text = document.getElementById("host")!.shadowRoot!.getElementById("shadow")!.firstChild!;
    getSelection()!.setBaseAndExtent(text, 2, text, 4); // 「影の文字」の「文字」
  });
  await useSelection(panel);
  expect(await panel.total()).toBe(2);
  expect(await panel.count("kanji")).toBe(2);
  expect(await panel.count("hiragana")).toBe(0);
});

test("分析する範囲を ← → で切り替えられる", async ({ openPanel }) => {
  const { target, panel } = await openPanel("selection.html");
  await select(target, ["a", 0, 0], ["a", 0, 5]);
  // 既定は本文（spec 3.5）
  const main = panel.page.getByRole("radio", { name: "本文" });
  await expect(panel.page.getByRole("radiogroup", { name: "分析する範囲" })).toBeVisible();
  await expect(main).toBeChecked();
  await main.focus();
  await panel.page.keyboard.press("ArrowLeft");
  await expect(panel.page.getByRole("radio", { name: "すべて" })).toBeChecked();
  await panel.page.keyboard.press("ArrowLeft"); // すべての前はなく、選択部分に回る（ラジオボタンの既定の動作）
  await expect(panel.page.getByRole("radio", { name: "選択部分" })).toBeChecked();
  await expect(panel.page.getByTestId("scope-label")).toBeVisible();
  expect(await panel.total()).toBe(5);
});
