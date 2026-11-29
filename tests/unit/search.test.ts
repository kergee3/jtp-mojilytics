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

describe("日本の異体字も同一視（設定でオンにしたときだけ。spec 5.6）", () => {
  const jp = { jpVariants: true };
  const hitsOf = (text: string, query: string, o: Partial<SearchOptions> = {}) => {
    const options = opts(o);
    return search(text, normalizeText(text, options), query, options).hits;
  };

  it("既定（オフ）では、人名の異体字・旧字体を区別する", () => {
    expect(find("髙橋さんと高橋さん", "高橋")).toEqual(["高橋"]);
    expect(find("國と国", "国")).toEqual(["国"]);
  });

  it("オンにすると、人名・地名の異体字、新字体・旧字体、互換漢字も一致する", () => {
    expect(find("髙橋さんと高橋さん", "高橋", jp)).toEqual(["髙橋", "高橋"]);
    expect(find("渡辺・渡邊・渡邉", "渡辺", jp)).toEqual(["渡辺", "渡邊", "渡邉"]);
    expect(find("長﨑と長嵜と長崎", "長崎", jp)).toEqual(["長﨑", "長嵜", "長崎"]);
    expect(find("國と国", "國", jp)).toEqual(["國", "国"]);
    expect(find("\u{FA19}社と神社", "神社", jp)).toEqual(["\u{FA19}社", "神社"]);
  });

  it("サロゲートペアの字（𠮷）でも元の位置を正しく返す", () => {
    expect(find("𠮷野家と吉野家", "吉野", jp)).toEqual(["𠮷野", "吉野"]);
    expect(find("𠮷野家と吉野家", "𠮷野", jp)).toEqual(["𠮷野", "吉野"]);
  });

  it("違う字は同一視しない（斎/斉、埼/崎）", () => {
    expect(find("斎藤と斉藤", "斎藤", jp)).toEqual(["斎藤"]);
    expect(find("埼玉と崎玉", "埼玉", jp)).toEqual(["埼玉"]);
  });

  it("「異体字を同一視」がオフなら、日本の異体字も同一視しない", () => {
    expect(find("髙橋と高橋", "高橋", { ...jp, variants: false })).toEqual(["高橋"]);
  });

  it("日本の異体字の同一視によって一致したヒットに印を付ける", () => {
    expect(hitsOf("髙橋と高橋と葛\u{E0100}", "高橋", jp).map((h) => h.jpVariant ?? false)).toEqual([true, false]);
    // AJ1 の異体字（IVS）だけの違いは、日本の異体字による一致ではない
    expect(hitsOf("葛\u{E0100}と葛", "葛", jp).map((h) => h.jpVariant ?? false)).toEqual([false, false]);
    // 正規表現でも判定する
    expect(hitsOf("髙田と高田", "高.", { ...jp, regex: true }).map((h) => h.jpVariant ?? false)).toEqual([true, false]);
    // オフのときは印を付けない
    expect(hitsOf("髙橋と高橋", "高橋").map((h) => h.jpVariant ?? false)).toEqual([false]);
  });
});
