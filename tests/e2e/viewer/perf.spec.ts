// ファイルビューアーの性能の計測（docs/viewer-spec.md 5 章。Phase 18 の手順 8）。通常のテストでは実行しない。
//   $env:PERF = "1"; npx playwright test tests/e2e/viewer/perf.spec.ts --reporter=line
// ファイルを開いてから表示されるまでの時間・DOM の大きさ・メモリーと、そのタブを mojilytics で分析する時間
// （拡張機能の計測の部品 perf-helpers.ts）を測る。大きなファイルの上限は、この結果で決める

import type { BrowserContext, Page } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "../fixtures";
import { measureChars, measureWords, type Report } from "../perf-helpers";

test.skip(!process.env.PERF, "PERF=1 のときだけ実行する");
test.setTimeout(600_000);

const heapMb = (page: Page) =>
  page.evaluate(() => Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1024 / 1024));

/**
 * ビューアーでファイルを開き、表示されるまでの時間と、DOM の大きさ・メモリーを記録する。
 * PDF は読み終える前に読めたページまでを表示するので、最初の表示（shown）と読み終えるまで（loaded）を分けて測る
 */
async function openInViewer(
  context: BrowserContext,
  origin: string,
  file: { name: string; mimeType: string; buffer: Buffer },
  shown: (viewer: Page) => Promise<void>,
  report: Report,
  loaded?: (viewer: Page) => Promise<void>,
): Promise<Page> {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);
  report["ファイルの大きさ"] = `${(file.buffer.length / 1024 / 1024).toFixed(1)} MB`;
  // 中身を渡すと Playwright が base64 の文字列にしてページに送り、ページのメモリーに残る（50 MB を超えると渡せない）ので、
  // 一時ファイルに書いて、そのパスを選ぶ（利用者がファイルを選ぶのと同じ）
  const path = join(await mkdtemp(join(tmpdir(), "mojilytics-viewer-perf-")), file.name);
  await writeFile(path, file.buffer);
  const t0 = Date.now();
  await viewer.getByTestId("file-input").setInputFiles(path);
  await shown(viewer);
  // 表示を描き終えるまで（次のフレーム）
  const painted = () => viewer.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await painted();
  report["開いてから表示されるまで"] = `${Date.now() - t0} ms`;
  if (loaded) {
    await loaded(viewer);
    await painted();
    report["開いてから読み終えるまで"] = `${Date.now() - t0} ms`;
  }
  const dom = await viewer.evaluate(() => ({ elements: document.getElementsByTagName("*").length, chars: document.querySelector("main")!.textContent!.length }));
  report["DOM"] = `要素 ${dom.elements.toLocaleString()}・本文の文字（空白を含む） ${dom.chars.toLocaleString()}`;
  report["ビューアーの JS ヒープ"] = `${await heapMb(viewer)} MB`;
  return viewer;
}

/** ビューアーのタブを対象にしたサイドパネルを開き、文字種のタブの結果が出るまでの時間を記録する */
async function openPanel(context: BrowserContext, extensionId: string, viewer: Page, report: Report): Promise<Page> {
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, viewer.url());
  const panel = await context.newPage();
  const t0 = Date.now();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await expect(panel.getByTestId("total")).toBeVisible({ timeout: 300_000 });
  report["パネルを開いてから結果が出るまで（mojilytics）"] = `${Date.now() - t0} ms`;
  report["mojilytics の範囲"] = (await panel.getByTestId("scope-main").isChecked()) ? "本文" : "すべて";
  return panel;
}

const pdfFile = async (origin: string, name: string) => ({
  name: `${name}.pdf`,
  mimeType: "application/pdf",
  buffer: Buffer.from(await (await fetch(`${origin}/pdf/${name}.pdf`, { signal: AbortSignal.timeout(600_000) })).arrayBuffer()),
});

