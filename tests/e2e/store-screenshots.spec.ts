// Chrome ウェブストアのスクリーンショット（1280×800）と小さいプロモーション タイル（440×280）を作る。通常のテストでは実行しない。
//   $env:STORE_SHOTS = "1"; npx playwright test tests/e2e/store-screenshots.spec.ts
// 出力先は docs/store/。左にページ、右にサイドパネルを並べた画像にする（実際の Chrome の画面に近い配置）。
// スクリーンショットはタブごとに 1 枚。よく使われそうなワードクラウド（単語・フレーズのタブ）を先にし、パネルを広げて大きく見せる（2.2.0）。
// 文字のタブは store-demo.html、単語・フレーズのタブは word/store-demo.html を使う。
// 字形の表示に Google Fonts を使うので、インターネットへの接続が必要。

import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect } from "./fixtures";

test.skip(!process.env.STORE_SHOTS, "STORE_SHOTS=1 のときだけ実行する");
test.setTimeout(120_000);

const OUT = join(import.meta.dirname, "../../docs/store");
const W = 1280;
const H = 800;
/** サイドパネルの幅（文字のタブ） */
const PANEL_W = 400;
/** ワードクラウドを撮るときのサイドパネルの幅（パネルは利用者が広げられる） */
const CLOUD_PANEL_W = 520;

/** ページ（左）とサイドパネル（右）の画面を撮り、1 枚の画像にまとめる */
async function compose(target: Page, panel: Page, name: string, panelW = PANEL_W) {
  await target.setViewportSize({ width: W - panelW - 1, height: H });
  await panel.setViewportSize({ width: panelW, height: H });
  await panel.waitForTimeout(400);
  const left = (await target.screenshot()).toString("base64");
  const right = (await panel.screenshot()).toString("base64");
  const sheet = await target.context().newPage();
  await sheet.setViewportSize({ width: W, height: H });
  await sheet.setContent(
    `<body style="margin:0;display:flex;background:#dadce0;gap:1px">` +
      `<img src="data:image/png;base64,${left}"><img src="data:image/png;base64,${right}"></body>`,
  );
  await sheet.screenshot({ path: join(OUT, name) });
  await sheet.close();
}

/** ページの中の文字列 text の offset 文字目の中心（ビューポート座標） */
function charCenter(target: Page, text: string, offset = 0) {
  return target.evaluate(
    ([t, i]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const at = n.textContent!.indexOf(t);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(n, at + i);
        range.setEnd(n, at + i + 1);
        (n.parentElement as HTMLElement).scrollIntoView({ block: "center" });
        const r = range.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      throw new Error(`not found: ${t}`);
    },
    [text, offset] as const,
  );
}

/** 単語・フレーズのワードクラウドの語（クリックすると出現をハイライトする） */
const cloudWord = (panel: Page, key: string) => panel.locator(`[data-testid="cloud-word"][data-key="${key}"]`);

