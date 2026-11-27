import { describe, expect, it } from "vitest";
import { classifyInjectError } from "@/src/shared/inject-error";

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
