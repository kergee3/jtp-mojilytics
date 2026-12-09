// キーボード操作とスクリーンリーダー向けの情報（Phase 7）、「このデータについて」。
// 単語・フレーズのタブの分は、2.0.0 で wordlytics の a11y.spec.ts から移した（後半）。

import { test, expect } from "./fixtures";

test("表の行をキーボードで開閉できる", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  const toggle = panel.page.locator('tr[data-char-type="kanji"] .row-toggle');
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await panel.page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel.page.getByTestId("char-list")).toBeVisible();
  await panel.page.keyboard.press("Space");
  await expect(panel.page.getByTestId("char-list")).toHaveCount(0);
});

test("ヒット一覧はリストボックスとして ↑ ↓ で選べる", async ({ openPanel }) => {
  const { panel } = await openPanel("search.html");
  const page = panel.page;
  await page.getByTestId("tab-search").click();
  await page.getByRole("searchbox", { name: "ページ内を検索" }).fill("長崎");
  const count = page.getByTestId("search-count");
  await expect(count).toHaveText("1 / 3 件");
  await expect(count).toHaveAttribute("role", "status");

  const list = page.getByRole("listbox", { name: "ヒット一覧" });
  await list.focus();
  await page.keyboard.press("ArrowDown");
  await expect(count).toHaveText("2 / 3 件");
  await expect(list).toHaveAttribute("aria-activedescendant", "hit-1");
  await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(count).toHaveText("3 / 3 件");
  await page.keyboard.press("Home");
  await expect(count).toHaveText("1 / 3 件");
});

test("候補カードは、コピーされる内容を読み上げ用の名前に持つ", async ({ openPanel }) => {
  const { panel } = await openPanel("variants.html");
  await panel.page.getByTestId("tab-search").click();
  await panel.page.getByTestId("search-input").fill("葛");
  await expect(panel.page.getByRole("button", { name: /^異体字 U\+845B U\+E0100、CID 1481/ })).toBeVisible();
  await expect(panel.page.getByRole("group", { name: "「葛」の字形の候補" })).toBeVisible();
});

test("設定の「このデータについて」に版を表示し、ライセンス表記を開ける", async ({ openPanel, extensionId }) => {
  const { panel } = await openPanel("basic.html");
  await panel.page.getByTestId("open-settings").click();
  const about = panel.page.getByTestId("about");
  await expect(about).toContainText("IVD 2026-08-03");
  await expect(about).toContainText("Unicode 18.0.0");
  await expect(about).toContainText("教育漢字 1,026");
  // ライセンス表記のページを開ける（日本語が化けずに表示される）
  const [notices] = await Promise.all([panel.page.context().waitForEvent("page"), about.getByRole("button", { name: "データ・ソフトウェア・辞書のライセンス表記" }).click()]);
  await expect(notices).toHaveURL(new RegExp(`chrome-extension://${extensionId}/licenses.html#notices$`));
  await expect(notices.getByRole("heading", { name: "mojilytics のライセンス表記" })).toBeVisible();
  await expect(notices.locator("#notices")).toContainText("文字データは、次の資料から");
  await expect(notices.locator("#notices table").first()).toContainText("Ideographic Variation Database");
  // 単語の解析器と辞書（spec 12 章）、異体字の対応表（Unihan から作ったもの）の Unicode License v3
  await expect(notices.locator("#notices")).toContainText("@patdx/kuromoji");
  await expect(notices.locator("#notices")).toContainText("Nara Institute of Science");
  await expect(notices.locator("#notices")).toContainText("UNICODE LICENSE V3");
  await expect(notices.locator("#texts")).toContainText("Apache License");
  await expect(notices.locator("#texts")).toContainText("GRAYPE Systems");
  await expect(notices.locator("#license p").nth(1)).toHaveText("Copyright (c) 2026 kergee");
});

test("設定でサイドパネルの文字の大きさを変えられる（標準・大・特大）", async ({ openPanel }) => {
  const { panel } = await openPanel("basic.html");
  const page = panel.page;
  const zoom = () => page.evaluate(() => document.documentElement.style.zoom);
  const totalHeight = async () => (await page.getByTestId("total").boundingBox())!.height;
  await expect.poll(zoom).toBe("1.15");
  const normal = await totalHeight();

  await page.getByTestId("open-settings").click();
  await page.getByLabel("特大（二回り大きい）").check();
  await expect.poll(zoom).toBe("1.495"); // 標準（115%）の 130%
  await page.getByLabel("大（一回り大きい）").check();
  await expect.poll(zoom).toBe("1.3225"); // 標準の 115%
  await page.getByRole("button", { name: "閉じる" }).click();
  expect(await totalHeight()).toBeGreaterThan(normal * 1.1);

  // 開き直しても保たれる
  await page.reload();
  await expect.poll(zoom).toBe("1.3225");
  await page.getByTestId("open-settings").click();
  await page.getByLabel("標準").check();
  await expect.poll(zoom).toBe("1.15");
});

