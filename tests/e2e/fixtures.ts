/// <reference types="node" />
// E2E テストの共通部品: 拡張機能を読み込んだ Chromium、テスト用 HTML のサーバー、サイドパネルの操作。
// テスト用 HTML は tests/fixtures/ にある。単語・フレーズのタブのテスト用（wordlytics から移したもの）は tests/fixtures/word/ にあり、
// "word/basic.html" のように指定する。openPanel は文字種のタブ、openWords は単語のタブを開いて結果を待つ。

import { test as base, chromium, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

const ROOT = join(import.meta.dirname, "../..");
const EXTENSION_DIR = join(ROOT, ".output/chrome-mv3-e2e");
const FIXTURES_DIR = join(ROOT, "tests/fixtures");
/** ファイルビューアー（viewer/）のビルド。テスト用サーバーの /viewer/ で返す（npm run viewer:build で作る） */
const VIEWER_DIR = join(ROOT, ".output/viewer");
const VIEWER_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  png: "image/png",
  bcmap: "application/octet-stream",
  json: "application/json",
};

/**
 * PDF のフィクスチャー（spec 3.6）の作り方。tests/fixtures/pdf/<名前>.html を、Chromium の印刷（page.pdf()）で PDF にする。
 * バイナリをコミットしないため。ここに書いた名前は、印刷の設定を変える
 */
/** 上に題名、下にページ番号を付ける（ヘッダー・フッターの判定を確かめる） */
const HEADER_FOOTER: Parameters<Page["pdf"]>[0] = {
  displayHeaderFooter: true,
  headerTemplate: '<div style="font-size:10px;width:100%;text-align:center;font-family:sans-serif">みなと町だより　特集号</div>',
  footerTemplate: '<div style="font-size:10px;width:100%;text-align:center;font-family:sans-serif">- <span class="pageNumber"></span> -</div>',
  margin: { top: "60px", bottom: "60px", left: "50px", right: "50px" },
};
const PDF_OPTIONS: Record<string, Parameters<Page["pdf"]>[0]> = {
  "header-footer": HEADER_FOOTER,
  // ビューアーのテスト用（本文の長い版。mojilytics が本文を見つけられる）
  "long-header-footer": HEADER_FOOTER,
  // Chrome の印刷は、同じ PDF の中へのリンクの行き先を、上の余白の分だけ上にずらして書く。余白を 0 にして、行き先を見出しの位置に合わせる
  // （余白は HTML の側で取る）
  // 見出しからしおりを作る（ページ表示のサイドバーのしおり。docs/viewer-page-view.md 3.8）。Chrome はタグ付きの PDF にだけしおりを付ける
  links: { margin: { top: "0px", bottom: "50px", left: "50px", right: "50px" }, outline: true, tagged: true },
};

/** PDF の大きさの上限（MAX_PDF_BYTES）を少し超える大きさ（31MB） */
const TOO_LARGE_PDF_BYTES = 31 * 1024 * 1024;

/**
 * パスワード付きの PDF。暗号化の辞書の O・U を適当な値にすると、空のパスワードでは開けず、pdf.js はパスワードを求める
 * （ページの中身はないので、暗号化する文字列もない）
 */
function passwordPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>",
    `<< /Filter /Standard /V 1 /R 2 /O <${"ab".repeat(32)}> /U <${"cd".repeat(32)}> /P -4 >>`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 4 0 R /ID [<${"01".repeat(16)}> <${"01".repeat(16)}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/**
 * 1 ページに英語の 1 行だけがあり、ほかは乱数のバイト列（圧縮できない、どこからも使わないストリーム）で大きさを増やした PDF。
 * PDF の大きさの上限の近くでも、Content Script からパネルへ送れるか（メッセージの大きさ）を確かめる（性能の計測用）
 */
function paddedPdf(bytes: number): Buffer {
  const text = "BT /F1 24 Tf 72 720 Td (Padded PDF for the size limit) Tj ET";
  const objects: Buffer[] = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>"),
    Buffer.from(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
  ];
  const padding = randomBytes(Math.max(0, bytes - 1024));
  objects.push(Buffer.concat([Buffer.from(`<< /Length ${padding.length} >>\nstream\n`), padding, Buffer.from("\nendstream")]));
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  let length = parts[0]!.length;
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(length);
    const part = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from("\nendobj\n")]);
    parts.push(part);
    length += part.length;
  });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** PDF のフィクスチャーを作るブラウザー（拡張機能を読み込んだものとは別。最初に PDF を求められたときに起動する） */
