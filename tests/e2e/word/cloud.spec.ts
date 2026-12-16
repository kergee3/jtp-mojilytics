// 2.0.0 で wordlytics（d616fbe）の tests/e2e/ から移した。
// Phase 14: ワードクラウド（spec 17 章）。切り替え（既定はクラウド。選んだ表示は保存する）、クリック・キーでのハイライト、配色とコントラスト比、画像の保存、幅の変化。
// フィクスチャー cloud.html: 単語の上位は 学校 4・授業 2・Students 2・教育政策（複合語）2。名詞・固有名詞・動詞・形容詞・副詞・複合語を含む

import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { test, expect, listedWords, showWords } from "../fixtures";

async function highlighted(target: Page): Promise<string[]> {
  return target.evaluate(() => [...(CSS.highlights.get("mojilytics-search") ?? [])].map((r) => (r as Range).toString()));
}

/** クラウドの語（DOM の順 = 順位の順） */
async function cloudWords(panel: Page): Promise<string[]> {
  return panel.getByTestId("cloud-word").evaluateAll((els) => els.map((e) => (e as SVGElement).dataset.key!));
}

const word = (panel: Page, key: string) => panel.locator(`[data-testid="cloud-word"][data-key="${key}"]`);

/** 語の下線（hover: ホバーの点線、current: ハイライト中の実線）が見えていて、字の下半分より下にあるか */
async function underlineBelow(panel: Page, key: string, kind: "hover" | "current"): Promise<boolean> {
  return word(panel, key).evaluate((text, kind) => {
    const line = [...text.parentElement!.querySelectorAll<SVGLineElement>(`.cloud-underline.${kind}`)][0];
    if (!line || getComputedStyle(line).visibility !== "visible") return false;
    const box = (text as SVGTextElement).getBBox();
    return Number(line.getAttribute("y1")) > box.y + box.height * 0.75;
  }, kind);
}

test("表示の既定はクラウドで、一覧の語をワードクラウドに描き、クリックすると一覧と同じようにハイライトする。タブを切り替えてもクラウドのまま", async ({
  openWords,
}) => {
  const { target, panel } = await openWords("word/cloud.html", { keepView: true });
  await expect(panel.getByTestId("view-cloud")).toBeChecked();
  await expect(panel.getByTestId("cloud-svg")).toBeVisible();
  // 一覧の表と「さらに表示」は出さない
  await expect(panel.locator(".words-table")).toHaveCount(0);
  // 「クラウド｜一覧」は操作の行の左端（言語の絞り込みより前）
  const controls = await panel.locator(".list-controls input").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid));
  expect(controls.slice(0, 5)).toEqual(["view-cloud", "view-list", "lang-all", "lang-ja", "lang-en"]);
  // DOM の順（Tab キーの順）は順位の順
  const inCloud = await cloudWords(panel);
  await panel.getByTestId("view-list").check();
  const listed = await listedWords(panel);
  expect(inCloud).toEqual(listed);
  await panel.getByTestId("view-cloud").check();
  await expect(panel.getByTestId("cloud-note")).toHaveText(`${listed.length} 語を表示`);

  // 最も多い語が最も大きい
  const sizes = await panel.getByTestId("cloud-word").evaluateAll((els) => els.map((e) => Number(e.getAttribute("font-size"))));
  expect(sizes[0]).toBe(Math.max(...sizes));
  // 最も少ない語は 12px 以上で、領域に合わせて大きくする。最も多い語との比は 4 倍まで（spec 17 章、2.0.0）
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(4 * Math.min(...sizes) + 2);

  await word(panel, "学校").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「学校」の出現（1 / 4 件）");
  await expect.poll(() => highlighted(target)).toEqual(["学校", "学校", "学校", "学校"]);
  await expect(word(panel, "学校")).toHaveAttribute("aria-current", "true");
  // 語はすべて太字。ハイライト中の語は下線と枠（色だけに頼らない）
  const weights = await panel.getByTestId("cloud-word").evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).fontWeight))]);
  expect(weights).toEqual(["700"]);
  // 下線は CSS の text-decoration ではなく線で描く（Chrome は日本語の SVG の文字では下線を字の上に描くため）
  await expect(panel.getByTestId("cloud-current-underline")).toHaveCount(1);
  expect(await underlineBelow(panel, "学校", "current")).toBe(true);
  await expect(panel.getByTestId("cloud-current")).toHaveCount(1);
  // ホバーすると点線の下線を出す。日本語の語も英語の語も、字の下に引く
  for (const lang of ["ja", "en"]) {
    const key = (await panel.locator(`[data-testid="cloud-word"][lang="${lang}"]`).last().getAttribute("data-key"))!;
    await word(panel, key).hover();
    expect(await underlineBelow(panel, key, "hover")).toBe(true);
  }
  await panel.mouse.move(0, 0);
  expect(await panel.locator(".cloud-underline.hover").evaluateAll((ls) => ls.filter((l) => getComputedStyle(l).visibility === "visible").length)).toBe(0);
  // もう一度クリックすると次の出現へ
  await word(panel, "学校").click();
  await expect(panel.getByTestId("pick-status")).toHaveText("「学校」の出現（2 / 4 件）");

  // フレーズに切り替えてもクラウドのまま。ハイライトは単語のタブの語なので、フレーズには印を付けない
  await panel.getByTestId("tab-phrases").click();
  await expect(panel.getByTestId("view-cloud")).toBeChecked();
  await expect(panel.getByTestId("cloud-svg")).toBeVisible();
  await expect(panel.getByTestId("cloud-current")).toHaveCount(0);
  expect(await cloudWords(panel)).toContain("教育政策を進める");
  // 品詞の配色では、フレーズは 1 色で、凡例は「フレーズ」
  await panel.getByTestId("cloud-palette").selectOption("pos");
  await expect(panel.getByTestId("cloud-legend")).toHaveText("フレーズ");

  // 「一覧」に戻す
  await panel.getByTestId("view-list").check();
  await expect(panel.getByTestId("cloud")).toHaveCount(0);
  expect(await listedWords(panel)).toContain("教育政策を進める");
});