const pdfShown = (viewer: Page) => expect(viewer.getByTestId("pdf-info")).toBeVisible({ timeout: 300_000 });
const pdfLoaded = (viewer: Page) => expect(viewer.getByTestId("pdf-loading")).toHaveCount(0, { timeout: 300_000 });

// 生成した PDF（1 ページに約 1,500 字。拡張機能の PDF の計測と同じもの）。初回は PDF を印刷して作るので、時間がかかる
for (const pages of [14, 100, 500, 1000]) {
  test(`ビューアー: 生成した PDF（${pages} ページ）`, async ({ context, extensionId, origin }) => {
    const report: Report = { file: `pdf/large-${pages}.pdf` };
    const viewer = await openInViewer(context, origin, await pdfFile(origin, `large-${pages}`), pdfShown, report, pdfLoaded);
    const panel = await openPanel(context, extensionId, viewer, report);
    await measureChars(panel, report);
    console.log(JSON.stringify(report, null, 2));
    if (pages === 100 || pages === 500) {
      const words: Report = { file: `pdf/large-${pages}.pdf` };
      await measureWords(panel, words);
      console.log(JSON.stringify(words, null, 2));
    }
  });
}

// 同じ PDF のページ表示（docs/viewer-page-view.md 8 章）。表示まで・mojilytics の抽出と、テキスト表示との切り替えの時間を見る
for (const pages of [100, 1000]) {
  test(`ビューアー: 生成した PDF（${pages} ページ・ページ表示）`, async ({ context, extensionId, origin }) => {
    await context.addInitScript(() => localStorage.setItem("mojilytics-viewer-pdf-view", "page"));
    const report: Report = { file: `pdf/large-${pages}.pdf（ページ表示）` };
    const viewer = await openInViewer(context, origin, await pdfFile(origin, `large-${pages}`), pdfShown, report, pdfLoaded);
    await expect(viewer.locator("main .pv-image canvas").first()).toBeVisible({ timeout: 60_000 });
    const panel = await openPanel(context, extensionId, viewer, report);
    await measureChars(panel, report);
    const painted = () => viewer.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // ビューアーを手前に出す（後ろのタブはフレームが間引かれ、描き終えるまでの時間が延びる）
    await viewer.bringToFront();
    let t0 = Date.now();
    await viewer.getByTestId("pdf-view-text").click();
    await expect(viewer.locator("article.pdf-body")).toBeVisible();
    await painted();
    report["ページ表示からテキスト表示へ"] = `${Date.now() - t0} ms`;
    t0 = Date.now();
    await viewer.getByTestId("pdf-view-page").click();
    await expect(viewer.locator("main .pv-pages")).toBeVisible();
    await painted();
    report["テキスト表示からページ表示へ"] = `${Date.now() - t0} ms`;
    // 切り替えた後の mojilytics の数え直し（Content Script）が終わってから拡大する（重なると拡大の時間に入る）
    await viewer.waitForTimeout(3000);
    t0 = Date.now();
    await viewer.getByTestId("zoom-in").click();
    await painted();
    report["拡大（描き直す前まで）"] = `${Date.now() - t0} ms`;
    console.log(JSON.stringify(report, null, 2));
  });
}

// 大きな PDF（中身は 1 行だけで、ほかは乱数のバイト列。29 MB は拡張機能の上限の近く）。読み込みと pdf.js の時間・メモリーを見る
for (const mb of [29, 60, 100]) {
  test(`ビューアー: ${mb} MB の PDF`, async ({ context, origin }) => {
    const report: Report = { file: `pdf/padded-${mb}.pdf` };
    await openInViewer(context, origin, await pdfFile(origin, `padded-${mb}`), pdfShown, report, pdfLoaded);
    console.log(JSON.stringify(report, null, 2));
  });
}