// 単語・フレーズのタブ（wordlytics の Phase 7・16 で加えたもの）。タブのキー操作は 5 つのタブを通して確かめる

test("タブ（文字種｜漢字分類｜単語｜フレーズ｜検索）を ← → Home End で切り替えられる", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  const charTypes = panel.getByRole("tab", { name: "文字種" });
  const words = panel.getByRole("tab", { name: "単語" });
  const phrases = panel.getByRole("tab", { name: "フレーズ" });
  const search = panel.getByRole("tab", { name: "検索" });
  await expect(panel.getByRole("tablist", { name: "分析の種類" }).getByRole("tab")).toHaveText(["文字種", "漢字分類", "単語", "フレーズ", "検索"]);
  await expect(words).toHaveAttribute("aria-selected", "true");
  await words.focus();
  await panel.keyboard.press("ArrowRight");
  await expect(phrases).toHaveAttribute("aria-selected", "true");
  await expect(phrases).toBeFocused();
  await expect(panel.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "tab-phrases");
  // タブの領域の名前は、選んでいるタブの名前（読み上げで、どのタブの中にいるかがわかる）
  await expect(panel.getByRole("tabpanel")).toHaveAccessibleName("フレーズ");
  await panel.keyboard.press("ArrowRight");
  await expect(search).toHaveAttribute("aria-selected", "true");
  await panel.keyboard.press("ArrowRight"); // 最後から → で先頭
  await expect(charTypes).toHaveAttribute("aria-selected", "true");
  await panel.keyboard.press("ArrowLeft"); // 先頭から ← で最後
  await expect(search).toHaveAttribute("aria-selected", "true");
  await panel.keyboard.press("Home");
  await expect(charTypes).toHaveAttribute("aria-selected", "true");
  await panel.keyboard.press("End");
  await expect(search).toHaveAttribute("aria-selected", "true");
  await panel.keyboard.press("ArrowLeft");
  await panel.keyboard.press("ArrowLeft");
  await expect(words).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByTestId("total-words")).toBeVisible();
  // ホバーで説明を出す（title 属性）。読み上げでも説明として伝わる
  await expect(words).toHaveAccessibleDescription(/辞書の見出しの形（進めた → 進める、dogs → dog）にまとめて数えます/);
  await expect(phrases).toHaveAccessibleDescription(/続けて出る 2〜3 語の言い回し/);
});

test("単語のタブを初めて開くと、辞書の読み込みと単語に分ける進み具合を読み上げの対象（role=status）で知らせる", async ({ openPanel }) => {
  const { panel } = await openPanel("word/large.html?chars=100000");
  const page = panel.page;
  await page.getByTestId("tab-words").click();
  const status = page.getByTestId("tokenizing");
  await expect(status).toHaveAttribute("role", "status");
  await expect(status).toHaveText(/^(辞書を読み込んでいます…|単語に分けています…( \d+%)?)$/);
  await expect(page.getByTestId("total-words")).toBeVisible({ timeout: 20_000 });
  await expect(status).toHaveCount(0);
});

test("言語の絞り込みと分析する範囲は、名前の付いたラジオボタン", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await expect(panel.getByRole("radiogroup", { name: "言語の絞り込み" })).toBeVisible();
  const scope = panel.getByRole("radiogroup", { name: "分析する範囲" });
  await expect(scope).toBeVisible();
  // 分析する範囲の既定は本文（spec 3.4）
  await expect(scope.getByRole("radio", { name: "本文" })).toBeChecked();
  await panel.getByRole("radio", { name: "英語" }).focus();
  await panel.keyboard.press("ArrowRight"); // 英語の次はなく、すべてに戻る（ラジオボタンの既定の動作）
  await expect(panel.getByRole("radiogroup", { name: "言語の絞り込み" }).getByRole("radio", { name: "すべて" })).toBeChecked();
  await expect(panel.getByRole("searchbox", { name: "一覧の絞り込み" })).toBeVisible();
});

test("一覧の単語を Enter でハイライトし、← → で移り、Esc で解除する。件数は読み上げの対象（role=status）", async ({ openWords }) => {
  const { panel } = await openWords("word/highlight.html");
  const word = panel.locator('#tabpanel tr[data-key="政策"]').getByRole("button", { name: "政策" });
  await word.focus();
  await panel.keyboard.press("Enter");
  const status = panel.getByTestId("pick-status");
  await expect(status).toHaveAttribute("role", "status");
  await expect(status).toHaveText("「政策」の出現（1 / 3 件）");
  await expect(word).toHaveAttribute("aria-current", "true");
  await panel.keyboard.press("ArrowRight");
  await expect(status).toHaveText("「政策」の出現（2 / 3 件）");
  await panel.keyboard.press("Escape");
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
  await expect(word).not.toHaveAttribute("aria-current", "true");
});