test("Tab キーで順位の順に語を移り、Enter・Space でハイライトする", async ({ openWords }) => {
  const { panel } = await openWords("word/cloud.html");
  const listed = await listedWords(panel);
  await panel.getByTestId("view-cloud").check();
  await panel.getByTestId("save-png").focus();
  await panel.keyboard.press("Tab");
  await expect(word(panel, listed[0]!)).toBeFocused();
  await expect(word(panel, listed[0]!)).toHaveAttribute("role", "button");
  await panel.keyboard.press("Tab");
  await expect(word(panel, listed[1]!)).toBeFocused();
  await panel.keyboard.press("Enter");
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${listed[1]}」の出現（1 / 2 件）`);
  await panel.keyboard.press("Tab");
  await expect(word(panel, listed[2]!)).toBeFocused();
  await panel.keyboard.press(" ");
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${listed[2]}」の出現（1 / 2 件）`);
  // ← → Esc は一覧と同じ
  await panel.keyboard.press("ArrowRight");
  await expect(panel.getByTestId("pick-status")).toHaveText(`「${listed[2]}」の出現（2 / 2 件）`);
  await panel.keyboard.press("Escape");
  await expect(panel.getByTestId("pick-bar")).toHaveCount(0);
});

test("選んだ表示（クラウド｜一覧）は設定に保存し、パネルを開き直しても同じ表示にする", async ({ openWords }) => {
  const { panel } = await openWords("word/cloud.html", { keepView: true });
  await expect(panel.getByTestId("view-cloud")).toBeChecked();
  await panel.getByTestId("view-list").check();
  await panel.reload();
  await showWords(panel, { keepView: true });
  await expect(panel.getByTestId("view-list")).toBeChecked();
  await expect(panel.locator(".words-table")).toBeVisible();
  await panel.getByTestId("view-cloud").check();
  await panel.reload();
  await showWords(panel, { keepView: true });
  await expect(panel.getByTestId("cloud-svg")).toBeVisible();
});

