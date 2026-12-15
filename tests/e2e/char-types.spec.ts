import { test, expect, waitUntilSettled } from "./fixtures";

test("文字種ごとの文字数を数える", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  // 漢字かなカナABC123。😀（<title> は数えない）
  expect(await panel.total()).toBe(14);
  expect(await panel.count("kanji")).toBe(2);
  expect(await panel.count("hiragana")).toBe(2);
  expect(await panel.count("katakana")).toBe(2);
  expect(await panel.count("latin")).toBe(3);
  expect(await panel.count("digit")).toBe(3);
  expect(await panel.count("symbol")).toBe(1);
  expect(await panel.count("emoji")).toBe(1);
  expect(await panel.count("other")).toBe(0);
});

test("除外する要素・非表示・ルビ・拡張機能の UI を数えない", async ({ openPanel }) => {
  const { panel } = await openPanel("exclusions.html");
  // 数えるのは 表示 / 見（visibility:visible で戻した子）/ 漢（ルビは除外）/ あ い / 図（SVG の text）
  expect(await panel.count("kanji")).toBe(5);
  expect(await panel.count("hiragana")).toBe(2);
  expect(await panel.count("katakana")).toBe(0);
  expect(await panel.total()).toBe(7);
  // 「あ い」の間の空白だけ。空白だけのテキストノードは数えない
  expect(await panel.space()).toBe(1);
});

test("display:contents の要素の中身を数える。中身を描かない要素の中と、表示されない slot の代替は数えない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("display-contents.html");
  // 可視 / 直接 / 入子 / 見 / 表 / 題（閉じた details の summary）/ 割（slot に割り当てた light DOM）/ 代（割り当てのない slot の代替）/ 属
  expect(await panel.count("kanji")).toBe(12);
  expect(await panel.count("hiragana")).toBe(0);
  expect(await panel.total()).toBe(12);

  // details を開くと、直下の文字（え）・段落（お）・display:contents の中（か）も数える
  await target.evaluate(() => ((document.getElementById("details") as HTMLDetailsElement).open = true));
  await panel.page.getByTestId("analyze").click();
  await expect.poll(() => panel.count("hiragana")).toBe(3);
  expect(await panel.total()).toBe(15);
});

test("open / closed の Shadow DOM とスロットの中身を数える", async ({ openPanel }) => {
  const { panel } = await openPanel("shadow.html");
  // 開く / 閉じる / 影 / 光（スロットに入る light DOM）/ 前・後（slot のない Shadow DOM の中）。
  // slot のないホストの子のテキスト（月・年）は描かれないので数えない（GitHub の <relative-time> の「Dec 3, 2026」）
  expect(await panel.count("kanji")).toBe(6);
  expect(await panel.count("hiragana")).toBe(3);
  expect(await panel.total()).toBe(9);
});

test("同一オリジンの iframe だけ数える", async ({ openPanel }) => {
  const { panel } = await openPanel("iframe.html");
  // 親 + srcdoc の 子供。クロスオリジンの iframe（basic.html）は数えない
  expect(await panel.count("kanji")).toBe(3);
  expect(await panel.total()).toBe(3);
});

test("ページが変更されたら通知し、「分析」で数え直す", async ({ openPanel }) => {
  const { target, panel } = await openPanel("basic.html");
  expect(await panel.total()).toBe(14);
  await waitUntilSettled(target); // 読み込み直後の変化は通知せずに数え直すので、その時間が過ぎてから変える
  await target.evaluate(() => (document.getElementById("dynamic")!.textContent = "追加"));
  await expect(panel.page.getByTestId("changed")).toBeVisible({ timeout: 5000 });
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("changed")).toBeHidden();
  await expect.poll(() => panel.total()).toBe(16);
  expect(await panel.count("kanji")).toBe(4);
});

test("数える文字が変わらない DOM の変更では通知しない", async ({ openPanel }) => {
  const { target, panel } = await openPanel("basic.html");
  expect(await panel.total()).toBe(14);
  // 読み込み直後のページの JS がするような変更: 同じ文字の要素への置き換え・空の要素や非表示の要素の追加
  await target.evaluate(() => {
    const p = document.querySelector("p")!;
    const div = document.createElement("div");
    div.textContent = p.textContent;
    p.replaceWith(div);
    document.body.append(document.createElement("div"));
    const hidden = document.createElement("div");
    hidden.style.display = "none";
    hidden.textContent = "非表示";
    document.body.append(hidden);
  });
  // 通知を待つ時間（1 秒）より長く待っても出ない
  await target.waitForTimeout(2000);
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);
  // その後に文字が変わったら通知する（監視は続いている）
  await waitUntilSettled(target);
  await target.evaluate(() => (document.getElementById("dynamic")!.textContent = "追加"));
  await expect(panel.page.getByTestId("changed")).toBeVisible({ timeout: 5000 });
});

test("読み込みの直後（3 秒以内）に入った文字は、通知せずに数え直す。ハイライトと検索も付け直す", async ({ openPanel }) => {
  const { target, panel } = await openPanel("late-content.html");
  // 広告の代わりの文字が load の 1 秒後に入る。その前に検索しておく
  await panel.page.getByTestId("tab-search").click();
  await panel.page.getByTestId("search-input").fill("漢字");
  await expect.poll(() => panel.total(), { timeout: 5000 }).toBe(6); // 漢字 + 広告漢字
  await expect(panel.page.getByTestId("search-count")).toHaveText("1 / 2 件");
  const highlighted = await target.evaluate(() => {
    const h = CSS.highlights.get("mojilytics-search");
    return h ? [...h].map((r) => (r as Range).toString()) : null;
  });
  expect(highlighted).toEqual(["漢字", "漢字"]);
  // 通知を待つ時間（1 秒）より長く待っても出ない
  await panel.page.waitForTimeout(1500);
  await expect(panel.page.getByTestId("changed")).toHaveCount(0);
});