test("ストアの画像", async ({ openPanel, openWords, context }) => {
  /** プロモーション タイルに入れるワードクラウド（語をクリックする前に撮る） */
  let cloudImage = "";

  // 1. 単語のタブ（ワードクラウド。既定の表示）。クラウドの語をクリックするとページの出現をハイライトする
  {
    const { target, panel } = await openWords("word/store-demo.html", { keepView: true });
    await target.setViewportSize({ width: W - CLOUD_PANEL_W - 1, height: H });
    await panel.setViewportSize({ width: CLOUD_PANEL_W, height: H }); // クラウドはパネルの幅で配置するので、撮る幅にしてから描き直しを待つ
    await expect(panel.getByTestId("view-cloud")).toBeChecked();
    await expect(panel.getByTestId("cloud-svg")).toBeVisible();
    await panel.waitForTimeout(600);
    // タイルは小さいので、日本語の語だけにして（語が減って大きくなる）撮る
    await panel.getByTestId("lang-ja").check();
    await panel.waitForTimeout(600);
    cloudImage = (await panel.getByTestId("cloud-svg").screenshot()).toString("base64");
    await panel.getByTestId("lang-all").check();
    await panel.waitForTimeout(600);
    await cloudWord(panel, "学校").click();
    await expect(panel.getByTestId("cloud-current")).toHaveCount(1);
    await panel.mouse.move(0, 0); // ホバーの点線の下線を出さない
    await expect(panel.getByTestId("pick-status")).toContainText("件");
    await target.evaluate(() => scrollTo(0, 0));
    await compose(target, panel, "screenshot-1-words.png", CLOUD_PANEL_W);
    await target.close();
    await panel.close();
  }

  // 2. フレーズのタブ（ワードクラウド。表示は単語のタブと共有）。助詞を含む言い回し（学習の記録）を数え、ハイライトする
  {
    const { target, panel } = await openWords("word/store-demo.html", { keepView: true });
    await target.setViewportSize({ width: W - CLOUD_PANEL_W - 1, height: H });
    await panel.setViewportSize({ width: CLOUD_PANEL_W, height: H });
    await panel.getByTestId("tab-phrases").click();
    await expect(panel.getByTestId("view-cloud")).toBeChecked();
    await expect(panel.getByTestId("cloud-svg")).toBeVisible();
    await panel.waitForTimeout(600);
    await cloudWord(panel, "学習の記録").click();
    await expect(panel.getByTestId("cloud-current")).toHaveCount(1);
    await panel.mouse.move(0, 0);
    await target.evaluate(() => scrollTo(0, 0));
    await compose(target, panel, "screenshot-2-phrases.png", CLOUD_PANEL_W);
    await target.close();
    await panel.close();
  }

  // 3. 文字種の割合と、出現回数の多い文字。ボックスのクリックでページ内を検索
  {
    const { target, panel } = await openPanel("store-demo.html");
    const p = panel.page;
    await target.setViewportSize({ width: W - PANEL_W - 1, height: H });
    await p.getByTestId("tab-charTypes").click(); // パネルは最後に開いたタブ（1・2 の単語・フレーズ）で開くので、切り替える
    await p.locator('tr[data-char-type="kanji"]').click();
    await p.locator('.char-list [data-char="字"]').click();
    await expect(p.getByTestId("pick-bar")).toContainText("件");
    await target.evaluate(() => scrollTo(0, 0));
    await compose(target, p, "screenshot-3-char-types.png");
    await target.close();
    await p.close();
  }

  // 4. 漢字の分類を、ページ上で色分け。常用外（朱）と、教育外のうち常用漢字の字（青緑）。
  //    常用外は教育外に含まれ、範囲の狭い常用外の色が優先されるので、2 色に分かれる
  {
    const { target, panel } = await openPanel("store-demo.html");
    const p = panel.page;
    await p.getByTestId("tab-kanji").click();
    for (const id of ["nonEdu", "nonJoyo"]) await p.locator(`input[data-highlight-class="${id}"]`).check();
    await target.evaluate(() => scrollTo(0, 0)); // チェックで最初の文字へスクロールすることがあるので、ページの先頭に戻す
    await expect(p.getByTestId("highlight-result")).toContainText("箇所");
    await compose(target, p, "screenshot-4-kanji-classes.png");
    await target.close();
    await p.close();
  }

  // 5. 検索して異体字の字形を確かめ、ページ上の字をクリックして、異体字を選んでコピーする
  {
    const { target, panel } = await openPanel("store-demo.html");
    const p = panel.page;
    await target.setViewportSize({ width: W - PANEL_W - 1, height: H });
    await p.getByTestId("tab-search").click();
    await p.getByTestId("search-input").fill("葛");
    await expect(p.getByTestId("search-count")).toHaveText("1 / 4 件"); // 葛飾・葛󠄀城・葛飾・「葛」
    await p.getByTestId("hit-list").locator("li").nth(1).click();
    await expect(p.getByTestId("variant-panel")).toBeVisible();
    await p.evaluate(() => document.fonts.ready);
    await target.bringToFront();
    const { x, y } = await charCenter(target, "葛\u{E0100}城");
    await target.mouse.click(x, y);
    const popup = target.locator('[data-testid="mojilytics-popup"]');
    await expect(popup).toBeVisible();
    await target.frameLocator('[data-testid="mojilytics-popup"]').locator("body").evaluate(() => document.fonts.ready);
    await target.waitForTimeout(500);
    await compose(target, p, "screenshot-5-search-variants.png");
    await target.close();
    await p.close();
  }

  // 小さいプロモーション タイル（440×280）。左に名前と一言、右に 1 のワードクラウド
  {
    const icon = (await readFile(join(import.meta.dirname, "../../public/icon/128.png"))).toString("base64");
    const tile = await context.newPage();
    await tile.setViewportSize({ width: 440, height: 280 });
    await tile.setContent(`<!doctype html><meta charset="utf-8">
      <body style="margin:0;width:440px;height:280px;display:flex;align-items:center;gap:14px;padding:0 16px 0 18px;box-sizing:border-box;
        background:linear-gradient(135deg,#234e70,#0072b2);color:#fff;font-family:'Meiryo','Yu Gothic',sans-serif">
        <div style="flex:none;width:168px">
          <img src="data:image/png;base64,${icon}" width="72" height="72" style="display:block;margin:0 0 2px -9px">
          <div style="font-size:27px;font-weight:bold;letter-spacing:0.01em">mojilytics</div>
          <div style="font-size:17px;font-weight:bold;line-height:1.45;margin-top:8px">ワードクラウドで<br>ページの単語を<br>見える化</div>
          <div style="font-size:12px;line-height:1.5;margin-top:8px;opacity:0.9">文字種・漢字分類の分析<br>PDF にも対応</div>
        </div>
        <div style="flex:1;min-width:0;height:236px;display:flex;align-items:center;justify-content:center;background:#fff;border-radius:10px;
          box-shadow:0 2px 10px rgba(0,0,0,0.25);overflow:hidden">
          <img src="data:image/png;base64,${cloudImage}" style="max-width:100%;max-height:100%;display:block">
        </div>
      </body>`);
    await tile.screenshot({ path: join(OUT, "promo-small-440x280.png") });
    await tile.close();
  }
});
