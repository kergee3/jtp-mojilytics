// wordlytics の統合で決めた動き（spec 12.2〜12.5・12.10）: タブ（最後に表示していたタブから始める。spec 18.2）、解析 Worker の起動、出現のハイライトの入れ替わり、
// 漢字分類のハイライトとの重ね表示、「分析」で戻すもの。

import type { Page } from "@playwright/test";
import { test, expect, showWords } from "../fixtures";

/** ページに登録したハイライトの、Range の文字列の一覧 */
async function highlighted(target: Page, name: string): Promise<string[]> {
  return target.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}

const wordButton = (panel: Page, key: string) => panel.locator(`#tabpanel tr[data-key="${key}"]`).getByTestId("word");

test("入れて初めて開いたときは単語のタブで、ワードクラウドを表示する（2.2.0 から。解析 Worker もすぐに起動する）", async ({
  context,
  extensionId,
  origin,
}) => {
  const [sw] = context.serviceWorkers();
  await sw!.evaluate(() => chrome.storage.local.remove("lastTab")); // fixtures.ts で文字種にしてあるのを消す
  const target = await context.newPage();
  await target.goto(`${origin}/word/basic.html`);
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, `${origin}/word/basic.html`);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await expect(panel.getByTestId("tab-words")).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByTestId("view-cloud")).toBeChecked();
  await expect(panel.getByTestId("cloud-svg")).toBeVisible({ timeout: 20_000 });
  await expect(panel.locator('[data-testid="cloud-word"][data-key="教育"]')).toBeVisible();
  expect(panel.workers()).toHaveLength(1);
  // 文字種のタブに切り替えると、次からは文字種のタブで始める
  await panel.getByTestId("tab-charTypes").click();
  await panel.reload();
  await expect(panel.getByTestId("tab-charTypes")).toHaveAttribute("aria-selected", "true");
});

test("文字種のタブから始めたとき（前の版から更新した人）は、解析 Worker は単語かフレーズのタブを初めて開いたときに起動し、その後は分析のたびに解析する", async ({
  context,
  extensionId,
  origin,
}) => {
  const target = await context.newPage();
  await target.goto(`${origin}/word/basic.html`);
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, `${origin}/word/basic.html`);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await expect(panel.getByTestId("total")).toBeVisible();
  await expect(panel.getByTestId("tab-charTypes")).toHaveAttribute("aria-selected", "true");
  // 文字のタブだけを使うあいだは起動しない
  await panel.getByTestId("tab-kanji").click();
  await panel.getByTestId("tab-search").click();
  expect(panel.workers()).toHaveLength(0);
  // 解析器の版は、起動する前でも設定に出す（ビルドのときに埋め込んだ値）。辞書の読み込みの時間は起動した後だけ
  await panel.getByTestId("open-settings").click();
  await expect(panel.getByTestId("about")).toContainText("@patdx/kuromoji 1.0.4");
  await expect(panel.getByTestId("about")).not.toContainText("辞書の読み込み");
  await panel.getByTestId("close-settings").click();

  await panel.getByTestId("tab-phrases").click();
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 20_000 });
  expect(panel.workers()).toHaveLength(1);
  await panel.getByTestId("open-settings").click();
  await expect(panel.getByTestId("about")).toContainText("辞書の読み込み");
  await panel.getByTestId("close-settings").click();

  // 文字のタブに戻っても止めず、分析し直すと単語も解析し直す
  await panel.getByTestId("tab-charTypes").click();
  await target.evaluate(() => document.querySelector("p")!.append("学校の教育。"));
  await panel.getByTestId("analyze").click();
  await expect(panel.getByTestId("total")).toBeVisible();
  expect(panel.workers()).toHaveLength(1);
  await panel.getByTestId("tab-words").click();
  await panel.getByTestId("view-list").check();
  await expect(panel.locator('#tabpanel tr[data-key="教育"]')).toHaveAttribute("data-count", "3");
});

