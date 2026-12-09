// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。この中の「spec」は wordlytics の spec を指す（mojilytics の spec 12 章）。
// Phase 3・18: 抽出（ブロックの境界）、解析 Worker、頻度一覧（単語のタブ・絞り込み）、ページの変更の通知。

import { test, expect, listedWords, countOf, waitUntilSettled } from "../fixtures";

test("日英混在のページを単語に分け、見出し語にまとめて回数の多い順で表示する", async ({ openWords, origin }) => {
  const { panel } = await openWords("word/basic.html");
  await expect(panel.getByTestId("page-title")).toHaveAttribute("data-url", `${origin}/word/basic.html`);
  // basic.html: 教育が 2 回（見出しと本文）、learning（見出し語 learn）・analytics が 2 回ずつ
  expect(await countOf(panel, "教育")).toBe(2);
  expect(await countOf(panel, "learn")).toBe(2);
  expect(await countOf(panel, "analytics")).toBe(2);
  expect((await listedWords(panel)).slice(0, 3)).toEqual(["教育", "learn", "analytics"]);
  // 機能語（を・では・する）は既定で数えない
  expect(await countOf(panel, "を")).toBe(0);
  await expect(panel.getByTestId("distinct-words")).toContainText(String((await listedWords(panel)).length));
});

test("ページの説明だけを 1 行に収め、長ければ右端を「…」にする。説明の全体と URL はツールチップで見られる", async ({ openWords, origin }) => {
  const query = "?q=" + "annotate".repeat(40);
  const { target, panel } = await openWords(`word/basic.html${query}`);
  const title = "とても長いページの説明。".repeat(20);
  await target.evaluate((t) => (document.title = t), title);
  await panel.getByTestId("analyze").click();
  await expect(panel.getByTestId("page-title")).toHaveText(title);
  {
    const el = panel.getByTestId("page-title");
    await expect(el).toHaveAttribute("title", `${title}
${origin}/word/basic.html${query}`);
    const box = await el.evaluate((e) => {
      const s = getComputedStyle(e);
      return { height: e.clientHeight, line: parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.6, clipped: e.scrollWidth > e.clientWidth, ellipsis: s.textOverflow };
    });
    // 1 行の高さに収まり、はみ出した部分は「…」で切る
    expect(box.height).toBeLessThan(box.line * 1.5);
    expect(box.clipped).toBe(true);
    expect(box.ellipsis).toBe("ellipsis");
  }
});

test("単語: 活用・複数形と異体字をまとめ、行を開くと表記の内訳を表示する", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  // Schools（文頭の固有名詞の見直しで school）と、IVS の有無が違う「葛飾区」（2 回出るので複合語）。
  // 複合語の行の見出しは最も多い表記で、同じ回数ならページで先に出た表記（IVS 付き）
  expect(await countOf(panel, "school")).toBe(1);
  expect(await countOf(panel, "葛\u{E0100}飾区")).toBe(2);
  const row = panel.locator('#tabpanel tr[data-key="葛\u{E0100}飾区"]');
  await row.getByTestId("expand").click();
  await expect(row).toHaveAttribute("data-count", "2");
  const items = panel.getByTestId("breakdown").locator("li");
  await expect(items).toHaveCount(2);
  // どちらも 1 回なので、ページで先に出た表記（IVS 付き）が先
  expect(await items.evaluateAll((li) => li.map((l) => (l as HTMLElement).dataset.surface))).toEqual(["葛\u{E0100}飾区", "葛飾区"]);
  // 内訳が見出し語と同じ表記 1 つだけの行（教育）は開けない。場所取りで単語の位置は 葛飾区 の行とそろう
  const single = panel.locator('#tabpanel tr[data-key="教育"]');
  await expect(single.getByTestId("expand")).toHaveCount(0);
  await expect(single.getByTestId("expand-placeholder")).toBeHidden();
  const x = async (r: typeof row) => (await r.getByTestId("word").boundingBox())!.x;
  expect(await x(single)).toBeCloseTo(await x(row), 0);
});