/** 生成したテキスト（日本語の段落を chars 文字まで。常用外の漢字・異体字を含む） */
function largeText(chars: number): string {
  const sentences = [
    "教育のデジタル化を進めるために、学校の通信環境と端末の整備を計画的に行います。",
    "葛飾区の図書館では、地域の歴史に関する資料を集めて公開しています。",
    "鬱蒼とした森の中を歩くと、季節ごとに違う植物や鳥に出会えます。",
    "データの利活用にあたっては、個人情報の保護と安全管理を徹底します。",
    "髙橋さんは、駅前の商店街で毎月一回の朝市を開いています。",
    "The committee will review the proposal and report its findings next month.",
  ];
  const lines: string[] = [];
  let length = 0;
  for (let i = 0; length < chars; i++) {
    const line = `${i + 1}. ${sentences[i % sentences.length]}${sentences[(i * 7 + 3) % sentences.length]}`;
    lines.push(line);
    length += line.length + 1;
  }
  return lines.join("\n");
}

for (const chars of [1_000_000, 3_000_000]) {
  test(`ビューアー: 生成したテキスト（${chars.toLocaleString()} 文字）`, async ({ context, extensionId, origin }) => {
    const report: Report = { file: `text ${chars.toLocaleString()} 文字` };
    const file = { name: "large.txt", mimeType: "text/plain", buffer: Buffer.from(largeText(chars)) };
    const viewer = await openInViewer(context, origin, file, (v) => expect(v.locator("main pre")).toBeVisible({ timeout: 300_000 }), report);
    const panel = await openPanel(context, extensionId, viewer, report);
    await measureChars(panel, report);
    console.log(JSON.stringify(report, null, 2));
  });
}

test("ビューアー: 生成した Markdown（100 万文字）", async ({ context, extensionId, origin }) => {
  const report: Report = { file: "markdown 1,000,000 文字" };
  // 段落ごとに空行を入れ、20 段落ごとに見出しを入れる
  const md = largeText(1_000_000)
    .split("\n")
    .map((l, i) => (i % 20 === 0 ? `## 第${i / 20 + 1}節\n\n${l}` : l))
    .join("\n\n");
  const file = { name: "large.md", mimeType: "text/markdown", buffer: Buffer.from(md) };
  const viewer = await openInViewer(context, origin, file, (v) => expect(v.locator("main h2").first()).toBeVisible({ timeout: 300_000 }), report);
  const panel = await openPanel(context, extensionId, viewer, report);
  await measureChars(panel, report);
  console.log(JSON.stringify(report, null, 2));
});

/** 生成した Word の文書（chars 文字の段落。20 段落ごとに見出し、段落には段落番号） */
function largeDocx(chars: number): Buffer {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const body = largeText(chars)
    .split("\n")
    .map((l, i) => {
      const para = `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${esc(l.replace(/^\d+\. /, ""))}</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>（太字）</w:t></w:r></w:p>`;
      return i % 20 === 0 ? `<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>第${i / 20 + 1}節</w:t></w:r></w:p>${para}` : para;
    })
    .join("");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
      "word/_rels/document.xml.rels": strToU8(
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/></Relationships>`,
      ),
      "word/document.xml": strToU8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
      "word/styles.xml": strToU8(`<w:styles ${W}><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>`),
      "word/numbering.xml": strToU8(
        `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimalFullWidth"/><w:lvlText w:val="（%1）"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
      ),
    }),
  );
}

test("ビューアー: 生成した Word の文書（100 万文字）", async ({ context, extensionId, origin }) => {
  const report: Report = { file: "docx 1,000,000 文字" };
  const file = { name: "large.docx", mimeType: "", buffer: largeDocx(1_000_000) };
  const viewer = await openInViewer(context, origin, file, (v) => expect(v.locator("main h1").first()).toBeVisible({ timeout: 300_000 }), report);
  const panel = await openPanel(context, extensionId, viewer, report);
  await measureChars(panel, report);
  console.log(JSON.stringify(report, null, 2));
});