test("単語の行の内訳を、キーボードで開閉できる", async ({ openWords }) => {
  const { panel } = await openWords("word/highlight.html");
  await panel.getByTestId("tab-words").click();
  const toggle = panel.getByRole("button", { name: "dog の内訳" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await panel.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByRole("list", { name: "dog の表記の内訳" })).toBeVisible();
  await panel.keyboard.press("Space");
  await expect(panel.getByTestId("breakdown")).toHaveCount(0);
});

test("コピーの結果を読み上げの対象にする", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.getByRole("button", { name: "コピー" }).click();
  await expect(panel.getByTestId("toast")).toHaveAttribute("role", "status");
  await expect(panel.getByTestId("toast")).toContainText("行をコピーしました");
});

test("灰色の文字は、白地でコントラスト比 4.5:1 以上", async ({ openWords }) => {
  const { panel } = await openWords("word/basic.html");
  await panel.emulateMedia({ colorScheme: "light" });
  const ratios = await panel.evaluate(() => {
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    // color-mix(…) の結果は計算済みスタイルで rgb(a) か color(srgb …) になる。白地に重ねた色にして比べる
    const parse = (c: string): number[] => {
      const nums = c.match(/[\d.]+/g)!.map(Number);
      const srgb = c.startsWith("color(");
      const [r, g, b] = srgb ? nums.slice(0, 3).map((v) => v * 255) : nums.slice(0, 3);
      const a = nums.length > 3 ? nums[3]! : 1;
      return [r!, g!, b!].map((v) => v * a + 255 * (1 - a));
    };
    const out: Record<string, number> = {};
    for (const sel of [".note", ".sub", ".words-table .rank", ".words-table .pos", ".lang-badge"]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const l = lum(parse(getComputedStyle(el).color));
      out[sel] = (1.05) / (l + 0.05);
    }
    return out;
  });
  for (const [sel, ratio] of Object.entries(ratios)) expect(ratio, sel).toBeGreaterThanOrEqual(4.5);
});

test("一覧の上の切り替えは、名前の付いたチェックボックスとラジオボタン（単語・フレーズ）", async ({ openWords }) => {
  const { panel } = await openWords("word/terms.html");
  const compounds = panel.getByRole("checkbox", { name: "複合語を 1 語にする" });
  await expect(compounds).toBeChecked();
  await expect(compounds).toHaveAccessibleDescription("地球温暖化 を 地球・温暖・化 に分けずに、1 語として数えます");
  await expect(panel.getByRole("checkbox", { name: "複合語・用語だけ" })).not.toBeChecked();
  const view = panel.getByRole("radiogroup", { name: "表示のしかた" });
  await expect(view.getByRole("radio", { name: "一覧" })).toBeChecked();
  // ラジオボタンは ← → で選ぶ
  await view.getByRole("radio", { name: "一覧" }).focus();
  await panel.keyboard.press("ArrowRight");
  await expect(view.getByRole("radio", { name: "クラウド" })).toBeChecked();
  await expect(panel.getByRole("group", { name: /^ワードクラウド（/ })).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "配色" })).toBeVisible();
  await panel.keyboard.press("ArrowLeft");
  await expect(view.getByRole("radio", { name: "一覧" })).toBeChecked();
  // チェックボックスは Space で切り替える
  await compounds.focus();
  await panel.keyboard.press("Space");
  await expect(compounds).not.toBeChecked();
  await panel.keyboard.press("Space");
  await expect(compounds).toBeChecked();

  await panel.getByRole("tab", { name: "フレーズ" }).click();
  const size = panel.getByRole("radiogroup", { name: "フレーズの語数" });
  await expect(size.getByRole("radio", { name: "3 語" })).toBeChecked();
  await size.getByRole("radio", { name: "3 語" }).focus();
  await panel.keyboard.press("ArrowLeft");
  await expect(size.getByRole("radio", { name: "2 語" })).toBeChecked();
  await expect(panel.getByRole("checkbox", { name: "1 回のものも表示" })).not.toBeChecked();
  await expect(panel.getByRole("checkbox", { name: "複合語を 1 語にする" })).toHaveCount(0);
});

