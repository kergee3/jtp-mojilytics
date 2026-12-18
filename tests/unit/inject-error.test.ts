import { describe, expect, it } from "vitest";
import { classifyInjectError, refineForFileAccess } from "@/src/shared/inject-error";

describe("classifyInjectError", () => {
  it.each([
    ["Error: Cannot access a chrome:// URL", undefined, "browserPage"],
    ["Error: Cannot access a chrome-extension:// URL of different extension", undefined, "browserPage"],
    ["Error: Cannot access contents of url \"about:blank\".", "about:blank", "browserPage"],
    ["Error: The extensions gallery cannot be scripted.", undefined, "webStore"],
    ["Error: Cannot access contents of the page.", "https://chromewebstore.google.com/detail/x", "webStore"],
    [
      'Error: Cannot access contents of url "file:///C:/a.html". Extension manifest must request permission to access this host.',
      undefined,
      "file",
    ],
    ["Error: Frame with ID 0 is showing error page", undefined, "errorPage"],
    [
      "Error: Cannot access contents of the page. Extension manifest must request permission to access the respective host.",
      undefined,
      "noPermission",
    ],
    ['Error: Cannot access contents of url "https://example.com/". Extension manifest must request permission', undefined, "noPermission"],
    ["Error: something else", undefined, "unknown"],
  ] as const)("%s", (error, url, expected) => {
    expect(classifyInjectError(error, url)).toBe(expected);
  });
});

describe("refineForFileAccess", () => {
  it("「ファイルの URL へのアクセスを許可する」がオンなら、判定を変えない", () => {
    expect(refineForFileAccess("noPermission", true, true)).toEqual({ kind: "noPermission", fileHint: false });
    expect(refineForFileAccess("noPermission", true, false)).toEqual({ kind: "noPermission", fileHint: false });
  });
  it("オフで、すべてのサイトを許可しているのに注入できないときは file:// とみなす", () => {
    expect(refineForFileAccess("noPermission", false, true)).toEqual({ kind: "file", fileHint: false });
  });
  it("オフで、すべてのサイトを許可していないときは、file:// の説明を足す", () => {
    expect(refineForFileAccess("noPermission", false, false)).toEqual({ kind: "noPermission", fileHint: true });
  });
  it("ほかの理由は変えない", () => {
    expect(refineForFileAccess("browserPage", false, true)).toEqual({ kind: "browserPage", fileHint: false });
    expect(refineForFileAccess("file", false, false)).toEqual({ kind: "file", fileHint: false });
  });
});