let pdfBrowser: Promise<Browser> | null = null;
const pdfCache = new Map<string, Promise<Buffer>>();

/**
 * tests/fixtures/pdf/<name>.html を PDF にする（同じ名前は 1 回だけ作る）。
 * large-<ページ数> は、large.html?pages=<ページ数> を印刷する（性能の計測用）
 */
function pdfFixture(origin: string, name: string): Promise<Buffer> {
  let pdf = pdfCache.get(name);
  if (!pdf) {
    pdf = (async () => {
      pdfBrowser ??= chromium.launch(process.env.E2E_CHROMIUM_PATH ? { executablePath: process.env.E2E_CHROMIUM_PATH } : { channel: "chromium" });
      const page = await (await pdfBrowser).newPage();
      const large = /^large-(\d+)$/.exec(name);
      await page.goto(large ? `${origin}/pdf/large.html?pages=${large[1]}` : `${origin}/pdf/${name}.html`, { timeout: 120_000 });
      await page.evaluate(() => document.fonts.ready);
      const buffer = await page.pdf({ format: "A4", margin: { top: "50px", bottom: "50px", left: "50px", right: "50px" }, ...PDF_OPTIONS[name] });
      await page.close();
      return buffer;
    })();
    pdfCache.set(name, pdf);
  }
  return pdf;
}

/**
 * テスト用 HTML を返すサーバー。127.0.0.1 と localhost は別オリジンになるので、
 * HTML 内の {{CROSS_ORIGIN}} を http://localhost:<port> に置き換えてクロスオリジンの iframe を作る。
 * パスのクエリ文字列は無視する（?q=… を付けて URL の表示を確かめられる）。
 * pdf/<名前>.pdf は PDF のフィクスチャー（上の pdfFixture。password・too-large・padded-<MB> は、ここで作る）。
 * viewer/ はファイルビューアーのビルド（.output/viewer）。requests はパスごとの要求の数（PDF を読み直したかを確かめる）
 */
async function startServer(): Promise<{ server: Server; origin: string; requests: Map<string, number> }> {
  const requests = new Map<string, number>();
  const server = createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", "http://x");
      const name = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, "");
      if (name.includes("..")) throw new Error("bad path");
      requests.set(name, (requests.get(name) ?? 0) + 1);
      const port = (server.address() as AddressInfo).port;
      if (name.startsWith("viewer/")) {
        const file = name === "viewer/" ? "index.html" : name.slice("viewer/".length);
        const body = await readFile(join(VIEWER_DIR, file));
        const type = VIEWER_TYPES[file.slice(file.lastIndexOf(".") + 1)] ?? "application/octet-stream";
        res.writeHead(200, { "content-type": type }).end(body);
        return;
      }
      if (name.endsWith(".pdf")) {
        const base = name.replace(/^pdf\//, "").replace(/\.pdf$/, "");
        const pdf =
          base === "password"
            ? passwordPdf()
            : base === "too-large"
              ? Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(TOO_LARGE_PDF_BYTES, 0x20)])
              : /^padded-\d+$/.test(base)
                ? paddedPdf(Number(base.slice(7)) * 1024 * 1024)
                : await pdfFixture(`http://127.0.0.1:${port}`, base);
        res.writeHead(200, { "content-type": "application/pdf", "content-length": String(pdf.length) }).end(pdf);
        return;
      }
      const body = (await readFile(join(FIXTURES_DIR, name), "utf8")).replaceAll("{{CROSS_ORIGIN}}", `http://localhost:${port}`);
      const headers: Record<string, string> = {
        "content-type": name.endsWith(".js")
          ? "text/javascript; charset=utf-8"
          : name.endsWith(".md")
            ? "text/markdown; charset=utf-8"
            : name.endsWith(".txt")
              ? "text/plain; charset=utf-8"
              : "text/html; charset=utf-8",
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
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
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
  /** テスト用サーバーへの、パスごとの要求の数（"pdf/basic.pdf" など） */
  requests: Map<string, number>;
  /** テスト用 HTML を開き、そのタブを対象にしたサイドパネルを開く（文字種のタブの結果が出るまで待つ） */
  openPanel: (fixture: string) => Promise<{ target: Page; panel: Panel }>;
  /** テスト用 HTML を開き、そのタブを対象にしたサイドパネルを開いて、単語のタブの一覧が出るまで待つ */
  /** keepView を付けると、表示（クラウド｜一覧）を切り替えない（showWords） */
  openWords: (fixture: string, options?: { keepView?: boolean }) => Promise<{ target: Page; panel: Page }>;
};

