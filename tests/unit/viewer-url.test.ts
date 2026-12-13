// ファイルビューアーの URL の入力（docs/viewer-spec.md 4.3）。読み込み（fetch）は E2E（tests/e2e/viewer/url.spec.ts）で確かめる

import { expect, it } from "vitest";
import { fetchFile, isLocalPath, parseUrl, UrlLoadError } from "@/viewer/loaders/url";

it("parseUrl: http・https だけ受け付け、スキームがなければ https:// を付ける", () => {
  expect(parseUrl(" https://example.com/a.md ")?.href).toBe("https://example.com/a.md");
  expect(parseUrl("http://example.com/a.txt")?.href).toBe("http://example.com/a.txt");
  expect(parseUrl("example.com/資料.pdf")?.href).toBe("https://example.com/%E8%B3%87%E6%96%99.pdf");
  expect(parseUrl("javascript:alert(1)")).toBeNull();
  expect(parseUrl("file:///C:/a.txt")).toBeNull();
  expect(parseUrl("data:text/plain,abc")).toBeNull();
  expect(parseUrl("")).toBeNull();
  expect(parseUrl("https://")).toBeNull();
});

it("fetchFile: https のページから http の URL は読みに行かない", async () => {
  await expect(fetchFile("http://example.com/a.txt", "https:")).rejects.toSatisfy(
    (e) => e instanceof UrlLoadError && e.failure.reason === "insecure",
  );
  await expect(fetchFile("ftp://example.com/a.txt", "https:")).rejects.toSatisfy((e) => e instanceof UrlLoadError && e.failure.reason === "invalid");
});

it("isLocalPath: パソコンの中のファイルのパス（引用符付きも）と file:// の URL", () => {
  expect(isLocalPath('"C:\\webapp\\note\\a.md"')).toBe(true);
  expect(isLocalPath("c:/notes/a.md")).toBe(true);
  expect(isLocalPath("\\\\server\\share\\a.md")).toBe(true);
  expect(isLocalPath("/home/me/a.md")).toBe(true);
  expect(isLocalPath("~/a.md")).toBe(true);
  expect(isLocalPath("file:///C:/a.md")).toBe(true);
  expect(isLocalPath("https://example.com/a.md")).toBe(false);
  expect(isLocalPath("example.com/a.md")).toBe(false);
});

it("fetchFile: パスは読みに行かず、開き方を案内する", async () => {
  await expect(fetchFile('"C:\\webapp\\a.md"', "https:")).rejects.toSatisfy((e) => e instanceof UrlLoadError && e.failure.reason === "localPath");
});
