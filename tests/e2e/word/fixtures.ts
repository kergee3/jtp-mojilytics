/// <reference types="node" />
// 単語・フレーズのタブの E2E テストの共通部品（wordlytics の tests/e2e/fixtures.ts から流用）。
// テスト用 HTML は tests/fixtures/word/ から返す。openPanel はサイドパネルを開いて単語のタブに切り替え、一覧が出るまで待つ。

import { test as base, chromium, expect, type BrowserContext, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

const ROOT = join(import.meta.dirname, "../../..");
const EXTENSION_DIR = join(ROOT, ".output/chrome-mv3-e2e");
const FIXTURES_DIR = join(ROOT, "tests/fixtures/word");

/**
 * テスト用 HTML を返すサーバー。127.0.0.1 と localhost は別オリジンになるので、
 * HTML 内の {{CROSS_ORIGIN}} を http://localhost:<port> に置き換えてクロスオリジンの iframe を作る。
 * パスのクエリ文字列は無視する。
 */
async function startServer(): Promise<{ server: Server; origin: string }> {
  const server = createServer(async (req, res) => {
    try {
      const name = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname).replace(/^\/+/, "");
      if (name.includes("..")) throw new Error("bad path");
      const port = (server.address() as AddressInfo).port;
      const body = (await readFile(join(FIXTURES_DIR, name), "utf8")).replaceAll("{{CROSS_ORIGIN}}", `http://localhost:${port}`);
      const type = name.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8";
      res.writeHead(200, { "content-type": type }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

type Fixtures = {
  context: BrowserContext;
  extensionId: string;
  origin: string;
  /** テスト用 HTML を開き、そのタブを対象にしたサイドパネルを開いて、単語のタブの一覧が表示されるまで待つ */
  openPanel: (fixture: string) => Promise<{ target: Page; panel: Page }>;
};

/** サイドパネルの単語のタブを開き（解析 Worker が起動する）、延べ語数が出るまで待つ */
export async function showWords(panel: Page, timeout = 20_000) {
  await expect(panel.getByTestId("tab-words")).toBeVisible({ timeout });
  await panel.getByTestId("tab-words").click();
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout });
}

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
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
      await showWords(panel);
      return { target, panel };
    });
  },
});

/** 一覧の行の単語（表示順） */
export async function listedWords(panel: Page): Promise<string[]> {
  return panel.locator("#tabpanel tbody tr[data-key]").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.key!));
}

/** 一覧の行の回数（行がなければ 0） */
export async function countOf(panel: Page, key: string): Promise<number> {
  const row = panel.locator(`#tabpanel tbody tr[data-key="${key}"]`);
  return (await row.count()) ? Number(await row.getAttribute("data-count")) : 0;
}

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