test("パネルを開き直すと、最後に表示していたタブから始める。単語かフレーズのタブなら、解析 Worker を起動して単語に分ける", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.getByTestId("tab-phrases").click();
  await panel.reload();
  await expect(panel.getByTestId("tab-phrases")).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 20_000 });
  expect(panel.workers()).toHaveLength(1);

  // 文字のタブなら Worker を起動しない
  await panel.getByTestId("tab-kanji").click();
  await panel.reload();
  await expect(panel.getByTestId("tab-kanji")).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByTestId("total")).toBeVisible();
  expect(panel.workers()).toHaveLength(0);
});

test("単語の出現と検索の出現は入れ替わる。出現の行はその出現を始めたタブにだけ出し、漢字分類のハイライトとは重ねて表示する", async ({ openWords }) => {
  const { target, panel } = await openWords("word/basic.html");
  await wordButton(panel, "教育").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育」の出現（1 / 2 件）");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["教育", "教育"]);

  // 漢字分類のタブ: 単語の出現は残り、出現の行は出さない。分類のハイライトを重ねられる
  await panel.getByTestId("tab-kanji").click();
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await panel.locator('input[data-highlight-class="edu"]').check();
  await expect.poll(async () => (await highlighted(target, "mojilytics-cls-edu")).length).toBeGreaterThan(0);
  expect(await highlighted(target, "mojilytics-search")).toEqual(["教育", "教育"]);
  // ← → Esc は、出現の行のないタブでは単語の出現を動かさない
  await panel.locator("body").press("Escape");
  await panel.getByTestId("tab-words").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育」の出現（1 / 2 件）");

  // 検索で出現を付けると、単語の行の印と出現の行を消す
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("長崎");
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["長崎"]);
  await panel.getByTestId("tab-words").click();
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect(wordButton(panel, "教育")).not.toHaveAttribute("aria-current", "true");

  // 単語の行で出現を付けると、検索語を空にしてヒット一覧を消す。検索の出現を消しても、単語の出現は消さない
  await wordButton(panel, "教育").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual(["教育", "教育"]);
  await panel.getByTestId("tab-search").click();
  await expect(panel.getByTestId("search-input")).toHaveValue("");
  await expect(panel.getByTestId("search-count")).toHaveCount(0);
  await panel.waitForTimeout(600); // 検索語の入力を待つ時間（300 ms）より長く待つ
  expect(await highlighted(target, "mojilytics-search")).toEqual(["教育", "教育"]);
  // 漢字分類のハイライトは、どちらの出現の操作でも消えない
  expect((await highlighted(target, "mojilytics-cls-edu")).length).toBeGreaterThan(0);

  // 単語の出現の「解除」は、漢字分類のハイライトを消さない
  await panel.getByTestId("tab-words").click();
  await panel.getByTestId("pick-clear").click();
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
  expect((await highlighted(target, "mojilytics-cls-edu")).length).toBeGreaterThan(0);
});

test("「分析」は単語のハイライトと共起語の一覧を戻し、表示中のタブと一覧の絞り込みは戻さない", async ({ openWords }) => {
  const { target, panel } = await openWords("word/cooccur.html");
  await panel.getByTestId("lang-ja").check();
  await panel.getByTestId("filter").fill("政");
  await wordButton(panel, "政策").click();
  await panel.getByTestId("open-cooccur").click();
  await expect(panel.getByTestId("cooccur")).toBeVisible();

  await panel.getByTestId("analyze").click();
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByTestId("tab-words")).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByTestId("cooccur")).toHaveCount(0);
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
  await expect(panel.getByTestId("lang-ja")).toBeChecked();
  await expect(panel.getByTestId("filter")).toHaveValue("政");
});

test("5 つのタブは、パネルの最小の幅（320px）でも標準の大きさなら 1 行に収まり、「特大」では折り返して横にはみ出さない", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.setViewportSize({ width: 320, height: 700 });
  const tops = await panel.getByRole("tab").evaluateAll((tabs) => tabs.map((t) => Math.round(t.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await panel.getByTestId("open-settings").click();
  await panel.getByTestId("panel-size-xlarge").check();
  await panel.getByTestId("close-settings").click();
  await showWords(panel);
  const tabs = panel.getByRole("tablist");
  expect(await tabs.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await panel.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  for (const tab of await panel.getByRole("tab").all()) await expect(tab).toBeInViewport();
});
