// 設定の読み込み（spec 18.3）。2.0.0 で単語の項目を足しても、1.3.0 で保存した設定がそのまま読めることを確かめる。
// chrome.storage.sync は、保存した値を返すだけの仮のものに置き換える。

import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "@/src/shared/settings";
import { DEFAULT_HIGHLIGHT_COLORS } from "@/src/core/highlight-classes";

/** chrome.storage.sync の代わり。stored を "settings" の値として持つ */
function stubStorage(stored: unknown) {
  const data: Record<string, unknown> = stored === undefined ? {} : { settings: stored };
  (globalThis as { chrome?: unknown }).chrome = {
    storage: {
      sync: {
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

describe("loadSettings", () => {
  it("1.3.0 で保存した設定は、値を変えずに読み、足した単語の項目（2.0.0）と PDF の項目（2.1.0）は既定の値にする", async () => {
    // 1.3.0 の設定画面で、すべての項目を既定から変えて保存したもの
    const saved = {
      includeRuby: true,
      includeHidden: true,
      spaceInTotal: true,
      colors: { ...DEFAULT_HIGHLIGHT_COLORS, nonJoyo: "#123456", aj1: "#abcdef" },
      glyphStyle: "serif",
      searchJpVariants: true,
      panelSize: "xlarge",
    };
    stubStorage(structuredClone(saved));
    expect(await loadSettings()).toEqual({
      ...saved,
      includeFunction: false,
      includeNumbers: false,
      mergeSpellingVariants: false,
      cloudPalette: DEFAULT_SETTINGS.cloudPalette,
      listView: "cloud",
      pdfHeaderFooter: false,
    });
  });

  it("何も保存していなければ既定の値", async () => {
    stubStorage(undefined);
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("保存して読み込むと、単語の項目も同じ値に戻る", async () => {
    stubStorage(undefined);
    const next = { ...DEFAULT_SETTINGS, includeFunction: true, mergeSpellingVariants: true, cloudPalette: "night" as const, listView: "list" as const };
    await saveSettings(next);
    expect(await loadSettings()).toEqual(next);
  });

  it("2.0.0 で保存した「複合語を 1 語にする」（autoCompounds。2.2.0 でなくした）は読み捨てる", async () => {
    stubStorage({ ...DEFAULT_SETTINGS, includeFunction: true, autoCompounds: false });
    expect(await loadSettings()).toEqual({ ...DEFAULT_SETTINGS, includeFunction: true });
  });
});
