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
  // 一 区 飾 鷗 𠮷 葛󠄀 々 〻
  await expect(panel.page.getByTestId("kanji-total")).toHaveText("8");
  expect(await kanjiRow(panel, "edu")).toBe(2); // 一 区
  expect(await kanjiRow(panel, "joyo")).toBe(2); // 飾 葛󠄀
  expect(await kanjiRow(panel, "jis12")).toBe(0);
  expect(await kanjiRow(panel, "jis34")).toBe(1); // 鷗
  expect(await kanjiRow(panel, "marks")).toBe(2); // 々〻
  expect(await kanjiRow(panel, "outside")).toBe(1); // 𠮷
  expect(await kanjiRow(panel, "jis1")).toBe(4);
  expect(await kanjiRow(panel, "jis3")).toBe(1);
  expect(await kanjiRow(panel, "jisNonKanji")).toBe(2); // 々〻
  expect(await kanjiRow(panel, "jis0")).toBe(1); // 𠮷
  expect(await kanjiRow(panel, "aj1-rep")).toBe(1); // 飾
  expect(await kanjiRow(panel, "aj1-variant")).toBe(1); // 葛󠄀
  expect(await kanjiRow(panel, "aj1-none")).toBe(6);

  // 学年別の内訳
  await panel.page.getByRole("button", { name: "学年別" }).click();
  expect(await kanjiRow(panel, "grade1")).toBe(1); // 一
  expect(await kanjiRow(panel, "grade3")).toBe(1); // 区

  // 行をクリックすると文字の一覧
  await panel.page.locator('tr[data-kanji-row="outside"]').click();
  await expect(panel.page.getByTestId("char-list")).toContainText("𠮷");
  await expect(panel.page.getByTestId("char-list")).not.toContainText(/[々〻]/);
  await panel.page.getByRole("button", { name: "非漢字（繰返し記号等）" }).click();
  await expect(panel.page.getByTestId("char-list")).toContainText("々");
  await expect(panel.page.getByTestId("char-list")).toContainText("〻");
});

test("漢字分類の表は見出しをクリックすると折りたためる。既定は開いた状態", async ({ openPanel }) => {
  const { panel } = await openPanel("kanji.html");
  await panel.page.getByTestId("tab-kanji").click();
  const jis1 = panel.page.locator('tr[data-kanji-row="jis1"]');
  const edu = panel.page.locator('tr[data-kanji-row="edu"]');
  await expect(jis1).toBeVisible();
  await panel.page.getByText("JIS X 0213 水準別").click();
  await expect(jis1).toBeHidden();
  await expect(edu).toBeVisible(); // ほかの節は開いたまま
  await panel.page.getByText("JIS X 0213 水準別").click();
  await expect(jis1).toBeVisible();
});

test("文字の一覧を選んでコピーすると、1 行に「文字 回数」が並ぶ", async ({ openPanel }) => {
  const { panel } = await openPanel("kanji.html");
  await panel.page.getByTestId("tab-kanji").click();
  await panel.page.locator('tr[data-kanji-row="jis1"]').click(); // 一 区 飾 葛󠄀
  const copied = await panel.page.getByTestId("char-list").locator("ul").evaluate((ul) => {
    const sel = getSelection()!;
    sel.selectAllChildren(ul);
    return sel.toString();
  });
  const lines = copied.split("\n").filter((l) => l !== "");
  expect(lines).toHaveLength(4);
  expect(lines).toContain("一 1");
  for (const l of lines) expect(l).toMatch(/^\S+ \d+$/);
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
  // 鷗𠮷 は連続しているので 1 つの範囲。々〻 は常用外に含めない
  await expect(panel.page.getByTestId("highlight-result")).toContainText("1 箇所");
  expect(await highlightedTexts(target, NON_JOYO)).toEqual(["鷗𠮷"]);
  // 教育外は常用外の字も含み、々〻 は含めない。学年を指定すると、その学年より後に習う字も含める
  await panel.page.locator('input[data-highlight-class="nonEdu"]').check();
  await expect.poll(() => highlightedTexts(target, "mojilytics-cls-nonEdu")).toEqual(["飾鷗𠮷葛\u{E0100}"]);
  await panel.page.getByLabel("教育外の学年").selectOption("2");
  await expect.poll(() => highlightedTexts(target, "mojilytics-cls-nonEdu")).toEqual(["区飾鷗𠮷葛\u{E0100}"]);
  await panel.page.locator('input[data-highlight-class="nonEdu"]').uncheck();
  await panel.page.locator('input[data-highlight-class="jisOutside"]').check();
  await expect.poll(() => highlightedTexts(target, "mojilytics-cls-jisOutside")).toEqual(["𠮷"]);
  expect(await target.evaluate(() => document.body.innerHTML)).toBe(before);

  // 学年を指定した教育漢字
  await panel.page.locator('input[data-highlight-class="edu"]').check();
  await panel.page.getByLabel("教育漢字の学年").selectOption("3");
  await expect.poll(() => highlightedTexts(target, "mojilytics-cls-edu")).toEqual(["区"]);

  await panel.page.getByRole("button", { name: "ハイライト解除" }).click();
  await expect.poll(() => highlightedTexts(target, NON_JOYO)).toBeNull();
  expect(await highlightedTexts(target, "mojilytics-cls-edu")).toBeNull();
});

