// Phase 9: 単語の表の拡張（spec 9 章）。解析の前処理（異体字・半角カタカナ）、語と語の間の区切り、
// 複合語での役割、見出し語の読み。

import { beforeAll, describe, expect, it } from "vitest";
import { analyzeText } from "@/src/core/word/analyze";
import { prepare } from "@/src/core/word/ja-tokenizer";
import { breakOf, type TokenTable } from "@/src/core/word/token-table";
import { brief, loadAnalyzers, words } from "./analyzers";

let table: (text: string) => TokenTable;
beforeAll(async () => {
  const analyzers = await loadAnalyzers();
  table = (text) => analyzeText(text, analyzers);
});

/** 「表記:区切り」の並び */
function breaks(t: TokenTable): string[] {
  return Array.from(t.start, (_, i) => `${t.surfaces[t.surface[i]!]}:${t.brk[i]}`);
}

/** 表記 → 複合語での役割 */
function joins(t: TokenTable): Record<string, number> {
  return Object.fromEntries(Array.from(t.start, (_, i) => [t.surfaces[t.surface[i]!]!, t.join[i]!]));
}

/** 見出し語 → 読み */
function readings(t: TokenTable): Record<string, string> {
  return Object.fromEntries(t.lemmas.map((l, i) => [l, t.lemmaReadings[i]!]));
}

describe("解析の前処理（spec 9.3.1）", () => {
  it("異体字は見出し語で代表の字になり、表記は元のまま", async () => {
    expect(await brief("髙橋さんと高橋さん")).toEqual(["髙橋/高橋/固有名詞", "さん/さん/機能語(function)", "と/と/機能語(function)", "高橋/高橋/固有名詞", "さん/さん/機能語(function)"]);
    expect(await brief("國語")).toEqual(["國語/国語/名詞"]);
    expect((await brief("邉と邊と﨑")).filter((w) => !w.includes("function"))).toEqual(["邉/辺/名詞", "邊/辺/名詞", "﨑/崎/名詞"]);
  });

  it("BMP の外の異体字は BMP の代表の字にする（𠮟 → 叱）", async () => {
    expect((await brief("𠮟られた"))[0]).toBe("𠮟ら/叱る/動詞");
  });

  it("半角カタカナは全角にしてから解析する。濁点・半濁点は前の字と合わせる", async () => {
    expect((await brief("ｶﾞｲﾄﾞとｳﾞｧｲｵﾘﾝとﾊﾟﾝ")).filter((w) => !w.includes("function"))).toEqual(["ｶﾞｲﾄﾞ/ガイド/名詞", "ｳﾞｧｲｵﾘﾝ/ヴァイオリン/名詞", "ﾊﾟﾝ/パン/名詞"]);
  });

  it("置き換えた字の前後の語の位置が、元の文字列と合う", async () => {
    const text = "𠮷野家とｶﾞｲﾄﾞと葛\u{E0100}飾と髙橋";
    for (const w of words(table(text))) expect(text.slice(w.start, w.end)).toBe(w.surface);
    const surfaces = words(table(text)).map((w) => w.surface);
    expect(surfaces).toEqual(["𠮷野家", "と", "ｶﾞｲﾄﾞ", "と", "葛\u{E0100}飾", "と", "髙橋"]);
  });

  it("置き換えのない文字列は対応表を作らない", () => {
    expect(prepare("教育政策を進めた")).toBeNull();
    expect(prepare("髙")?.input).toBe("高");
  });
});

describe("語と語の間の区切り（spec 9.9）", () => {
  it("間の文字で区切りの強さを決める", () => {
    expect(["", " ", "  ", "、", "・", "-", "。", ". ", "! ", "\n", "。\n"].map(breakOf)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3]);
  });

  it("日本語: 続いている・読点・中点・句点", () => {
    expect(breaks(table("教育政策を進めた。学校は、教育・研究"))).toEqual(["教育:3", "政策:0", "を:0", "進め:0", "た:0", "学校:2", "は:0", "教育:1", "研究:1"]);
  });

  it("英語: 空白は続いている。文末のピリオドは文の区切り。略語のピリオドは語の中", () => {
    expect(breaks(table("learning analytics. Schools in the U.S. use it"))).toEqual([
      "learning:3",
      "analytics:0",
      "Schools:2",
      "in:0",
      "the:0",
      "U.S.:0",
      "use:0",
      "it:0",
    ]);
    // 短縮形は 2 語に分かれるが、間に何もないので続いている
    expect(breaks(table("I don't know"))).toEqual(["I:3", "do:0", "n't:0", "know:0"]);
  });

  it("日英の間は続いている（教育DX）。ブロックの境界は 3", () => {
    expect(breaks(table("教育DXの推進\nAI活用"))).toEqual(["教育:3", "DX:0", "の:0", "推進:0", "AI:3", "活用:0"]);
  });
});

