// ビューアーで開かない、文字でないファイルの見分け方（viewer/loaders/binary.ts）

import { describe, expect, it } from "vitest";
import { binaryKind } from "@/viewer/loaders/binary";

const bytes = (...b: number[]) => new Uint8Array(b);
const utf8 = (s: string) => new TextEncoder().encode(s);

describe("binaryKind", () => {
  it("画像は MIME タイプか先頭のバイト列で見分ける。SVG は文字", () => {
    expect(binaryKind(utf8("abc"), "image/png")).toBe("image");
    expect(binaryKind(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13))).toBe("image");
    expect(binaryKind(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image");
    expect(binaryKind(utf8("GIF89a\x01\x00"))).toBe("image");
    expect(binaryKind(utf8("RIFF\x10\x00\x00\x00WEBPVP8 "))).toBe("image");
    expect(binaryKind(utf8("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml")).toBeNull();
  });

  it("音声・動画・圧縮ファイル・Office の文書は、画像でない文字でないファイル", () => {
    expect(binaryKind(utf8("abc"), "video/mp4")).toBe("other");
    expect(binaryKind(bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00))).toBe("other");
    expect(binaryKind(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1))).toBe("other");
    expect(binaryKind(bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d))).toBe("other");
    // 印の分からないファイルも、制御文字が多ければ文字でない
    let seed = 1;
    const noise = Array.from({ length: 4096 }, () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) >> 16) & 0xff);
    expect(binaryKind(bytes(...noise))).toBe("other");
  });

  it("文字のファイルは null。同じ字で始まる文章・BOM のない UTF-16・Shift_JIS も文字", () => {
    expect(binaryKind(utf8("ID3 タグについて\nRIFF の形式\n"))).toBeNull();
    expect(binaryKind(utf8("# 見出し\n\n本文\tタブ\r\n"), "text/markdown")).toBeNull();
    expect(binaryKind(bytes(...[..."Hello, world"].flatMap((c) => [c.charCodeAt(0), 0])))).toBeNull();
    expect(binaryKind(bytes(0x82, 0xa0, 0x82, 0xa2, 0x82, 0xa4, 0x0d, 0x0a))).toBeNull();
    expect(binaryKind(new Uint8Array())).toBeNull();
  });
});
