// ファイルビューアーの戻る・進むとページ番号（docs/viewer-spec.md 3.2）。ページの中へのリンクとページ番号で移動した後、
// ツールバーの ← → とキーボードの ← → で戻る・進む

import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { openViewer, pdfFile } from "./helpers";

/** 要素の上端がツールバーのすぐ下にあるか */
function nearTop(target: Locator) {
  return target.evaluate((el) => {
    const bar = document.querySelector<HTMLElement>(".toolbar")!.getBoundingClientRect().bottom;
    const top = el.getBoundingClientRect().top;
    return top >= bar - 1 && top <= bar + 40;
  });
}

const scrollY = (viewer: Page) => viewer.evaluate(() => window.scrollY);

test("PDF: リンクとページ番号で移動した後、← → のボタンとキーで戻る・進む。ページ番号の欄はスクロールに合わせて変わる", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "links"));
  const back = viewer.getByTestId("nav-back");
  const forward = viewer.getByTestId("nav-forward");
  const pageInput = viewer.getByTestId("page-input");
  await expect(viewer.getByTestId("pdf-info")).toHaveText("/ 3 ページ");
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
  await expect(pageInput).toHaveValue("1");

  // リンクで 2 ページの「まとめ」へ。ページ番号の欄は 2 になる
  const heading = viewer.locator('.pdf-page[data-page="2"] p').filter({ hasText: /^まとめ$/ });
  const page3 = viewer.locator('.pdf-page[data-page="3"]');
  await viewer.locator(".pdf-body").getByRole("link", { name: "まとめの節へ移る" }).click();
  await expect.poll(() => nearTop(heading)).toBe(true);
  await expect(pageInput).toHaveValue("2");
  await expect(back).toBeEnabled();
  await expect(forward).toBeDisabled();

  // ← で、リンクを押した位置（ページの先頭）に戻る。→ でまた進む
  await viewer.keyboard.press("ArrowLeft");
  await expect.poll(() => scrollY(viewer)).toBeLessThan(2);
  await expect(pageInput).toHaveValue("1");
  await expect(back).toBeDisabled();
  await expect(forward).toBeEnabled();
  await viewer.keyboard.press("ArrowRight");
  await expect.poll(() => nearTop(heading)).toBe(true);
  await expect(forward).toBeDisabled();

  // ページ番号を入れて Enter で、そのページの先頭へ。全角の数字も受け付ける
  const page1 = viewer.locator('.pdf-page[data-page="1"]');
  await pageInput.fill("１");
  await pageInput.press("Enter");
  await expect.poll(() => nearTop(page1)).toBe(true);
  await expect(pageInput).toHaveValue("1");
  await expect(pageInput).not.toBeFocused(); // ← → で戻れるように、入力欄から出る
  // 入力欄の中の ← は、戻るに使わない（字の間を動く）。Esc で入れかけの番号を捨てる
  await pageInput.fill("2");
  const before = await scrollY(viewer);
  await pageInput.press("ArrowLeft");
  expect(await scrollY(viewer)).toBe(before);
  await pageInput.press("Escape");
  await expect(pageInput).toHaveValue("1");

  // ボタンでも戻る: ページ番号で移動する前の「まとめ」へ
  await back.click();
  await expect.poll(() => nearTop(heading)).toBe(true);
  await expect(pageInput).toHaveValue("2");
  await forward.click();
  await expect.poll(() => nearTop(page1)).toBe(true);
  // ページ数より大きい番号は最後のページ。短い最後のページで、先頭まで動かせなくても、番号は最後のページにする
  await pageInput.fill("99");
  await pageInput.press("Enter");
  await expect(pageInput).toHaveValue("3");
  expect(await page3.evaluate((el) => el.getBoundingClientRect().top < window.innerHeight)).toBe(true);
  expect(await viewer.evaluate(() => location.hash)).toBe("");
});

test("Markdown: 見出しへのリンクの後で戻る・進む。表示を切り替えたら覚えた位置は消す。テキストでは出さない", async ({ context, origin }) => {
  const paragraphs = Array.from({ length: 80 }, (_, i) => `段落${i + 1}の文章です。`).join("\n\n");
  // 見出しをツールバーのすぐ下まで動かせるよう、見出しの後にも段落を置く
  const markdown = `# 題\n\n[末尾へ](#末尾)\n\n${paragraphs}\n\n## 末尾\n\n${paragraphs}\n`;
  const viewer = await openViewer(context, origin, { name: "長いメモ.md", mimeType: "text/markdown", buffer: Buffer.from(markdown) });
  const back = viewer.getByTestId("nav-back");
  const forward = viewer.getByTestId("nav-forward");
  await expect(viewer.getByTestId("page-input")).toHaveCount(0); // ページ番号は PDF だけ
  await expect(back).toBeDisabled();

  await viewer.getByTestId("content").getByRole("link", { name: "末尾へ" }).click();
  await expect.poll(() => nearTop(viewer.locator("#user-content-末尾"))).toBe(true);
  await back.click();
  await expect.poll(() => scrollY(viewer)).toBeLessThan(2);
  await viewer.keyboard.press("ArrowRight");
  await expect.poll(() => nearTop(viewer.locator("#user-content-末尾"))).toBe(true);
  // Alt+← などほかのキーとの組み合わせは使わない（ブラウザーに任せる）。ここでは Shift+← で確かめる
  const before = await scrollY(viewer);
  await viewer.keyboard.press("Shift+ArrowLeft");
  expect(await scrollY(viewer)).toBe(before);

  // 「文字だけ」にすると戻る・進むは押せず（ボタンは同じ場所に残る）、「書式あり」に戻すと覚えた位置は消えている
  await viewer.getByTestId("view-source").click();
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
  await viewer.getByTestId("view-rendered").click();
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();

  await viewer.getByTestId("file-input").setInputFiles({ name: "メモ.txt", mimeType: "text/plain", buffer: Buffer.from("テキスト") });
  await expect(viewer.getByTestId("file-name")).toHaveText("メモ.txt");
  // テキストのファイルでも戻る・進むは出す（押せない）
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();
});

test("PDF: スクロールしても、ページの区切りの番号はツールバーの裏に隠れる（手前に出ない）", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, await pdfFile(origin, "links"));
  const pageBreak = viewer.locator('.pdf-page[data-page="2"] .page-break');
  // 区切りの番号（中央）がツールバーの高さの真ん中に来るまでスクロールし、そこでいちばん手前の要素を見る
  const front = await pageBreak.evaluate((el) => {
    const bar = document.querySelector<HTMLElement>(".toolbar")!;
    const r = el.getBoundingClientRect();
    const barMiddle = bar.getBoundingClientRect().top + bar.offsetHeight / 2;
    window.scrollBy({ top: r.top + r.height / 2 - barMiddle, behavior: "instant" });
    const box = el.getBoundingClientRect();
    return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest(".toolbar, .page-break")?.className;
  });
  expect(front).toBe("toolbar");
});