test("分類にチェックを入れると、その分類の最初の文字が見えていなければスクロールする", async ({ openPanel }) => {
  const { target, panel } = await openPanel("highlight-scroll.html");
  await panel.page.getByTestId("tab-kanji").click();
  const scrollY = () => target.evaluate(() => window.scrollY);

  // 常用外の最初の文字（3000px 下の 鷗）へスクロールする
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').check();
  await expect.poll(scrollY).toBeGreaterThan(1000);
  await expect(target.locator("#far")).toBeInViewport();

  // チェックを外してもスクロールしない
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').uncheck();
  await expect(panel.page.getByTestId("highlight-result")).toHaveCount(0);
  expect(await scrollY()).toBeGreaterThan(1000);

  // 学年を変えると、その学年の最初の文字へスクロールする
  await panel.page.locator('input[data-highlight-class="edu"]').check();
  await expect.poll(scrollY).toBeLessThan(1000);
  await panel.page.getByLabel("教育漢字の学年").selectOption("2");
  await expect.poll(scrollY).toBeGreaterThan(1000); // 遠
  await panel.page.getByLabel("教育漢字の学年").selectOption("1");
  await expect.poll(scrollY).toBeLessThan(1000); // 一

  // 最初の文字がもう見えていればスクロールしない
  await target.evaluate(() => window.scrollTo(0, 0));
  await panel.page.locator('input[data-highlight-class="jis1"]').check();
  await expect(panel.page.getByTestId("highlight-result")).toBeVisible();
  expect(await scrollY()).toBe(0);
});

/** 内側でスクロールする箱（inner-scroll.html の #box）の中で、ハイライト name の i 番目の文字の縦の中央と、箱の見えている部分の縦の中央の差（px） */
function offCenterInBox(target: Page, name: string, i = 0) {
  return target.evaluate(
    ([n, index]) => {
      const r = [...(CSS.highlights.get(n) ?? [])][index] as Range | undefined;
      if (!r) return Infinity;
      const box = document.getElementById("box")!;
      const a = r.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      return Math.abs(a.top + a.height / 2 - (b.top + box.clientTop + box.clientHeight / 2));
    },
    [name, i] as const,
  );
}

test("内側でスクロールする箱の中の、高い要素（1 つのテキストノード）の中の字も、その字が箱の中央に来るようにスクロールする（国会会議録の形）", async ({ openPanel }) => {
  const { target, panel } = await openPanel("inner-scroll.html");
  const boxTop = () => target.evaluate(() => document.getElementById("box")!.scrollTop);
  await panel.page.locator('tr[data-char-type="kanji"]').click();
  const chip = panel.page.locator('.char-list [data-char="策"]');

  // 一覧の字: 先頭の出現は箱の一番上にあるので、スクロールしない（要素の中央へは動かない）
  await chip.click();
  await expect(panel.page.getByTestId("pick-bar")).toContainText("「策」を検索中（1 / 2 件）");
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toEqual(["策", "策"]);
  await expect.poll(boxTop).toBe(0);
  // 次の出現（発言の後半）は、箱の中央に出す。文書はスクロールしない
  await chip.click();
  await expect(panel.page.getByTestId("pick-bar")).toContainText("（2 / 2 件）");
  await expect.poll(() => offCenterInBox(target, "mojilytics-search", 1)).toBeLessThan(15);
  expect(await target.evaluate(() => scrollY)).toBe(0);
  await chip.click(); // 最初に戻ると、箱の一番上へ戻る
  await expect.poll(boxTop).toBe(0);

  // 分類のハイライト: 箱の見えている部分の外にある最初の文字（鷺）へスクロールする
  await panel.page.getByTestId("tab-kanji").click();
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').check();
  await expect.poll(() => highlightedTexts(target, NON_JOYO)).toEqual(["鷺"]);
  await expect.poll(() => offCenterInBox(target, NON_JOYO)).toBeLessThan(15);

  // 箱の下に隠れた文字は、画面（ウィンドウ）の中にあっても見えていないので、スクロールする
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').uncheck();
  await expect(panel.page.getByTestId("highlight-result")).toHaveCount(0);
  const hidden = await target.evaluate(() => {
    const box = document.getElementById("box")!;
    box.scrollTop -= box.clientHeight / 2 + 40;
    const text = document.getElementById("speech")!.firstChild as Text;
    const r = document.createRange();
    r.setStart(text, text.data.indexOf("鷺"));
    r.setEnd(text, text.data.indexOf("鷺") + 1);
    const bottom = r.getBoundingClientRect().bottom;
    return { inWindow: bottom <= innerHeight, belowBox: bottom > box.getBoundingClientRect().bottom };
  });
  expect(hidden).toEqual({ inWindow: true, belowBox: true });
  await panel.page.locator('input[data-highlight-class="nonJoyo"]').check();
  await expect.poll(() => offCenterInBox(target, NON_JOYO)).toBeLessThan(15);
});

