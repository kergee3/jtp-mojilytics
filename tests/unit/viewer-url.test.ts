// ファイルビューアーの URL の入力（docs/viewer-spec.md 4.3）。読み込み（fetch）は E2E（tests/e2e/viewer/url.spec.ts）で確かめる

import { expect, it } from "vitest";
import { fetchFile, parseUrl, UrlLoadError } from "@/viewer/loaders/url";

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
