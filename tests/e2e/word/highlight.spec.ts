// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 4: 一覧の単語のクリックで出現をハイライトし、前後の出現へ移る（spec 6 章）。

import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";

/** ページに登録したハイライトの、Range の文字列の一覧 */
async function highlighted(target: Page, name: string): Promise<string[]> {
  return target.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}

/** 選んでいる出現（橙色）の Range の開始位置が、id の要素の中にあるか */
async function currentIn(target: Page, id: string): Promise<boolean> {
  return target.evaluate((i) => {
    const [r] = [...(CSS.highlights.get("mojilytics-search-current") ?? [])] as Range[];
    return !!r && !!document.getElementById(i)?.contains(r.startContainer);
  }, id);
}

const wordButton = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`).getByTestId("word");

test("単語をクリックすると全出現をハイライトし、最初の出現を選ぶ。もう一度クリックすると次の出現へ移る", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  await wordButton(panel, "政策").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 3 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["政策", "政策", "政策"]);
  expect(await currentIn(target, "first")).toBe(true);
  await expect(wordButton(panel, "政策")).toHaveAttribute("aria-current", "true");

  await wordButton(panel, "政策").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（2 / 3 件）");
  // ▶ で最後の出現へ。画面の外にあるのでスクロールする
  await panel.getByTestId("pick-next").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（3 / 3 件）");
  await expect.poll(() => currentIn(target, "far")).toBe(true);
  await expect.poll(() => target.evaluate(() => scrollY)).toBeGreaterThan(1000);
  // 最後の次は最初に戻る。◀ で最初から最後へ
  await panel.getByTestId("pick-next").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 3 件）");
  await panel.getByTestId("pick-prev").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（3 / 3 件）");
});

test("タグをまたぐ単語（長<b>崎</b>）も 1 つの出現としてハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  await wordButton(panel, "長崎").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["長崎", "長崎"]);
});

test("単語: 見出し語のすべての表記の出現をハイライトし、表記の内訳を選ぶとその表記だけにする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  await wordButton(panel, "dog").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「dog」の出現（1 / 3 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["dogs", "dog", "dogs"]);

  const row = panel.locator('#tabpanel tr[data-key="dog"]');
  await row.getByTestId("expand").click();
  await panel.getByTestId("breakdown").getByTestId("surface").filter({ hasText: /^dogs$/ }).click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「dogs」（単語 dog）の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["dogs", "dogs"]);
  await expect(wordButton(panel, "dog")).not.toHaveAttribute("aria-current", "true");
});

test("← → で前後の出現へ移り、Esc で解除する。解除するとハイライトを消し、ページの DOM は元のまま", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  const before = await target.evaluate(() => document.body.innerHTML);
  await wordButton(panel, "政策").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 3 件）");
  await panel.keyboard.press("ArrowRight");
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（2 / 3 件）");
  await panel.keyboard.press("ArrowLeft");
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 3 件）");
  expect(await target.evaluate(() => document.body.innerHTML)).toBe(before);
  await panel.keyboard.press("Escape");
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
  expect(await highlighted(target, "mojilytics-search-current")).toEqual([]);
  expect(await target.evaluate(() => document.body.innerHTML)).toBe(before);
});

test("「解除」ボタンでハイライトを消す。別の単語をクリックするとハイライトを替える", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  await wordButton(panel, "政策").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toHaveLength(3);
  await wordButton(panel, "教育").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育」の出現（1 / 1 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["教育"]);
  await panel.getByTestId("pick-clear").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
});

test("再分析すると解除する。言語の絞り込みでは同じ単語が残っていれば付け直し、行がなくなれば解除する", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  await wordButton(panel, "dog").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["dogs", "dog", "dogs"]);
  await panel.getByTestId("analyze").click();
  await expect(wordButton(panel, "dog")).toBeVisible();
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect(wordButton(panel, "dog")).not.toHaveAttribute("aria-current", "true");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);

  await wordButton(panel, "dog").click();
  await panel.getByTestId("lang-en").check();
  await expect(panel.getByTestId("pick-status")).toHaveText("「dog」の出現（1 / 3 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["dogs", "dog", "dogs"]);

  await panel.getByTestId("lang-ja").check();
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
});

test("サイドパネルを閉じるとハイライトを消す", async ({ openWords }) => {
  const { target, panel } = await openWords("word/highlight.html");
  await wordButton(panel, "政策").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toHaveLength(3);
  await panel.close();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
});

test("Shadow DOM（open・closed）と同一オリジンの iframe の中の出現もハイライトする", async ({ openWords }) => {
  const { target, panel } = await openWords("word/shadow-iframe.html");
  await wordButton(panel, "政策").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 5 件）");
  // 本文・open・closed の Shadow DOM・slot に割り当てた子の 4 つは最上位の文書に、iframe の 1 つはその iframe の文書に登録する
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["政策", "政策", "政策", "政策"]);
  const frame = target.frames().find((f) => f !== target.mainFrame() && f.url() === "about:srcdoc")!;
  expect(await frame.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()))).toEqual(["政策"]);
});

test("段落の途中のソースの改行は空白として扱い、ハイライトの位置は変わらない。pre の改行は改行のまま（spec 3.3）", async ({ openWords }) => {
  const { target, panel } = await openWords("word/source-breaks.html");
  // 改行の後の「Schools」は文の途中の語になり、文頭の固有名詞の見直し（spec 4.4.1）の手順 2 の対象にならない（spec 3.3）。
  // pre の改行の後の「Teachers」は、ブロックの最初の語なので今までどおり見直す
  const lemmas = await panel.locator("#tabpanel tbody tr[data-key]").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.key));
  expect(lemmas).toContain("Schools");
  expect(lemmas).not.toContain("school");
  expect(lemmas).toContain("teacher");
  // 改行を空白にしても、ハイライトの範囲は元の文字と合う
  await wordButton(panel, "Schools").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["Schools"]);
  await wordButton(panel, "Kyoto").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["Kyoto"]);
});

test("内側でスクロールする箱の中の、高い要素（1 つのテキストノード）の中の出現も、その文字が箱の中央に来るようにスクロールする", async ({ openWords }) => {
  const { target, panel } = await openWords("inner-scroll.html");
  /** 選んでいる出現の文字の縦の中央と、箱の見えている部分の縦の中央の差（px） */
  const offCenter = () =>
    target.evaluate(() => {
      const [r] = [...(CSS.highlights.get("mojilytics-search-current") ?? [])] as Range[];
      const box = document.getElementById("box")!;
      if (!r) return Infinity;
      const a = r.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return Math.abs(a.top + a.height / 2 - (b.top + box.clientTop + box.clientHeight / 2));
    });
  const boxTop = () => target.evaluate(() => document.getElementById("box")!.scrollTop);

  await wordButton(panel, "政策").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（1 / 2 件）");
  // 先頭の出現は箱の一番上にあるので、スクロールしない（要素の中央へは動かない）
  await expect.poll(boxTop).toBe(0);
  await panel.getByTestId("pick-next").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「政策」の出現（2 / 2 件）");
  await expect.poll(offCenter).toBeLessThan(15);
  expect(await target.evaluate(() => scrollY)).toBe(0);
  // 最初に戻ると、箱の一番上へ戻る
  await panel.getByTestId("pick-next").click();
  await expect.poll(boxTop).toBe(0);
});
