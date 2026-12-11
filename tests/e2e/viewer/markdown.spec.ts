// ファイルビューアーの Markdown（docs/viewer-spec.md 4.2）。整形・無害化・日本語の改行の扱いと、mojilytics での分析

import { test, expect, showWords, countOf, waitUntilSettled } from "../fixtures";
import { openViewer, openPanelFor } from "./helpers";

const FENCE = "```";
const MARKDOWN = `# 見出しの題

日本語の文章をシス
テムで数える。**強調の語**
の後ろ。English words
continue here.

- 項目その一
- 項目その二

[リンクの文字](https://example.com/)

![外の画像](https://example.com/a.png)

<script>window.__xss = 1</script>
<img src="x" onerror="window.__xss = 2">
<p onclick="window.__xss = 3" style="color:red">属性を除く段落</p>

${FENCE}js
const 名前 = "改行を
残す";
${FENCE}
`;

const file = { name: "メモ.md", mimeType: "text/markdown", buffer: Buffer.from(MARKDOWN) };

test("Markdown を整形して表示し、HTML を無害化する。日本語どうしの改行は取り除き、コードの中は残す", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, file);
  const content = viewer.getByTestId("content");
  await expect(viewer.getByTestId("view-rendered")).toHaveAttribute("aria-pressed", "true");
  await expect(content.locator("h1")).toHaveText("見出しの題");
  await expect(content.locator("p").first()).toHaveText("日本語の文章をシステムで数える。強調の語の後ろ。English words\ncontinue here.");
  await expect(content.locator("li")).toHaveText(["項目その一", "項目その二"]);
  await expect(content.locator("pre code")).toHaveText('const 名前 = "改行を\n残す";');

  // リンクは新しいタブで開く。外の画像は読みに行かず、代わりの表示（数えない）にする
  await expect(content.locator("a")).toHaveAttribute("target", "_blank");
  await expect(content.locator("img")).toHaveCount(0);
  // （Markdown の画像と、ファイルの中の HTML の <img>）
  await expect(content.locator(".image-skipped")).toHaveText(["［画像: 外の画像］", "［画像］"]);
  await expect(content.locator(".image-skipped").first()).toHaveAttribute("data-mojilytics-ui", "");

  // スクリプト・イベント属性・style 属性を除く
  await expect(content.locator("script")).toHaveCount(0);
  await expect(content.getByText("属性を除く段落")).not.toHaveAttribute("onclick", /./);
  await expect(content.getByText("属性を除く段落")).not.toHaveAttribute("style", /./);
  expect(await viewer.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  // 「元の文字」はファイルのままを表示する
  await viewer.getByTestId("view-source").click();
  await expect(viewer.getByTestId("view-source")).toHaveAttribute("aria-pressed", "true");
  await expect(content.locator("pre.text-body")).toHaveText(MARKDOWN);
  await viewer.getByTestId("view-rendered").click();
  await expect(content.locator("h1")).toHaveText("見出しの題");
});

test("整形した Markdown を mojilytics で分析する。「元の文字」に切り替えると記号も数える", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, file);
  const panel = await openPanelFor(context, extensionId, viewer);

  // 改行で切れた語もつながる。画像の代わりの表示は数えない
  await showWords(panel);
  expect(await countOf(panel, "システム")).toBe(1);
  await panel.getByTestId("tab-search").click();
  const input = panel.getByTestId("search-input");
  const count = panel.getByTestId("search-count");
  await input.fill("画像");
  await expect(count).toHaveText("見つかりません");
  await input.fill("**");
  await expect(count).toHaveText("見つかりません");

  // 表示を切り替えると、mojilytics は「ページが変更されました」と知らせる
  await waitUntilSettled(viewer);
  await viewer.getByTestId("view-source").click();
  await expect(panel.getByTestId("changed")).toContainText("ページが変更されました");
  await panel.getByTestId("analyze").click();
  await expect(panel.getByTestId("changed")).toHaveCount(0);
  await input.fill("**");
  await expect(count).toHaveText("1 / 2 件");
});
