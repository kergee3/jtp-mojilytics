// ファイルビューアーの戻る・進むとページ番号（docs/viewer-spec.md 3.2）の、DOM に依存しない部分。
// スクロールと表示は E2E（tests/e2e/viewer/navigation.spec.ts）で確かめる

import { describe, expect, it } from "vitest";
import { JumpHistory, lastAtOrAbove, parsePageNumber } from "@/viewer/history";

describe("JumpHistory", () => {
  it("移動する前の位置に戻り、戻る前の位置に進む", () => {
    const h = new JumpHistory<string>();
    expect(h.canBack).toBe(false);
    expect(h.canForward).toBe(false);
    expect(h.back("A")).toBeUndefined();

    h.push("A"); // A から B へ移動
    h.push("B"); // B から C へ移動
    expect(h.canBack).toBe(true);
    expect(h.back("C")).toBe("B");
    expect(h.back("B")).toBe("A");
    expect(h.canBack).toBe(false);
    expect(h.forward("A")).toBe("B");
    expect(h.forward("B")).toBe("C");
    expect(h.canForward).toBe(false);
    expect(h.forward("C")).toBeUndefined();
  });

  it("戻った後で別の場所へ移動すると、進む先は消える。手でスクロールした位置は、戻るときに進む先として覚える", () => {
    const h = new JumpHistory<string>();
    h.push("A");
    expect(h.back("B をスクロールした先")).toBe("A");
    expect(h.forward("A")).toBe("B をスクロールした先");
    expect(h.back("B2")).toBe("A");
    h.push("A"); // A から D へ移動
    expect(h.canForward).toBe(false);
    expect(h.back("D")).toBe("A");
  });

  it("覚えるのは limit 件まで（古いものから消す）。clear ですべて消す", () => {
    const h = new JumpHistory<number>(2);
    h.push(1);
    h.push(2);
    h.push(3);
    expect(h.back(4)).toBe(3);
    expect(h.back(3)).toBe(2);
    expect(h.canBack).toBe(false);
    h.clear();
    expect(h.canForward).toBe(false);
  });
});

describe("lastAtOrAbove", () => {
  const tops = [-500, -10, 0, 120, 900];
  const at = (y: number) => lastAtOrAbove((i) => tops[i]!, tops.length, y);
  it("上端が y 以下の最後のもの", () => {
    expect(at(0)).toBe(2);
    expect(at(119)).toBe(2);
    expect(at(120)).toBe(3);
    expect(at(5000)).toBe(4);
    expect(at(-600)).toBe(-1);
    expect(lastAtOrAbove(() => 0, 0, 10)).toBe(-1);
  });
});

describe("parsePageNumber", () => {
  it("全角の数字も受け付け、1〜ページ数に収める。数でなければ null", () => {
    expect(parsePageNumber("12", 30)).toBe(12);
    expect(parsePageNumber(" ２ ", 30)).toBe(2);
    expect(parsePageNumber("99", 30)).toBe(30);
    expect(parsePageNumber("0", 30)).toBe(1);
    expect(parsePageNumber("-3", 30)).toBe(1);
    expect(parsePageNumber("", 30)).toBeNull();
    expect(parsePageNumber("abc", 30)).toBeNull();
  });
});
