/// <reference types="node" />
// E2E テストの共通部品: 拡張機能を読み込んだ Chromium、テスト用 HTML のサーバー、サイドパネルの操作。

import { test as base, chromium, expect, type BrowserContext, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

const ROOT = join(import.meta.dirname, "../..");
const EXTENSION_DIR = join(ROOT, ".output/chrome-mv3-e2e");
const FIXTURES_DIR = join(ROOT, "tests/fixtures");

/**
 * テスト用 HTML を返すサーバー。127.0.0.1 と localhost は別オリジンになるので、
 * HTML 内の {{CROSS_ORIGIN}} を http://localhost:<port> に置き換えてクロスオリジンの iframe を作る。
 * パスのクエリ文字列は無視する（?q=… を付けて URL の表示を確かめられる）。
 */
async function startServer(): Promise<{ server: Server; origin: string }> {
  const server = createServer(async (req, res) => {
    try {
      const name = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname).replace(/^\/+/, "");
      if (name.includes("..")) throw new Error("bad path");
      const port = (server.address() as AddressInfo).port;
      const body = (await readFile(join(FIXTURES_DIR, name), "utf8")).replaceAll("{{CROSS_ORIGIN}}", `http://localhost:${port}`);
      const headers: Record<string, string> = {
        "content-type": name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8",
      };
      // csp- で始まるファイルは、スタイルを一切許可しない CSP で返す（ハイライトのスタイルが CSP に妨げられないかを確かめる）。
      // csp-strict- で始まるファイルは、iframe・フォントを含めてすべてを禁止する（異体字ポップアップの iframe を確かめる）
      if (name.startsWith("csp-strict-")) headers["content-security-policy"] = "default-src 'none'";
      else if (name.startsWith("csp-")) headers["content-security-policy"] = "style-src 'none'";
      res.writeHead(200, headers).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

export interface Panel {
  page: Page;
  /** 文字種の文字数（data-char-type 行の値） */
  count(type: string): Promise<number>;
  total(): Promise<number>;
  space(): Promise<number>;
}

type Fixtures = {
  context: BrowserContext;
  extensionId: string;
  origin: string;
  /** テスト用 HTML を開き、そのタブを対象にしたサイドパネルを開く */
  openPanel: (fixture: string) => Promise<{ target: Page; panel: Panel }>;
};

export const test = base.extend<Fixtures, { serverInfo: { origin: string } }>({
  serverInfo: [
    async ({}, use) => {
      const { server, origin } = await startServer();
      await use({ origin });
      server.close();
    },
    { scope: "worker" },
  ],
  origin: async ({ serverInfo }, use) => use(serverInfo.origin),
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      headless: true,
      // 拡張機能を読み込むには、ヘッドレス専用のシェルではなく Chromium 本体（新しいヘッドレスモード）を使う。
      // E2E_CHROMIUM_PATH を指定したときは、そのブラウザーを使う
      ...(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : { channel: "chromium" }),
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
    });
    // コピーした内容をテストで読めるようにする
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    sw ??= await context.waitForEvent("serviceworker");
    await use(new URL(sw.url()).host);
  },
  openPanel: async ({ context, extensionId, origin }, use) => {
    await use(async (fixture) => {
      const target = await context.newPage();
      const url = `${origin}/${fixture}`;
      await target.goto(url);
      const [sw] = context.serviceWorkers();
      const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, url);
      expect(tabId, "テスト用ページのタブ").toBeDefined();
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
      await expect(page.getByTestId("total")).toBeVisible();
      const num = async (selector: string) => Number((await page.locator(selector).innerText()).replace(/[^\d]/g, ""));
      const panel: Panel = {
        page,
        count: (type) => num(`tr[data-char-type="${type}"] [data-field="count"]`),
        total: () => num(`[data-testid="total"]`),
        space: () => num(`[data-field="space"]`),
      };
      return { target, panel };
    });
  },
});

/**
 * ページの読み込み完了から、文字の変化を自動で数え直す時間（content.ts の SETTLE_AFTER_LOAD_MS）が過ぎるまで待つ。
 * この後の変化は「ページが変更されました」と通知される
 */
export async function waitUntilSettled(target: Page) {
  await target.waitForFunction(
    () => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      return !!nav && nav.loadEventEnd > 0 && performance.now() - nav.loadEventEnd > 3000;
    },
    undefined,
    { polling: 100, timeout: 10_000 },
  );
}

export { expect };
