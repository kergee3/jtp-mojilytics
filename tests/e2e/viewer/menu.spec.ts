// ファイルビューアーのメニュー（docs/viewer-spec.md 3.1）。ツールバーの左端は mojilytics のアイコンだけで、押すか Alt+M でメニューを
// 開く。ファイルを開く（Alt+O）・貼り付けて開く・このアプリについて・ライセンス表記・プライバシーポリシー・ストアへのリンクを並べ、
// ページの下のリンク（フッター）は置かない

import type { BrowserContext } from "@playwright/test";
import { test, expect } from "../fixtures";

const ITEMS = ["ファイルを開く", "貼り付けて開く", "このアプリについて", "ライセンス表記", "プライバシーポリシー", "mojilytics（Chrome ウェブストア）"];
const STORE = "https://chromewebstore.google.com/detail/mojilytics/epcmppfebmjfkbknhhleepkcfelpglmf";

/** ファイルを選ぶ画面を開いた回数を数える（本物の画面はテストで閉じられないので、すぐ閉じたことにする） */
async function openViewer(context: BrowserContext, origin: string) {
  const viewer = await context.newPage();
  await viewer.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__picks = 0;
    w.showOpenFilePicker = async () => {
      w.__picks = (w.__picks as number) + 1;
      throw new DOMException("閉じた", "AbortError");
    };
  });
  await viewer.goto(`${origin}/viewer/index.html`);
  await viewer.bringToFront();
  return viewer;
}
const picks = (viewer: import("@playwright/test").Page) => viewer.evaluate(() => (window as unknown as { __picks: number }).__picks);

test("ツールバーの左端はアイコンのメニューだけ。Alt+M で開き、↑ ↓ Home End で移り、Esc で閉じる。ページの下のリンクはない", async ({
  context,
  origin,
}) => {
  const viewer = await openViewer(context, origin);
  const button = viewer.getByTestId("app-menu");
  await expect(button).toHaveAccessibleName("メニュー");
  await expect(button).toHaveAttribute("aria-keyshortcuts", "Alt+M");
  // ファイルを開く前は、アイコンの右に名前を出す（開いた後は読み上げだけ。text.spec.ts）
  await expect(viewer.getByTestId("app-name")).toHaveText("mojilytics ビューアー");
  await expect(viewer.getByTestId("app-name")).toBeVisible();
  await expect(viewer.locator("footer")).toHaveCount(0);
  await expect(viewer.getByText("ソースコード")).toHaveCount(0);
  await expect(viewer.getByRole("menu")).toHaveCount(0);

  await viewer.keyboard.press("Alt+M");
  const menu = viewer.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  for (const name of ITEMS) await expect(menu.getByRole("menuitem", { name, exact: true })).toHaveCount(1);
  await expect(menu.getByRole("separator")).toHaveCount(1);
  const focused = () => viewer.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? document.activeElement?.textContent);
  await expect.poll(focused).toBe("open-file");
  await viewer.keyboard.press("ArrowDown");
  await expect.poll(focused).toBe("open-paste");
  await viewer.keyboard.press("ArrowUp");
  await viewer.keyboard.press("ArrowUp");
  await expect.poll(focused).toBe("mojilytics（Chrome ウェブストア）");
  await viewer.keyboard.press("Home");
  await expect.poll(focused).toBe("open-file");
  await viewer.keyboard.press("End");
  await expect.poll(focused).toBe("mojilytics（Chrome ウェブストア）");
  await viewer.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute("aria-expanded", "false");

  // Alt+M でも閉じる。メニューの外を押しても閉じる
  await viewer.keyboard.press("Alt+M");
  await expect(menu).toBeVisible();
  await viewer.keyboard.press("Alt+M");
  await expect(menu).toHaveCount(0);
  await button.click();
  await expect(menu).toBeVisible();
  await viewer.mouse.click(600, 400);
  await expect(menu).toHaveCount(0);

  // リンクは新しいタブで開く
  await button.click();
  await expect(menu.getByRole("menuitem", { name: "ライセンス表記" })).toHaveAttribute("href", "./licenses.html");
  await expect(menu.getByRole("menuitem", { name: "プライバシーポリシー" })).toHaveAttribute("href", /PRIVACY\.md#/);
  await expect(menu.getByRole("menuitem", { name: "mojilytics（Chrome ウェブストア）" })).toHaveAttribute("href", STORE);
  for (const link of await menu.locator("a").all()) await expect(link).toHaveAttribute("target", "_blank");
});

test("Alt+O とメニューの「ファイルを開く」で、ファイルを選ぶ画面を開く。Ctrl+O はブラウザーに任せる", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin);
  await viewer.keyboard.press("Alt+O");
  await expect.poll(() => picks(viewer)).toBe(1);
  // メニューを開いていても、Alt+O でメニューを閉じて開く
  await viewer.getByTestId("app-menu").click();
  await viewer.keyboard.press("Alt+O");
  await expect.poll(() => picks(viewer)).toBe(2);
  await expect(viewer.getByRole("menu")).toHaveCount(0);
  await viewer.getByTestId("app-menu").click();
  await viewer.getByRole("menuitem", { name: "ファイルを開く" }).click();
  await expect.poll(() => picks(viewer)).toBe(3);
  await expect(viewer.getByRole("menu")).toHaveCount(0);
  // Ctrl+O はページで止めない（Chrome の「ファイルを開く」）
  const prevented = await viewer.evaluate(() => {
    const e = new KeyboardEvent("keydown", { key: "o", code: "KeyO", ctrlKey: true, cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  expect(prevented).toBe(false);
  expect(await picks(viewer)).toBe(3);
});

test("「このアプリについて」は画面の上に重ねて出し、ストアへのリンクがある。Esc で閉じるとメニューのボタンに戻る", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin);
  await viewer.getByTestId("app-menu").click();
  await viewer.getByRole("menuitem", { name: "このアプリについて" }).click();
  const about = viewer.getByTestId("about");
  await expect(about).toBeVisible();
  await expect(about.getByRole("heading", { name: "mojilytics ビューアー" })).toBeVisible();
  await expect(about.getByTestId("about-store")).toHaveAttribute("href", STORE);
  await expect(about).toContainText("Alt+O");
  await expect(about.getByTestId("about-close")).toBeFocused();
  // 開いている間は Alt+M でメニューを開かない
  await viewer.keyboard.press("Alt+M");
  await expect(viewer.getByRole("menu")).toHaveCount(0);
  await viewer.keyboard.press("Escape");
  await expect(about).toBeHidden();
  await expect(viewer.getByTestId("app-menu")).toBeFocused();
  // 「閉じる」でも閉じる
  await viewer.getByTestId("app-menu").click();
  await viewer.getByRole("menuitem", { name: "このアプリについて" }).click();
  await about.getByTestId("about-close").click();
  await expect(about).toBeHidden();
});
