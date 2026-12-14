// ファイルビューアーの Word の文書（docs/viewer-spec.md 4.7）の、DOM に依存しない部品。形式の見分け・段落番号の書式・記号フォントの字。
// 文書の組み立て（DOMParser と要素を使う）は E2E（tests/e2e/viewer/docx.spec.ts）で確かめる

import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { bulletText, formatNumber, numberLabel, symbolText, wordFormat } from "@/viewer/loaders/docx-format";

const zip = zipSync({ "a.txt": new Uint8Array([0x61]) });
const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
const text = new TextEncoder().encode("ただの文字");

describe("wordFormat", () => {
  it("名前か MIME タイプが Word で、中身が ZIP なら docx", () => {
    expect(wordFormat("報告.docx", "", zip)).toBe("docx");
    expect(wordFormat("報告.DOCM", "", zip)).toBe("docx");
    expect(wordFormat("ひな形.dotx", "", zip)).toBe("docx");
    expect(wordFormat("名前なし", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", zip)).toBe("docx");
  });

  it("名前で分からない ZIP は zip（中を見て決める）", () => {
    expect(wordFormat("資料", "", zip)).toBe("zip");
    expect(wordFormat("表.xlsx", "", zip)).toBe("zip");
  });

  it("古い Word の文書・パスワード付きの文書・壊れた文書を見分ける", () => {
    expect(wordFormat("古い.doc", "", ole)).toBe("legacy");
    expect(wordFormat("古い", "application/msword", ole)).toBe("legacy");
    // パスワード付きの docx は OLE の入れ物に入る
    expect(wordFormat("秘密.docx", "", ole)).toBe("encrypted");
    expect(wordFormat("壊れた.docx", "", text)).toBe("broken");
  });

  it("Word の文書でなければ null（.doc でも中身が文字なら、文字として開く）", () => {
    expect(wordFormat("メモ.txt", "text/plain", text)).toBeNull();
    expect(wordFormat("メモ.doc", "", text)).toBeNull();
    expect(wordFormat("表.xls", "", ole)).toBeNull();
  });
});

describe("formatNumber", () => {
  it("数字・ローマ数字・アルファベット", () => {
    expect(formatNumber(3, "decimal")).toBe("3");
    expect(formatNumber(7, "decimalZero")).toBe("07");
    expect(formatNumber(12, "decimalFullWidth")).toBe("１２");
    expect(formatNumber(14, "upperRoman")).toBe("XIV");
    expect(formatNumber(4, "lowerRoman")).toBe("iv");
    expect(formatNumber(2, "upperLetter")).toBe("B");
    expect(formatNumber(28, "lowerLetter")).toBe("bb");
    expect(formatNumber(22, "ordinal")).toBe("22nd");
    expect(formatNumber(13, "ordinal")).toBe("13th");
  });

  it("囲み数字は範囲を超えたら数字", () => {
    expect(formatNumber(1, "decimalEnclosedCircle")).toBe("①");
    expect(formatNumber(20, "decimalEnclosedCircle")).toBe("⑳");
    expect(formatNumber(21, "decimalEnclosedCircle")).toBe("21");
    expect(formatNumber(3, "decimalEnclosedParen")).toBe("⑶");
    expect(formatNumber(2, "decimalEnclosedFullstop")).toBe("⒉");
  });

  it("漢数字・大字・1 字ずつの漢字", () => {
    expect(formatNumber(1, "japaneseCounting")).toBe("一");
    expect(formatNumber(10, "japaneseCounting")).toBe("十");
    expect(formatNumber(21, "japaneseCounting")).toBe("二十一");
    expect(formatNumber(110, "japaneseCounting")).toBe("百十");
    expect(formatNumber(1000, "japaneseCounting")).toBe("千");
    expect(formatNumber(10000, "japaneseCounting")).toBe("一万");
    expect(formatNumber(12, "japaneseLegal")).toBe("壱拾弐");
    expect(formatNumber(105, "ideographDigital")).toBe("一〇五");
  });

  it("アイウエオ・イロハ・十干・十二支", () => {
    expect(formatNumber(1, "aiueoFullWidth")).toBe("ア");
    expect(formatNumber(6, "aiueoFullWidth")).toBe("カ");
    expect(formatNumber(1, "aiueo")).toBe("ｱ");
    expect(formatNumber(3, "irohaFullWidth")).toBe("ハ");
    expect(formatNumber(3, "iroha")).toBe("ﾊ");
    expect(formatNumber(2, "ideographTraditional")).toBe("乙");
    expect(formatNumber(3, "ideographZodiac")).toBe("寅");
  });

  it("並びを超えたら初めに戻る。分からない書式は数字", () => {
    expect(formatNumber(47, "aiueoFullWidth")).toBe("ア");
    expect(formatNumber(11, "ideographTraditional")).toBe("甲");
    expect(formatNumber(5, "custom")).toBe("5");
    expect(formatNumber(5, "bullet")).toBe("");
  });

  it("イロハの全角と半角は同じ数", () => {
    for (let n = 1; n <= 47; n++) expect(formatNumber(n, "iroha"), String(n)).not.toBe("");
    expect(formatNumber(48, "iroha")).toBe("ｲ");
    expect(formatNumber(48, "irohaFullWidth")).toBe("イ");
  });
});

describe("numberLabel", () => {
  it("%1〜%9 を段階ごとの番号と書式で置き換える", () => {
    expect(numberLabel("第%1条", [3], ["decimalFullWidth"])).toBe("第３条");
    expect(numberLabel("（%1）", [2], ["decimalFullWidth"])).toBe("（２）");
    expect(numberLabel("%1.%2.", [2, 4], ["decimal", "decimal"])).toBe("2.4.");
    expect(numberLabel("%1-%2", [2, 1], ["upperRoman", "lowerLetter"])).toBe("II-a");
  });

  it("isLgl は上の段階の番号も数字で書く", () => {
    expect(numberLabel("%1.%2", [2, 3], ["upperRoman", "decimal"], true)).toBe("2.3");
  });
});

describe("記号フォントの字", () => {
  it("Symbol・Wingdings の私用領域の字を普通の字にする", () => {
    expect(symbolText("", "Symbol")).toBe("•");
    expect(symbolText("", "Wingdings")).toBe("▪");
    expect(symbolText("", "Wingdings")).toBe("➢");
    expect(symbolText("", "Wingdings")).toBe("●");
    expect(symbolText("", "Wingdings")).toBe("✓");
    // 分からない字は •
    expect(symbolText("", "Wingdings")).toBe("•");
  });

  it("記号フォントでなければ、私用領域の字だけを置き換える", () => {
    expect(symbolText("本文", "ＭＳ 明朝")).toBe("本文");
    expect(symbolText("", undefined)).toBe("•");
  });

  it("箇条書きの Courier New の o は ○。普通の文字の o は変えない", () => {
    expect(bulletText("o", "Courier New")).toBe("○");
    expect(bulletText("・", "ＭＳ 明朝")).toBe("・");
    expect(symbolText("o", "Courier New")).toBe("o");
  });
});