/** テスト用 HTML を開き、そのタブを対象にしたサイドパネルを開く（結果は待たない） */
export async function openTarget(context: BrowserContext, extensionId: string, url: string): Promise<{ target: Page; panel: Page }> {
  const target = await context.newPage();
  await target.goto(url);
  const [sw] = context.serviceWorkers();
  const tabId = await sw!.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, url);
  expect(tabId, "テスト用ページのタブ").toBeDefined();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  return { target, panel };
}

/**
 * サイドパネルの単語のタブを開き（解析 Worker が起動する）、延べ語数が出るまで待つ。
 * 表示の既定はクラウド（spec 17 章）だが、一覧を確かめるテストが多いので「一覧」に切り替える
 * （選んだ表示は設定に保存するので、パネルを開き直しても一覧のまま）。keepView を付けると切り替えない
 */
export async function showWords(panel: Page, { timeout = 20_000, keepView = false }: { timeout?: number; keepView?: boolean } = {}) {
  await expect(panel.getByTestId("tab-words")).toBeVisible({ timeout });
  await panel.getByTestId("tab-words").click();
  await expect(panel.getByTestId("total-words")).toBeVisible({ timeout });
  if (!keepView) await panel.getByTestId("view-list").check();
}

/** 単語・フレーズの一覧の行の語（表示順） */
export async function listedWords(panel: Page): Promise<string[]> {
  return panel.locator("#tabpanel tbody tr[data-key]").evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.key!));
}

/** 単語・フレーズの一覧の行の回数（行がなければ 0） */
export async function countOf(panel: Page, key: string): Promise<number> {
  const row = panel.locator(`#tabpanel tbody tr[data-key="${key}"]`);
  return (await row.count()) ? Number(await row.getAttribute("data-count")) : 0;
}

export const test = base.extend<Fixtures, { serverInfo: { origin: string; requests: Map<string, number> } }>({
  serverInfo: [
    async ({}, use) => {
      const { server, origin, requests } = await startServer();
      await use({ origin, requests });
      server.close();
      await (await pdfBrowser)?.close();
      pdfBrowser = null;
      pdfCache.clear();
    },
    { scope: "worker" },
  ],
  origin: async ({ serverInfo }, use) => use(serverInfo.origin),
  requests: async ({ serverInfo }, use) => use(serverInfo.requests),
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
    // ビューアーの PDF は、テキスト表示で開く（既定はページ表示。docs/viewer-page-view.md 3.9）。ページ表示のテストは、自分で選ぶ
    await context.addInitScript(() => {
      try {
        if (!localStorage.getItem("mojilytics-viewer-pdf-view")) localStorage.setItem("mojilytics-viewer-pdf-view", "text");
      } catch {
        // 保存領域のないページ（拡張機能のページ以外の特別なページなど）
      }
    });
    // 初めて開いたときのタブは単語（2.2.0 から。spec 18.2）だが、多くのテストは文字種のタブから始まるものとして書いてあるので、
    // 前の版から更新した人と同じく、最後に表示していたタブを文字種にしておく。初めて開いたときのテストは、これを消してから開く
    let [sw] = context.serviceWorkers();
    sw ??= await context.waitForEvent("serviceworker");
    await sw.evaluate(() => chrome.storage.local.set({ lastTab: "charTypes" }));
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
      const { target, panel: page } = await openTarget(context, extensionId, `${origin}/${fixture}`);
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
  openWords: async ({ context, extensionId, origin }, use) => {
    await use(async (fixture, options) => {
      const opened = await openTarget(context, extensionId, `${origin}/${fixture}`);
      await showWords(opened.panel, options);
      return opened;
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
