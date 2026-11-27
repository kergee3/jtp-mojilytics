import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEARCH_OPTIONS,
  SearchError,
  contextOf,
  normalizeQuery,
  normalizeText,
  search,
  type SearchOptions,
} from "@/src/core/search";

const VS17 = "\u{E0100}";
const opts = (o: Partial<SearchOptions> = {}): SearchOptions => ({ ...DEFAULT_SEARCH_OPTIONS, ...o });

/** text から query を探し、ヒットした元の文字列の一覧を返す */
function find(text: string, query: string, o: Partial<SearchOptions> = {}) {
  const options = opts(o);
  const { hits } = search(text, normalizeText(text, options), query, options);
  return hits.map((h) => text.slice(h.start, h.end));
}

describe("normalizeText", () => {
  it("IVS を取り除き、直前の文字の範囲に含める", () => {
    const text = "葛" + VS17 + "飾";
    const n = normalizeText(text, opts());
    expect(n.text).toBe("葛飾");
    expect(n.starts).toEqual([0, 3]);
    expect(n.ends).toEqual([3, 4]); // 葛(1) + VS(2) = 3
  });
  it("異体字を同一視しないときは変えない", () => {
    const text = "葛" + VS17;
    expect(normalizeText(text, opts({ variants: false })).text).toBe(text);
  });
  it("半角カナと濁点を 1 文字にまとめる", () => {
    const n = normalizeText("ｶﾞｷﾞ", opts({ width: true }));
    expect(n.text).toBe("ガギ");
    expect(n.starts).toEqual([0, 2]);
    expect(n.ends).toEqual([2, 4]);
  });
  it("全角英数字・全角空白を半角に", () => {
    expect(normalizeText("ＡＢＣ１２３　！", opts({ width: true })).text).toBe("ABC123 !");
  });
  it("カタカナをひらがなに", () => {
    expect(normalizeText("カタカナヴヷ", opts({ kana: true })).text).toBe("かたかなゔヷ");
  });
});

describe("normalizeQuery（正規表現）", () => {
  it("全角記号はメタ文字にしない", () => {
    expect(normalizeQuery("（Ａ）", opts({ width: true, regex: true }))).toBe("（A）");
  });
});

describe("search", () => {
  it("異体字を同一視: 葛 で 葛+IVS も見つかり、範囲は IVS を含む", () => {
    expect(find("葛飾の葛" + VS17 + "と", "葛")).toEqual(["葛", "葛" + VS17]);
  });
  it("異体字を同一視: 侮 で 侮 U+FA30 も見つかる", () => {
    expect(find("侮と\u{FA30}", "侮")).toEqual(["侮", "\u{FA30}"]);
    expect(find("侮と\u{FA30}", "\u{FA30}")).toEqual(["侮", "\u{FA30}"]);
  });
  it("異体字を同一視しない: 葛 は 葛+IVS の途中には一致しない", () => {
    expect(find("葛飾の葛" + VS17, "葛", { variants: false })).toEqual(["葛"]);
    expect(find("葛" + VS17, "葛" + VS17, { variants: false })).toEqual(["葛" + VS17]);
    expect(find("侮と\u{FA30}", "侮", { variants: false })).toEqual(["侮"]);
  });
  it("ひらがな/カタカナ同一視", () => {
    expect(find("カタカナとかたかな", "かたかな")).toEqual(["かたかな"]);
    expect(find("カタカナとかたかな", "かたかな", { kana: true })).toEqual(["カタカナ", "かたかな"]);
  });
  it("全角/半角同一視（半角カナを含む）", () => {
    expect(find("ＡＢＣとabc", "abc")).toEqual(["abc"]);
    expect(find("ＡＢＣとabc", "abc", { width: true })).toEqual(["ＡＢＣ", "abc"]);
    expect(find("ｶﾞｲﾄﾞ", "ガイド", { width: true })).toEqual(["ｶﾞｲﾄﾞ"]);
    expect(find("ｶﾞｲﾄﾞ", "がいど", { width: true, kana: true })).toEqual(["ｶﾞｲﾄﾞ"]);
  });
  it("大文字/小文字", () => {
    expect(find("ABC abc", "abc")).toEqual(["ABC", "abc"]);
    expect(find("ABC abc", "abc", { caseSensitive: true })).toEqual(["abc"]);
  });
  it("正規表現", () => {
    expect(find("長崎と長野と長岡", "長[崎岡]", { regex: true })).toEqual(["長崎", "長岡"]);
    expect(find("a1b22c333", "\\d+", { regex: true })).toEqual(["1", "22", "333"]);
    expect(find("abc", "x*", { regex: true })).toEqual([]); // 空文字列への一致は数えない
  });
  it("正規表現でない検索語の記号はそのまま探す", () => {
    expect(find("a.b axb", "a.b")).toEqual(["a.b"]);
  });
  it("不正な正規表現は SearchError", () => {
    const o = opts({ regex: true });
    expect(() => search("abc", normalizeText("abc", o), "(", o)).toThrow(SearchError);
  });
  it("空の検索語は 0 件", () => {
    expect(find("abc", "")).toEqual([]);
  });
});

describe("contextOf", () => {
  it("前後の文字を返す（サロゲートペアの途中で切らない）", () => {
    const text = "𠮷野家の牛丼と𠮷野家";
    const c = contextOf(text, { start: 6, end: 8 }, 3);
    expect(c).toEqual({ before: "家の牛", match: "丼と", after: "𠮷野家" });
  });
});