test("ブロックの境界をまたいで 1 語にしない。インライン要素の境界では区切らない（spec 3.3）", async ({ openWords }) => {
  const { panel } = await openWords("word/blocks.html");
  // 単語のタブは見出し語なので、大文字・小文字を区別せずに確かめる（Save → save など）
  const words = (await listedWords(panel)).map((w) => w.toLowerCase());
  for (const w of ["Apple", "Banana", "東京", "大阪", "Cherry", "Grape", "Lemon", "Melon", "Save", "Cancel", "Home", "News"]) {
    expect(words, w).toContain(w.toLowerCase());
  }
  expect(words).not.toContain("applebanana");
  // 長<b>崎</b> は 1 語、<span>横</span>浜 も 1 語
  expect(words).toContain("長崎");
  expect(words).toContain("横浜");
});

test("ルビは既定で数えない（「漢字<rt>かんじ</rt>」は「漢字」の 1 語）", async ({ openWords }) => {
  const { panel } = await openWords("word/ruby.html");
  const words = await listedWords(panel);
  expect(words).toEqual(expect.arrayContaining(["漢字", "学習"]));
  expect(words.join(" ")).not.toMatch(/かんじ|がくしゅう/);
});

test("Shadow DOM（open・closed）と同一オリジンの iframe の中も数え、クロスオリジンの iframe は数えない", async ({ openWords }) => {
  const { panel } = await openWords("word/shadow-iframe.html");
  // 本文・open・closed・slot に割り当てた子・srcdoc の iframe の 5 つ
  expect(await countOf(panel, "政策")).toBe(5);
  expect(await countOf(panel, "learning")).toBe(0);
  // Shadow DOM のホストの子で、slot に割り当てていないテキストは描かれないので数えない（GitHub の <relative-time>）。
  // 数えると、画面の「ago」と描かれない「Dec」がつながって「agoDec」の 1 語になっていた
  expect(await countOf(panel, "ago")).toBe(2);
  expect(await countOf(panel, "hour")).toBe(2);
  const words = await listedWords(panel);
  expect(words.join(" ")).not.toMatch(/Dec|Nov/);
});

test("言語と文字列で絞り込む。タブを切り替えても絞り込みを保つ", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.getByTestId("lang-en").check();
  const en = await listedWords(panel);
  expect(en).toContain("learn");
  expect(en).not.toContain("教育");
  await panel.getByTestId("lang-all").check();
  await panel.getByTestId("filter").fill("ANAL");
  expect(await listedWords(panel)).toEqual(["analytics"]);
  await panel.getByTestId("tab-phrases").click();
  await panel.getByTestId("tab-words").click();
  await expect(panel.getByTestId("filter")).toHaveValue("ANAL");
  expect(await listedWords(panel)).toEqual(["analytics"]);
  await panel.getByTestId("filter").fill("該当なし");
  await expect(panel.getByTestId("no-rows")).toHaveText("絞り込みに一致する単語がありません。");
});

test("ページの文字が変わったら知らせ、「再分析」で数え直す", async ({ openWords }) => {
  const { target, panel } = await openWords("word/dynamic.html");
  expect(await countOf(panel, "文章")).toBe(1);
  await waitUntilSettled(target);
  await target.locator("#add").click();
  await expect(panel.getByTestId("changed")).toContainText("ページが変更されました");
  await panel.getByTestId("analyze").click();
  await expect.poll(() => countOf(panel, "文章")).toBe(2);
  await expect(panel.getByTestId("changed")).toHaveCount(0);
});

test("同じタブの中で別の画面に移ったら（SPA）知らせる", async ({ openWords }) => {
  const { target, panel } = await openWords("word/dynamic.html");
  await target.locator("#nav").click();
  await expect(panel.getByTestId("changed")).toContainText("別の画面に移りました");
});
