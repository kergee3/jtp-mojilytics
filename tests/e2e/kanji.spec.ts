import type { Page } from "@playwright/test";
import { test, expect, type Panel } from "./fixtures";

const NON_JOYO = "mojilytics-cls-nonJoyo";

/** 漢字分類タブの行の文字数 */
async function kanjiRow(panel: Panel, key: string, field: "count" | "unique" = "count") {
  const text = await panel.page.locator(`tr[data-kanji-row="${key}"] [data-field="${field}"]`).innerText();
  return Number(text.replace(/[^\d]/g, ""));
}

/** ページ（メインワールド）から見たハイライトの Range の文字列 */
function highlightedTexts(target: Page, name: string) {
  return target.evaluate((n) => {
    const h = CSS.highlights.get(n);
    return h ? [...h].map((r) => (r as Range).toString()) : null;
  }, name);
}

test("漢字分類の表（階層別・JIS 水準別・AJ1 異体字）", async ({ openPanel }) => {
  const { panel } = await openPanel("kanji.html");
  await panel.page.getByTestId("tab-kanji").click();
  // 一 区 飾 鷗 𠮷 葛󠄀 々
  await expect(panel.page.getByTestId("kanji-total")).toHaveText("7");
  expect(await kanjiRow(panel, "edu")).toBe(2); // 一 区
  expect(await kanjiRow(panel, "joyo")).toBe(2); // 飾 葛󠄀
  expect(await kanjiRow(panel, "jis12")).toBe(0);
  expect(await kanjiRow(panel, "jis34")).toBe(1); // 鷗
  expect(await kanjiRow(panel, "marks")).toBe(1); // 々
  expect(await kanjiRow(panel, "outside")).toBe(1); // 𠮷
  expect(await kanjiRow(panel, "jis1")).toBe(4);
  expect(await kanjiRow(panel, "jis3")).toBe(1);
  expect(await kanjiRow(panel, "jisNonKanji")).toBe(1); // 々
  expect(await kanjiRow(panel, "jis0")).toBe(1); // 𠮷
  expect(await kanjiRow(panel, "aj1-rep")).toBe(1); // 飾
  expect(await kanjiRow(panel, "aj1-variant")).toBe(1); // 葛󠄀
  expect(await kanjiRow(panel, "aj1-none")).toBe(5);

  // 学年別の内訳
  await panel.page.getByRole("button", { name: "学年別" }).click();
  expect(await kanjiRow(panel, "grade1")).toBe(1); // 一
  expect(await kanjiRow(panel, "grade3")).toBe(1); // 区

  // 行をクリックすると文字の一覧
  await panel.page.locator('tr[data-kanji-row="outside"]').click();
  await expect(panel.page.getByTestId("char-list")).toContainText("𠮷");
  await expect(panel.page.getByTestId("char-list")).not.toContainText("々");
  await panel.page.locator('tr[data-kanji-row="marks"]').click();
  await expect(panel.page.getByTestId("char-list")).toHaveText(/^々/);
});

test("文字種の行をクリックすると文字の一覧（コードポイント付き）を表示する", async ({ openPanel }) => {
  const { panel } = await openPanel("kanji.html");
  expect(await panel.count("other")).toBe(2);
  await panel.page.locator('tr[data-char-type="other"]').click();
  const list = panel.page.getByTestId("char-list");
  await expect(list).toContainText("α");
  await expect(list).toContainText("U+03B1");
});

test("常用外の漢字をハイライトし、解除できる。DOM は変更しない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("kanji.html");
  const before = await target.evaluate(() => document.body.innerHTML);
  await panel.page.getByTestId("tab-kanji").click();
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').check();
  // 鷗𠮷 は連続しているので 1 つの範囲。々（くり返し記号など）は常用外に含めない
  await expect(panel.page.getByTestId("highlight-result")).toContainText("1 箇所");
  expect(await highlightedTexts(target, NON_JOYO)).toEqual(["鷗𠮷"]);
  await panel.page.locator('input[data-highlight-class="marks"]').check();
  await expect.poll(() => highlightedTexts(target, "mojilytics-cls-marks")).toEqual(["々"]);
  await panel.page.locator('input[data-highlight-class="marks"]').uncheck();
  expect(await target.evaluate(() => document.body.innerHTML)).toBe(before);

  // 学年を指定した教育漢字
  await panel.page.locator('input[data-highlight-class="edu"]').check();
  await panel.page.getByLabel("学年").selectOption("3");
  await expect.poll(() => highlightedTexts(target, "mojilytics-cls-edu")).toEqual(["区"]);

  await panel.page.getByRole("button", { name: "ハイライト解除" }).click();
  await expect.poll(() => highlightedTexts(target, NON_JOYO)).toBeNull();
  expect(await highlightedTexts(target, "mojilytics-cls-edu")).toBeNull();
});

test("CSP でスタイルを禁止したページでも、通常の文字・Shadow DOM・iframe にハイライトの色が付く", async ({ openPanel }) => {
  const { target, panel } = await openPanel("csp-highlight.html");
  const plain = target.locator("#plain");
  const shadow = target.locator("#shadow"); // open Shadow DOM の中も locator で取れる
  const inner = target.frameLocator("#frame").locator("#inner");
  const shots = async () => [await plain.screenshot(), await shadow.screenshot(), await inner.screenshot()];

  const before = await shots();
  await panel.page.getByTestId("tab-kanji").click();
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').check();
  await expect(panel.page.getByTestId("highlight-result")).toContainText("3 箇所");
  const after = await shots();
  after.forEach((img, i) => expect(img.equals(before[i]!), `要素 ${i} の見た目が変わること`).toBe(false));

  await panel.page.getByRole("button", { name: "ハイライト解除" }).click();
  await expect.poll(() => highlightedTexts(target, NON_JOYO)).toBeNull();
  const cleared = await shots();
  cleared.forEach((img, i) => expect(img.equals(before[i]!), `要素 ${i} が元の見た目に戻ること`).toBe(true));
});

test("設定: 空白を総文字数に含める・ルビを含める", async ({ openPanel }) => {
  const { panel } = await openPanel("exclusions.html");
  expect(await panel.total()).toBe(7);
  await panel.page.getByTestId("open-settings").click();
  await panel.page.getByLabel("空白・改行・制御文字を総文字数に含める").check();
  await panel.page.getByLabel("ルビ（ふりがな）を含める").check();
  await panel.page.getByRole("button", { name: "閉じる" }).click();
  // ルビの かん（2）が増え、空白 1 文字も総文字数に入る: 7 + 2 + 1。
  // rp の ( ) はルビに対応したブラウザでは display:none なので、ルビを含めても数えない
  await expect.poll(() => panel.total()).toBe(10);
  expect(await panel.count("hiragana")).toBe(4);
  expect(await panel.count("space")).toBe(1);
});

test("URL をデコードして表示する", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html?q=%E6%97%A5%E6%9C%AC");
  await expect(panel.page.getByTestId("page-url")).toContainText("basic.html?q=日本");
});