test("単語の行を開き、複合語・用語の中の出現のボタンを Enter で押すと、その複合語をハイライトする", async ({ openWords }) => {
  const { panel } = await openWords("word/terms.html");
  const toggle = panel.getByRole("button", { name: "教育 の内訳" });
  await toggle.focus();
  await panel.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const item = panel.getByTestId("inside").getByRole("button", { name: "教育政策" });
  await expect(item).toHaveAccessibleDescription("「教育政策」の中に 2 回。クリックすると「教育政策」の出現をハイライトします");
  await item.focus();
  await panel.keyboard.press("Enter");
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育政策」の出現（1 / 2 件）");
  await expect(item).toHaveAttribute("aria-current", "true");
  await panel.keyboard.press("ArrowRight");
  await expect(panel.getByTestId("pick-status")).toHaveText("「教育政策」の出現（2 / 2 件）");
  // 複合語の行をハイライトしているときは「用語に登録」と「共起語」を出す
  await expect(panel.getByTestId("pick-bar").getByRole("button", { name: "用語に登録" })).toBeVisible();
  await expect(panel.getByTestId("pick-bar").getByRole("button", { name: "共起語" })).toBeVisible();
  await panel.keyboard.press("Escape");
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
});

test("共起語の一覧はキーボードで開閉でき、開くと見出しに、戻ると対象の語の行に移る", async ({ openWords }) => {
  const { panel } = await openWords("word/cooccur.html");
  const word = panel.locator('#tabpanel tr[data-key="政策"]').getByRole("button", { name: "政策" });
  await word.focus();
  await panel.keyboard.press("Enter");
  const open = panel.getByRole("button", { name: "共起語" });
  await expect(open).toHaveAccessibleDescription("「政策」と同じ文に出る語の一覧を出します");
  await open.focus();
  await panel.keyboard.press("Enter");
  const heading = panel.getByRole("heading", { name: /「政策」と同じ文に出る語/ });
  await expect(heading).toBeFocused();
  await expect(panel.getByRole("radiogroup", { name: "共起語の並び順" })).toBeVisible();
  await expect(panel.getByRole("searchbox", { name: "共起語の絞り込み" })).toBeVisible();
  await panel.getByRole("button", { name: "一覧に戻る" }).focus();
  await panel.keyboard.press("Enter");
  await expect(panel.getByTestId("cooccur")).toHaveCount(0);
  await expect(word).toBeFocused();
  await expect(word).toHaveAttribute("aria-current", "true");
});

test("設定と用語辞書の編集画面は、開くと見出し・入力欄に、閉じると開いたボタンに移る", async ({ openWords }) => {
  const { panel } = await openWords("word/terms.html");
  const settingsButton = panel.getByRole("button", { name: "設定" });
  await settingsButton.focus();
  await panel.keyboard.press("Enter");
  await expect(panel.getByRole("heading", { name: "設定" })).toBeFocused();

  const edit = panel.getByTestId("edit-terms");
  await edit.focus();
  await panel.keyboard.press("Enter");
  const text = panel.getByRole("textbox", { name: "用語辞書" });
  await expect(text).toBeFocused();
  await panel.keyboard.type("AI, artificial intelligence, 人工知能");
  // 行数と用語の数は読み上げの対象（role=status）
  await expect(panel.getByTestId("term-count")).toHaveAttribute("role", "status");
  await expect(panel.getByTestId("term-count")).toHaveText("1 行・1 用語（表記 3）");
  await panel.getByRole("button", { name: "保存", exact: true }).focus();
  await panel.keyboard.press("Enter");
  await expect(panel.getByTestId("term-editor")).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(panel.getByTestId("term-dict-count")).toHaveText("1 用語");

  // 「取り消し」でも開いたボタンに戻る
  await panel.keyboard.press("Enter");
  await expect(text).toBeFocused();
  await panel.getByRole("button", { name: "取り消し" }).focus();
  await panel.keyboard.press("Enter");
  await expect(edit).toBeFocused();

  await panel.getByRole("button", { name: "閉じる" }).focus();
  await panel.keyboard.press("Enter");
  await expect(settingsButton).toBeFocused();
  // 辞書の用語が単語のタブで 1 語になる
  await expect(panel.locator('#tabpanel tr[data-key="AI"] .pos')).toHaveText("用語");
});

test("ワードクラウドの語は、順位と回数を含む名前のボタン。ハイライト中の語は aria-current", async ({ openWords }) => {
  const { panel } = await openWords("word/cloud.html");
  await panel.getByRole("radio", { name: "クラウド" }).check();
  const words = panel.getByRole("group", { name: /^ワードクラウド（/ }).getByRole("button");
  await expect(words.first()).toHaveAccessibleName(/^.+（1 位、\d+ 回）$/);
  await words.first().focus();
  await panel.keyboard.press("Enter");
  await expect(words.first()).toHaveAttribute("aria-current", "true");
  await expect(panel.getByTestId("pick-status")).toHaveAttribute("role", "status");
  await panel.keyboard.press("Escape");
  await expect(words.first()).not.toHaveAttribute("aria-current", "true");
});
