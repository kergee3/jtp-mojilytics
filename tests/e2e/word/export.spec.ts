// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 6: 一覧のコピー（TSV）と CSV 保存（spec 7 章）。

import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { test, expect, listedWords } from "../fixtures";

/** クリップボードの文字列（Windows では改行が \r\n になるので \n にそろえる） */
async function clipboard(panel: Page): Promise<string> {
  return (await panel.evaluate(() => navigator.clipboard.readText())).replaceAll("\r\n", "\n");
}

test("「コピー」で、表示中のタブの絞り込み後の行をタブ区切りでコピーする", async ({ openWords }) => {
  const { panel } = await openWords("word/highlight.html");
  await panel.getByTestId("lang-en").check();
  await panel.getByTestId("filter").fill("dog");
  await panel.getByTestId("copy").click();
  await expect(panel.getByTestId("toast")).toHaveText("1 行をコピーしました");
  // highlight.html の英語: dogs が 2 回、dog が 1 回
  const lines = (await clipboard(panel)).split("\n");
  expect(lines[0]).toBe("順位\t単語\t種類\t品詞\t言語\t回数\t割合\t表記の内訳\t複合語・用語の中の回数\t複合語・用語の中の内訳");
  expect(lines[1]).toMatch(/^1\tdog\t単語\t名詞\t英語\t3\t[\d.]+%\tdogs:2 dog:1\t0\t$/);
  // 結果の表示は 2 秒で消える
  await expect(panel.getByTestId("toast")).toHaveText("", { timeout: 4000 });

  // フレーズのタブでは、フレーズの列
  await panel.getByTestId("filter").fill("");
  await panel.getByTestId("tab-phrases").click();
  await panel.getByTestId("phrase-all").check();
  await panel.getByTestId("copy").click();
  const phrases = (await clipboard(panel)).split("\n");
  expect(phrases[0]).toBe("順位\tフレーズ\t見出し語の並び\t言語\t回数\t割合\t表記の内訳");
});

test("「CSV を保存」で、BOM 付き UTF-8 の CSV を保存する。表示していない行（500 行より後）も含める", async ({ openWords }) => {
  const { panel } = await openWords("word/many-words.html");
  const distinct = Number((await panel.getByTestId("distinct-words").textContent())!.replace(/,/g, ""));
  expect(distinct).toBeGreaterThan(500);
  expect(await listedWords(panel)).toHaveLength(500); // 一覧に出しているのは 500 行
  await expect(panel.getByTestId("more")).toBeVisible();

  const [download] = await Promise.all([panel.waitForEvent("download"), panel.getByTestId("save-csv").click()]);
  expect(download.suggestedFilename()).toMatch(/^mojilytics-127\.0\.0\.1-単語-\d{8}-\d{4}\.csv$/);
  const csv = await readFile((await download.path())!, "utf8");
  expect(csv.startsWith("﻿順位,単語,種類,品詞,言語,回数,割合,表記の内訳,複合語・用語の中の回数,複合語・用語の中の内訳\r\n")).toBe(true);
  expect(csv.trimEnd().split("\r\n")).toHaveLength(distinct + 1);
  await expect(panel.getByTestId("toast")).toHaveText(`${distinct.toLocaleString("ja-JP")} 行を CSV に保存しました`);

  // コピーもすべての行
  await panel.getByTestId("copy").click();
  expect((await clipboard(panel)).split("\n")).toHaveLength(distinct + 1);
});

test("行がないときはコピー・CSV のボタンを押せない", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.getByTestId("filter").fill("該当なし");
  await expect(panel.getByTestId("copy")).toBeDisabled();
  await expect(panel.getByTestId("save-csv")).toBeDisabled();
});

test("一覧を選んでコピーしても、言語は単語と別の列になる（表計算ソフトに貼り付けたとき）", async ({ openWords }) => {
  const { panel } = await openWords("word/highlight.html");
  await panel.getByTestId("tab-words").click();
  await panel.locator('#tabpanel tr[data-key="dog"]').getByTestId("expand").click();
  // 一覧の表を選んで Ctrl+C でコピーする
  await panel.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(".words-table tbody")!);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await panel.keyboard.press("Control+C");
  const lines = (await clipboard(panel)).split("\n").map((l) => l.split("\t").map((c) => c.trim()));
  const dog = lines.find((cells) => cells[1] === "dog");
  // 順位・単語・品詞・言語・回数・割合（開閉ボタンの ▸ は単語に付かない）
  expect(dog?.slice(1, 5)).toEqual(["dog", "名詞", "英", "3"]);
  const seisaku = lines.find((cells) => cells[1] === "政策");
  expect(seisaku?.slice(1, 5)).toEqual(["政策", "名詞", "日", "3"]);
});
