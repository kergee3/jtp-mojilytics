// 生成済みデータ（src/data/*.json）の検証。data:build 内の検証と同じ期待値を、コミットされたファイルに対して確認する。
import { describe, expect, it } from "vitest";
import classes from "@/src/data/kanji-classes.json";
import aj1 from "@/src/data/aj1-variants.json";

const count = (s: string) => [...s].length;

describe("kanji-classes.json", () => {
  it("教育漢字の学年別字数", () => {
    const grades = classes.edu as Record<string, string>;
    expect(Object.keys(grades).map((g) => count(grades[g]!))).toEqual([80, 160, 200, 202, 193, 191]);
  });
  it("常用漢字（2,136 字 + 許容字体 4 字）", () => {
    expect(count(classes.joyo)).toBe(2140);
  });
  it("JIS X 0213 の水準別字数", () => {
    const jis = classes.jis as Record<string, string>;
    expect(["1", "2", "3", "4"].map((l) => count(jis[l]!))).toEqual([2965, 3390, 1259, 2436]);
  });
  it("教育漢字はすべて常用漢字に含まれる", () => {
    const joyo = new Set(classes.joyo);
    for (const c of Object.values(classes.edu).join("")) expect(joyo.has(c), c).toBe(true);
  });
});

describe("aj1-variants.json", () => {
  const find = (b: string) => aj1.groups.find((g) => g.b === b);
  it("グループ数", () => {
    expect(aj1.groups.length).toBe(1207);
  });
  it("葛: E0101 が代表字、E0100 が異体字", () => {
    expect(find("葛")).toEqual({ b: "葛", r: 7652, m: [{ v: 0, c: 1481 }, { v: 1, c: 7652 }] });
  });
  it("侮: 互換漢字 U+FA30 が異体字のメンバーに結び付く", () => {
    const g = find("侮")!;
    const linked = g.m.find((m) => "s" in m);
    expect(linked?.s).toBe("\u{FA30}");
    expect(linked?.c).not.toBe(g.r);
  });
  it("崎・高は IVD で結び付いていないのでグループにしない", () => {
    expect(find("崎")).toBeUndefined();
    expect(find("高")).toBeUndefined();
  });
  it("どのグループも代表 CID がメンバーに含まれる", () => {
    for (const g of aj1.groups) expect(g.m.some((m) => m.c === g.r), g.b).toBe(true);
  });
});