describe("複合語での役割（spec 9.10）", () => {
  it("日本語: 名詞はどこでも、接頭詞は先頭だけ、接尾（化・区）は先頭以外。人名の接尾・助数詞・助詞は入れない", () => {
    const j = joins(table("再教育と情報化社会と葛飾区と田中さんと重要課題と2026年度"));
    expect(j).toMatchObject({ 再: 1, 教育: 2, 情報: 2, 化: 3, 社会: 2, 葛飾: 2, 区: 3, 田中: 2, さん: 0, 重要: 2, 課題: 2, 年度: 0, と: 0, "2026": 0 });
  });

  it("英語: NOUN・PROPN はどこでも、ADJ は先頭だけ。機能語は入れない", () => {
    const j = joins(table("natural language processing in New York is the best"));
    expect(j).toMatchObject({ natural: 1, language: 2, processing: 2, New: 2, York: 2, in: 0, is: 0, the: 0 });
  });
});

describe("見出し語の読み（spec 9.11）", () => {
  it("漢字とかなの見出し語の読み", () => {
    const r = readings(table("子供と子ども、出来る、できる、林檎、りんご、リンゴ"));
    expect(r).toMatchObject({ 子供: "コドモ", 子ども: "コドモ", 出来る: "デキル", できる: "デキル", 林檎: "リンゴ", りんご: "リンゴ", リンゴ: "リンゴ" });
  });

  it("読みの分からない語と英語の見出し語は空", () => {
    const r = readings(table("𩸽と school"));
    expect(r["𩸽"]).toBe("");
    expect(r["school"]).toBe("");
  });
});

describe("上位のノイズを除く（spec 9.5）", () => {
  /** 「表記/見出し語/品詞(種類)」のうち、指定した表記のもの */
  const of = async (text: string, surface: string) => (await brief(text)).filter((w) => w.startsWith(`${surface}/`));

  it("数字の直後の 月 は機能語。毎月・月曜 などの 月 はそのまま", async () => {
    expect(await of("2023年4月に始めた。", "月")).toEqual(["月/月/機能語(function)"]);
    expect(await of("毎月の会議。月が出た。", "月")).toEqual(["月/月/名詞"]);
    expect(joins(table("2023年4月"))["月"]).toBe(0);
  });

  it("温度の °C・°F の C・F は機能語（文末の C. も）。°のない C はそのまま", async () => {
    for (const [text, surface] of [["1.5 °C rise", "C"], ["2.7 °F warmer", "F"], ["by 2 °C.", "C."], ["about 3°C here", "C"]] as const) {
      const ws = await of(text, surface);
      expect(ws.length, text).toBe(1);
      expect(ws[0], text).toMatch(/\/機能語\(function\)$/);
    }
    expect((await of("Vitamin C is good.", "C"))[0]).not.toMatch(/機能語/);
  });

  it("序数（21st・19th）は数", async () => {
    expect((await of("the 21st century", "21st"))[0]).toMatch(/\(number\)$/);
    expect((await of("the 19th century", "19th"))[0]).toMatch(/\(number\)$/);
  });

  it("除外語に加えた語（ない・行う・よる、also・such・more・however など）は機能語", async () => {
    const kinds = async (text: string) => (await brief(text)).filter((w) => !w.includes("(function)") && !w.includes("(number)"));
    expect(await kinds("調査を行う。雨によると言わない。")).toEqual(["調査/調査/名詞", "雨/雨/名詞", "言わ/言う/動詞"]);
    expect(await kinds("However, such tools are also more useful.")).toEqual(["tools/tool/名詞", "useful/useful/形容詞"]);
    expect(await kinds("Then use it when and where you need it there.")).toEqual(["use/use/動詞", "need/need/動詞"]);
  });

  it("比較級・最上級の形容詞は複合語の前の語にならない（higher level）。原級はなる（high level）", () => {
    expect(joins(table("higher level"))["higher"]).toBe(0);
    expect(joins(table("the highest level"))["highest"]).toBe(0);
    expect(joins(table("high level"))["high"]).toBe(1);
  });
});