test("「再分析」ボタンで、ハイライト・学年・一覧から選んだ字・表の開閉を初めに戻す。タブはそのまま", async ({ openPanel }) => {
  const { target, panel } = await openPanel("kanji.html");
  const p = panel.page;
  await p.getByTestId("tab-kanji").click();
  await p.locator('input[data-highlight-class="nonJoyo"]').check();
  await p.getByLabel("教育漢字の学年").selectOption("3");
  await p.getByLabel("教育外の学年").selectOption("2");
  await expect.poll(() => highlightedTexts(target, NON_JOYO)).toEqual(["鷗𠮷"]);
  await p.getByText("JIS X 0213 水準別").click(); // 節を閉じる
  await p.locator('tr[data-kanji-row="outside"]').click(); // 行を開く
  await p.locator('.char-list [data-char="𠮷"]').click(); // 一覧から字を選んで検索
  await expect(p.getByTestId("pick-bar")).toBeVisible();
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toEqual(["𠮷"]);

  await p.getByTestId("analyze").click();
  await expect(p.getByTestId("tab-kanji")).toHaveAttribute("aria-selected", "true");
  await expect(p.locator('input[data-highlight-class="nonJoyo"]')).not.toBeChecked();
  await expect(p.getByLabel("教育漢字の学年")).toHaveValue("0");
  await expect(p.getByLabel("教育外の学年")).toHaveValue("0");
  await expect(p.locator('tr[data-kanji-row="jis1"]')).toBeVisible(); // 閉じた節が開いている
  await expect(p.getByTestId("char-list")).toHaveCount(0); // 開いた行が閉じている
  await expect(p.getByTestId("pick-bar")).toHaveCount(0);
  await expect.poll(() => highlightedTexts(target, NON_JOYO)).toBeNull();
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toBeNull();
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

test("URL をデコードしてツールチップに出す", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html?q=%E6%97%A5%E6%9C%AC");
  await expect(panel.page.getByTestId("page-title")).toHaveAttribute("data-url", /basic\.html\?q=日本$/);
  await expect(panel.page.getByTestId("page-title")).toHaveAttribute("title", /basic\.html\?q=日本$/);
});

test("テキストノードの数と処理時間は、総文字数の行のツールチップに出す", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  const timing = panel.page.getByTestId("timing");
  await expect(timing).toHaveAttribute("title", /^テキストノード [\d,]+・[\d,]+ ms$/);
  await expect(timing).not.toContainText("テキストノード");
  expect(Number(await timing.getAttribute("data-text-nodes"))).toBeGreaterThan(0);
});

