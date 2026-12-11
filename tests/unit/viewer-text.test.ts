// ファイルビューアーのテキストの文字コードの判定（docs/viewer-spec.md）

import { describe, expect, it } from "vitest";
import { decodeText } from "@/viewer/loaders/text";

const TEXT = "日本語のテキスト。ABC 123";
const utf8 = (s: string) => new TextEncoder().encode(s);
// 「日本語のテキスト。ABC 123」の Shift_JIS と EUC-JP（Node.js には Shift_JIS・EUC-JP のエンコーダーがないので、バイト列で書く）
const SJIS = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea, 0x82, 0xcc, 0x83, 0x65, 0x83, 0x4c, 0x83, 0x58, 0x83, 0x67, 0x81, 0x42, 0x41, 0x42, 0x43, 0x20, 0x31, 0x32, 0x33]);
const EUCJP = new Uint8Array([0xc6, 0xfc, 0xcb, 0xdc, 0xb8, 0xec, 0xa4, 0xce, 0xa5, 0xc6, 0xa5, 0xad, 0xa5, 0xb9, 0xa5, 0xc8, 0xa1, 0xa3, 0x41, 0x42, 0x43, 0x20, 0x31, 0x32, 0x33]);

describe("decodeText", () => {
  it("BOM のない UTF-8", () => {
    expect(decodeText(utf8(TEXT))).toEqual({ text: TEXT, encoding: "utf-8", bom: false, replaced: false });
  });

  it("BOM 付きの UTF-8・UTF-16LE・UTF-16BE は BOM に従い、BOM は本文に入れない", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...utf8(TEXT)]))).toMatchObject({ text: TEXT, encoding: "utf-8", bom: true });
    const le = new Uint8Array([0xff, 0xfe, ...[...TEXT].flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])]);
    expect(decodeText(le)).toMatchObject({ text: TEXT, encoding: "utf-16le", bom: true });
    const be = new Uint8Array([0xfe, 0xff, ...[...TEXT].flatMap((c) => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 0xff])]);
    expect(decodeText(be)).toMatchObject({ text: TEXT, encoding: "utf-16be", bom: true });
  });

  it("UTF-8 として読めなければ Shift_JIS・EUC-JP を試す", () => {
    expect(decodeText(SJIS)).toEqual({ text: TEXT, encoding: "shift_jis", bom: false, replaced: false });
    expect(decodeText(EUCJP)).toEqual({ text: TEXT, encoding: "euc-jp", bom: false, replaced: false });
  });

  it("文字コードを指定すると、その文字コードで読む。読めないバイト列は U+FFFD にして、そのことを返す", () => {
    expect(decodeText(SJIS, "shift_jis")).toMatchObject({ text: TEXT, replaced: false });
    const wrong = decodeText(SJIS, "utf-8");
    expect(wrong.encoding).toBe("utf-8");
    expect(wrong.replaced).toBe(true);
    expect(wrong.text).toContain("�");
  });

  it("ASCII だけのファイルは UTF-8", () => {
    expect(decodeText(utf8("hello\nworld"))).toMatchObject({ text: "hello\nworld", encoding: "utf-8" });
  });
});
