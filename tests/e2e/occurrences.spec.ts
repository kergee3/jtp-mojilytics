// 出現のハイライト（spec 12.4・12.8）を Content Script のメッセージで確かめる。
// サイドパネルから単語の出現を付けるのは Phase 13 なので、ここでは Service Worker からポートをつないで直接送る。

import type { Page, Worker } from "@playwright/test";
import { test, expect } from "./fixtures";

type Msg = { type: string; [key: string]: unknown };

/** Service Worker から対象のタブに Content Script を注入し、ポートをつなぐ。受け取ったメッセージは globalThis に貯める */
async function connect(sw: Worker, url: string) {
  await sw.evaluate(async (u) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === u)!;
    await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ["content-scripts/content.js"] });
    const g = globalThis as unknown as { testPort: chrome.runtime.Port; testMsgs: unknown[] };
    g.testMsgs = [];
    g.testPort = chrome.tabs.connect(tab.id!, { name: "mojilytics" });
    g.testPort.onMessage.addListener((m) => g.testMsgs.push(m));
  }, url);
  const send = (msg: Msg) => sw.evaluate((m) => (globalThis as unknown as { testPort: chrome.runtime.Port }).testPort.postMessage(m), msg);
  const messages = () => sw.evaluate(() => (globalThis as unknown as { testMsgs: Msg[] }).testMsgs);
  /** type（と seq）が合うメッセージが届くまで待つ */
  const receive = async (type: string, seq?: number): Promise<Msg> => {
    let found: Msg | undefined;
    await expect.poll(async () => (found = (await messages()).find((m) => m.type === type && (seq === undefined || m.seq === seq)))).toBeDefined();
    return found!;
  };
  return { send, messages, receive };
}

/** ページ（メインワールド）から見たハイライトの Range の文字列 */
function highlighted(target: Page, name: string) {
  return target.evaluate((n) => [...(CSS.highlights.get(n) ?? [])].map((r) => (r as Range).toString()), name);
}

/** text の中の word の出現の位置 [start0, end0, …] */
function intervalsOf(text: string, word: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length)) out.push(i, i + word.length);
  return out;
}

test("分析の応答に抽出の番号とテキストを入れる。単語の出現は検索と同じハイライトで付け、検索と入れ替わる", async ({ context, origin, extensionId }) => {
  expect(extensionId).toBeTruthy(); // Service Worker が起動するまで待つ
  const url = `${origin}/search.html`;
  const target = await context.newPage();
  await target.goto(url);
  const sw = context.serviceWorkers()[0]!;
  const port = await connect(sw, url);

  await port.send({ type: "analyze", options: { includeRuby: false, includeHidden: false }, scope: "all" });
  const analysis = await port.receive("analysis");
  expect(analysis.extractionId).toBe(1);
  const text = analysis.text as string;
  // ブロックの境界に改行を入れたテキスト（spec 12.6）
  expect(text.startsWith("長崎と長崎\n葛飾の葛")).toBe(true);

  // 漢字分類のハイライト（出現とは別の系統）
  await port.send({ type: "highlight", seq: 1, requests: [{ id: "joyo", color: "#56b4e9" }] });
  await port.receive("highlighted", 1);
  const classBefore = await highlighted(target, "mojilytics-cls-joyo");
  expect(classBefore.length).toBeGreaterThan(0);

  // 単語の出現
  await port.send({ type: "highlightWord", extractionId: 1, intervals: intervalsOf(text, "長崎"), focus: 1, scroll: false, seq: 1 });
  expect(await port.receive("wordHighlighted", 1)).toMatchObject({ total: 3, truncated: false });
  expect(await highlighted(target, "mojilytics-search")).toEqual(["長崎", "長崎", "長崎"]);
  expect(await highlighted(target, "mojilytics-search-current")).toEqual(["長崎"]);

  // 検索で出現を付け替えると、単語の出現は消える。異体字の特別ハイライトは検索のヒットにだけ付く
  await port.send({ type: "search", query: "葛", options: { variants: true, jpVariants: false, kana: false, width: false, caseSensitive: false, regex: false }, seq: 2 });
  expect(await port.receive("searchResult", 2)).toMatchObject({ total: 2 });
  expect(await highlighted(target, "mojilytics-search")).toEqual(["葛", "葛\u{E0100}"]);
  expect((await highlighted(target, "mojilytics-search-aj1-rep")).length + (await highlighted(target, "mojilytics-search-aj1-variant")).length).toBe(2);

  // 前の出現（seq 1）の移動は無視し、今の出現（seq 2）の移動だけを受ける
  await port.send({ type: "focusOccurrence", index: 1, seq: 1 });
  // メッセージは順に処理されるので、次の要求の応答が届いたら、前の移動はもう処理されている
  await port.send({ type: "highlight", seq: 2, requests: [{ id: "joyo", color: "#56b4e9" }] });
  await port.receive("highlighted", 2);
  expect(await highlighted(target, "mojilytics-search-current")).toEqual(["葛"]);
  await port.send({ type: "focusOccurrence", index: 1, seq: 2 });
  await expect.poll(() => highlighted(target, "mojilytics-search-current")).toEqual(["葛\u{E0100}"]);

  // 単語の出現に戻すと、検索のヒットと異体字の特別ハイライトは消える
  await port.send({ type: "highlightWord", extractionId: 1, intervals: intervalsOf(text, "長崎"), focus: 0, scroll: false, seq: 3 });
  await port.receive("wordHighlighted", 3);
  expect(await highlighted(target, "mojilytics-search")).toEqual(["長崎", "長崎", "長崎"]);
  expect(await highlighted(target, "mojilytics-search-aj1-rep")).toEqual([]);
  expect(await highlighted(target, "mojilytics-search-aj1-variant")).toEqual([]);

  // 古い抽出の番号の要求は無視する（応答も返さない）
  await port.send({ type: "highlightWord", extractionId: 99, intervals: [0, 1], focus: 0, scroll: false, seq: 4 });
  await port.send({ type: "clearOccurrences" });
  await expect.poll(() => highlighted(target, "mojilytics-search")).toEqual([]);
  expect((await port.messages()).some((m) => m.type === "wordHighlighted" && m.seq === 4)).toBe(false);

  // 出現を消しても、漢字分類のハイライトは残る
  expect(await highlighted(target, "mojilytics-cls-joyo")).toEqual(classBefore);

  // 分析し直すと抽出の番号が増える
  await port.send({ type: "analyze", options: { includeRuby: false, includeHidden: false }, scope: "all" });
  await expect.poll(async () => (await port.messages()).filter((m) => m.type === "analysis").map((m) => m.extractionId)).toEqual([1, 2]);
});
