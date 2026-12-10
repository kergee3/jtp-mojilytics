// 最後に表示していたタブの保存（spec 18.2）。chrome.storage.local は、保存した値を返すだけの仮のものに置き換える。

import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_TAB, loadLastTab, saveLastTab } from "@/src/shared/last-tab";

function stubStorage(stored: unknown) {
  const data: Record<string, unknown> = stored === undefined ? {} : { lastTab: stored };
  (globalThis as { chrome?: unknown }).chrome = {
    storage: {
      local: {
        get: async (key: string) => (key in data ? { [key]: data[key] } : {}),
        set: async (items: Record<string, unknown>) => void Object.assign(data, items),
      },
    },
  };
  return data;
}

afterEach(() => {
  delete (globalThis as { chrome?: unknown }).chrome;
});

describe("loadLastTab", () => {
  it("何も保存していなければ文字種のタブ", async () => {
    stubStorage(undefined);
    expect(DEFAULT_TAB).toBe("charTypes");
    expect(await loadLastTab()).toBe("charTypes");
  });

  it("保存したタブを読む", async () => {
    const data = stubStorage(undefined);
    await saveLastTab("phrases");
    expect(data.lastTab).toBe("phrases");
    expect(await loadLastTab()).toBe("phrases");
  });

  it("知らない値（なくしたタブなど）は文字種のタブにする", async () => {
    stubStorage("surfaces");
    expect(await loadLastTab()).toBe("charTypes");
    stubStorage(3);
    expect(await loadLastTab()).toBe("charTypes");
  });
});