test("ページの説明だけを 1 行に収め、長ければ右端を「…」にする。説明の全体と URL はツールチップで見られる", async ({ openPanel, origin }) => {
  const query = "?q=" + "annotate".repeat(40);
  const { target, panel } = await openPanel(`basic.html${query}`);
  const title = "とても長いページの説明。".repeat(20);
  await target.evaluate((t) => (document.title = t), title);
  await panel.page.getByTestId("analyze").click();
  await expect(panel.page.getByTestId("page-title")).toHaveText(title);
  await expect(panel.page.getByTestId("page-url")).toHaveCount(0); // URL の行は出さない
  {
    const el = panel.page.getByTestId("page-title");
    await expect(el).toHaveAttribute("title", `${title}\n${origin}/basic.html${query}`);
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

/** 要素がビューポートの中に見えているか */
function inViewport(target: Page, id: string) {
  return target.evaluate((i) => {
    const r = document.getElementById(i)!.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight;
  }, id);
}

test("文字の一覧のボックスをクリックすると、その字だけを検索して最初の出現へスクロールする。もう一度で次へ", async ({ openPanel }) => {
  const { target, panel } = await openPanel("char-pick.html");
  await panel.page.locator('tr[data-char-type="kanji"]').click();
  const chip = (g: string) => panel.page.locator(`.char-list [data-char="${g}"]`);

  await chip("鷺").click();
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toEqual(["鷺", "鷺"]);
  await expect.poll(() => inViewport(target, "first")).toBe(true);
  await expect(chip("鷺")).toHaveAttribute("aria-current", "true");
  await expect(panel.page.getByTestId("tab-charTypes")).toHaveAttribute("aria-selected", "true"); // タブは切り替えない

  await chip("鷺").click();
  await expect.poll(() => inViewport(target, "second")).toBe(true);
  await expect(panel.page.getByTestId("pick-bar")).toContainText("「鷺」を検索中（2 / 2 件）");
  await chip("鷺").click(); // 最後の次は最初に戻る
  await expect.poll(() => inViewport(target, "first")).toBe(true);

  // ◀ ▶ ボタンと ← → キーで前後へ移る
  await panel.page.getByTestId("pick-next").click();
  await expect(panel.page.getByTestId("pick-bar")).toContainText("（2 / 2 件）");
  await expect.poll(() => inViewport(target, "second")).toBe(true);
  await panel.page.getByTestId("pick-prev").click();
  await expect(panel.page.getByTestId("pick-bar")).toContainText("（1 / 2 件）");
  await expect.poll(() => inViewport(target, "first")).toBe(true);
  await panel.page.keyboard.press("ArrowLeft"); // 最初の前は最後
  await expect(panel.page.getByTestId("pick-bar")).toContainText("（2 / 2 件）");
  await panel.page.keyboard.press("ArrowRight");
  await expect(panel.page.getByTestId("pick-bar")).toContainText("（1 / 2 件）");

  // 解除ボタンで、印とハイライトを消す。Esc でも解除できる
  await panel.page.getByTestId("pick-clear").click();
  await expect(panel.page.getByTestId("pick-bar")).toHaveCount(0);
  await expect(chip("鷺")).not.toHaveAttribute("aria-current", "true");
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toBeNull();
  await chip("鷺").click();
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toEqual(["鷺", "鷺"]);
  await panel.page.keyboard.press("Escape");
  await expect(panel.page.getByTestId("pick-bar")).toHaveCount(0);
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toBeNull();

  // 完全一致: 「葛」は IVS 付きの「葛󠄀」にヒットしない（一覧の回数 1 と一致する）
  await chip("葛").click();
  await expect.poll(() => highlightedTexts(target, "mojilytics-search")).toEqual(["葛"]);
  await expect(chip("鷺")).not.toHaveAttribute("aria-current", "true");

  // 検索タブには、一覧で選んだ字で完全一致の検索をしていることを示す。検索語を変えると通常の検索に戻る
  await panel.page.getByTestId("tab-search").click();
  await expect(panel.page.getByTestId("search-input")).toHaveValue("葛");
  await expect(panel.page.getByTestId("exact-note")).toBeVisible();
  await panel.page.getByTestId("search-input").fill("葛飾");
  await expect(panel.page.getByTestId("exact-note")).toHaveCount(0);
});

test("文字の一覧はドラッグで選んでも検索せず、コピーできる", async ({ openPanel }) => {
  const { target, panel } = await openPanel("char-pick.html");
  await panel.page.locator('tr[data-char-type="kanji"]').click();
  const box = (await panel.page.locator('.char-list [data-char="目"]').boundingBox())!;
  await panel.page.mouse.move(box.x + 2, box.y + box.height / 2);
  await panel.page.mouse.down();
  await panel.page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 5 });
  await panel.page.mouse.up();
  expect(await panel.page.evaluate(() => getSelection()!.toString())).toBe("目 2");
  await panel.page.waitForTimeout(500);
  expect(await highlightedTexts(target, "mojilytics-search")).toBeNull();
  await expect(panel.page.locator('.char-list [aria-current="true"]')).toHaveCount(0);
});