/** クラウドの背景（svg の計算済みスタイル）と、語の色ごとのコントラスト比 */
async function cloudContrast(panel: Page) {
  return panel.getByTestId("cloud-svg").evaluate((svg) => {
    const rgb = (c: string) => (c.startsWith("#") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g)!.slice(0, 3).map(Number));
    const lum = (c: string) => {
      const [r, g, b] = rgb(c).map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const background = getComputedStyle(svg).backgroundColor;
    const fills = [...new Set([...svg.querySelectorAll("text")].map((e) => e.getAttribute("fill")!))];
    const ratio = (c: string) => {
      const [a, b] = [lum(c), lum(background)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    return { background, colors: fills.length, minRatio: Math.min(...fills.map(ratio)) };
  });
}

test("配色（既定はカラフル）を切り替えられ、どの配色でも語の色は背景とのコントラスト比 4.5:1 以上。品詞の配色だけ凡例を出す。配色は保存する", async ({
  openWords,
}) => {
  const { panel } = await openWords("word/cloud.html");
  await panel.getByTestId("view-cloud").check();
  await expect(panel.getByTestId("cloud-palette")).toHaveValue("colorful");
  // 24 語に 8 色をくり返す。凡例はない
  expect(await cloudContrast(panel)).toMatchObject({ background: "rgb(255, 255, 255)", colors: 8 });
  expect((await cloudContrast(panel)).minRatio).toBeGreaterThanOrEqual(4.5);
  await expect(panel.getByTestId("cloud-legend")).toHaveCount(0);

  await panel.getByTestId("cloud-palette").selectOption("night");
  expect(await cloudContrast(panel)).toMatchObject({ background: "rgb(26, 29, 46)", colors: 8 });
  expect((await cloudContrast(panel)).minRatio).toBeGreaterThanOrEqual(4.5);

  await panel.getByTestId("cloud-palette").selectOption("gradient");
  expect((await cloudContrast(panel)).minRatio).toBeGreaterThanOrEqual(4.5);
  await expect(panel.getByTestId("cloud-legend")).toContainText("濃いほど回数が多い");

  await panel.getByTestId("cloud-palette").selectOption("pos");
  expect(await cloudContrast(panel)).toMatchObject({ background: "rgb(255, 255, 255)", colors: 6 });
  expect((await cloudContrast(panel)).minRatio).toBeGreaterThanOrEqual(4.5);
  await expect(panel.getByTestId("cloud-legend")).toHaveText(["名詞", "固有名詞", "動詞", "形容詞", "副詞", "用語・複合語"].join(""));

  // パネルが暗い配色でも、クラウドは配色の背景に描く
  await panel.emulateMedia({ colorScheme: "dark" });
  expect((await cloudContrast(panel)).background).toBe("rgb(255, 255, 255)");

  // 配色は設定に保存する（パネルを開き直しても残る）
  await panel.getByTestId("cloud-palette").selectOption("night");
  await panel.reload();
  await showWords(panel);
  await panel.getByTestId("view-cloud").check();
  await expect(panel.getByTestId("cloud-palette")).toHaveValue("night");
});

/** PNG の左上の画素の色（#rrggbb）。1 行目のフィルターは前の行を使わないので、最初の画素は展開した値そのまま */
function firstPixel(png: Buffer): string {
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  return `#${[...raw.subarray(1, 4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

test("「画像を保存」で、表示中のクラウドを 2 倍の解像度の PNG で保存する", async ({ openWords }) => {
  const { panel } = await openWords("word/cloud.html");
  await panel.getByTestId("view-cloud").check();
  const [w, h] = (await panel.getByTestId("cloud-svg").getAttribute("viewBox"))!.split(" ").slice(2).map(Number);
  const [download] = await Promise.all([panel.waitForEvent("download"), panel.getByTestId("save-png").click()]);
  expect(download.suggestedFilename()).toMatch(/^mojilytics-127\.0\.0\.1-単語-\d{8}-\d{4}\.png$/);
  const png = await readFile((await download.path())!);
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // IHDR の幅と高さ
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Math.ceil(w! * 2), Math.ceil(h! * 2)]);
  await expect(panel.getByTestId("cloud-toast")).toHaveText("画像を保存しました");
  expect(firstPixel(png)).toBe("#ffffff");

  // 夜空の配色では濃紺の地
  await panel.getByTestId("cloud-palette").selectOption("night");
  const [night] = await Promise.all([panel.waitForEvent("download"), panel.getByTestId("save-png").click()]);
  expect(firstPixel(await readFile((await night.path())!))).toBe("#1a1d2e");
});

test("パネルの幅が変わったら配置し直す", async ({ openWords }) => {
  const { panel } = await openWords("word/cloud.html");
  await panel.setViewportSize({ width: 480, height: 800 });
  await panel.getByTestId("view-cloud").check();
  const viewBox = () => panel.getByTestId("cloud-svg").getAttribute("viewBox");
  const before = await viewBox();
  await panel.setViewportSize({ width: 320, height: 800 });
  await expect.poll(viewBox).not.toBe(before);
  const width = Number((await viewBox())!.split(" ")[2]);
  expect(width).toBeLessThan(Number(before!.split(" ")[2]));
  // 語は領域の中
  const inside = await panel.getByTestId("cloud-word").evaluateAll((els, W) => els.every((e) => {
    const b = (e as SVGTextElement).getBBox();
    return b.x >= 0 && b.x + b.width <= W;
  }), width);
  expect(inside).toBe(true);
});

test("クラウドはパネルの見えている高さを埋め、下に大きな余白を残さない。凡例のある配色では、凡例まで見えている高さに収める", async ({
  openWords,
}) => {
  // フィクスチャー cloud-fill.html: 150 種類の語（回数は順位に反比例）。2.2.0 より前は、凡例のない配色でも下に 40px 残し、
  // 置いた語の上下で切り詰めた分も空いたので、パネルの下が 70〜80px 空いていた
  const { panel } = await openWords("word/cloud-fill.html", { keepView: true });
  for (const [width, height] of [
    [460, 1000],
    [600, 1000],
  ] as const) {
    await panel.setViewportSize({ width, height });
    for (const palette of ["colorful", "pos"]) {
      await panel.getByTestId("cloud-palette").selectOption(palette);
      // 下の端: 凡例があれば凡例、なければクラウドの下端（画面の px）。配置し直すのを待つ
      const space = () =>
        panel.evaluate(() => {
          const last = document.querySelector('[data-testid="cloud-legend"]') ?? document.querySelector('[data-testid="cloud-svg"]')!;
          const scroller = document.scrollingElement!;
          return { below: innerHeight - last.getBoundingClientRect().bottom, overflow: scroller.scrollHeight - scroller.clientHeight };
        });
      await expect.poll(async () => (await space()).below, { message: `${width}×${height}・${palette}` }).toBeLessThan(48);
      expect(await space(), `${width}×${height}・${palette}`).toMatchObject({ overflow: 0 });
      expect((await space()).below).toBeGreaterThanOrEqual(0);
    }
  }
});

test("語をクリックして、枠の上に「出現」の行が出ても、クラウドは配置し直さずに縮めて、見えている高さに収める。解除すると元の大きさに戻る", async ({
  openWords,
}) => {
  // 2.2.0 でパネルの下まで埋めるようにしたので、上の行が増えた分（狭いパネルでは 2 行で約 60px）だけ下が切れ、パネルがスクロールしていた
  const { panel } = await openWords("word/store-demo.html", { keepView: true });
  await panel.setViewportSize({ width: 400, height: 800 });
  const svg = panel.getByTestId("cloud-svg");
  const state = () =>
    panel.evaluate(() => {
      const s = document.querySelector('[data-testid="cloud-svg"]')!;
      const scroller = document.scrollingElement!;
      return {
        viewBox: s.getAttribute("viewBox"),
        height: Math.round(s.getBoundingClientRect().height),
        below: innerHeight - s.getBoundingClientRect().bottom,
        overflow: scroller.scrollHeight - scroller.clientHeight,
      };
    });
  await expect.poll(async () => (await state()).below).toBeLessThan(48);
  const before = await state();
  await panel.locator('[data-testid="cloud-word"][data-key="学校"]').click();
  await expect(panel.getByTestId("pick-status")).toContainText("件");
  await expect.poll(async () => (await state()).overflow).toBe(0);
  const picked = await state();
  expect(picked.viewBox).toBe(before.viewBox); // 配置し直していない
  expect(picked.height).toBeLessThan(before.height);
  expect(picked.below).toBeGreaterThanOrEqual(0);
  await panel.getByTestId("pick-clear").click();
  await expect(panel.getByTestId("pick-status")).toHaveCount(0);
  await expect.poll(async () => (await state()).height).toBe(before.height);
  expect((await state()).viewBox).toBe(before.viewBox);
  await expect(svg).toBeVisible();
});

test("101 行以上あれば上位 100 行を描く。コピーは一覧と同じ（クラウドに出していない行も含む）", async ({ openWords }) => {
  const { panel } = await openWords("word/many-words.html");
  const distinct = Number((await panel.getByTestId("distinct-words").textContent())!.replace(/,/g, ""));
  await panel.getByTestId("view-cloud").check();
  await expect(panel.getByTestId("cloud-note")).toHaveText(/^上位 100 語(のうち \d+ 語)?を表示$/);
  const shown = await panel.getByTestId("cloud-word").count();
  expect(shown).toBeLessThanOrEqual(100);
  expect(shown).toBeGreaterThan(30);
  await panel.getByTestId("copy").click();
  await expect(panel.getByTestId("toast")).toHaveText(`${distinct.toLocaleString("ja-JP")} 行をコピーしました`);
});
