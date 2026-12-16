// 最後に表示していたタブの保存（spec 18.2）。chrome.storage.local は、保存した値を返すだけの仮のものに置き換える。

import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_TAB, keepTabOnUpdate, loadLastTab, saveLastTab } from "@/src/shared/last-tab";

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
  it("何も保存していなければ（入れて初めて開いたとき）単語のタブ（2.2.0 から。それまでは文字種）", async () => {
    stubStorage(undefined);
    expect(DEFAULT_TAB).toBe("words");
    expect(await loadLastTab()).toBe("words");
  });

  it("保存したタブを読む", async () => {
    const data = stubStorage(undefined);
    await saveLastTab("phrases");
    expect(data.lastTab).toBe("phrases");
    expect(await loadLastTab()).toBe("phrases");
  });

  it("知らない値（なくしたタブなど）は既定の単語のタブにする", async () => {
    stubStorage("surfaces");
    expect(await loadLastTab()).toBe("words");
    stubStorage(3);
    expect(await loadLastTab()).toBe("words");
  });
});

describe("keepTabOnUpdate", () => {
  it("前の版から更新して、何も保存していなければ、前の版の既定の文字種のタブを保存する", async () => {
    const data = stubStorage(undefined);
    await keepTabOnUpdate();
    expect(data.lastTab).toBe("charTypes");
    expect(await loadLastTab()).toBe("charTypes");
  });

  it("保存したタブがあれば変えない", async () => {
    const data = stubStorage("kanji");
    await keepTabOnUpdate();
    expect(data.lastTab).toBe("kanji");
  });
});
