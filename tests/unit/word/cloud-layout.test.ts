// Phase 14: ワードクラウドの配置（spec 17 章）。文字の幅は、決まった幅を返す仮の関数で測る。

import { describe, expect, it } from "vitest";
import {
  FILL,
  GROW_FONT_RATIO,
  fontRange,
  fontSizes,
  layoutCloud,
  MAX_FONT_SHARE,
  MIN_FONT,
  MIN_REGION_RATIO,
  REGION_RATIO,
  regionHeight,
  type CloudItem,
  type CloudLayout,
} from "@/src/core/word/cloud-layout";

/** 仮の幅: 日本語の字は 1 em、それ以外は 0.6 em */
const measure = (text: string, fontSize: number) => [...text].reduce((w, ch) => w + (/[　-鿿]/.test(ch) ? 1 : 0.6), 0) * fontSize;

/** 回数の多い順の n 語（2〜4 字の日本語と、4〜9 字の英語を交互に） */
function sampleItems(n: number): CloudItem[] {
  return Array.from({ length: n }, (_, i) => ({
    text: i % 2 ? `w${"o".repeat(i % 6)}rd${i % 10}` : `語${"字".repeat(i % 3)}${String.fromCharCode(0x4e00 + i)}`,
    count: Math.max(1, Math.round(400 / (i + 1))),
  }));
}

/** 置いた語の外接矩形（余白を含まない） */
function rects(layout: CloudLayout) {
  return layout.words.map((w) => ({ x0: w.x - w.width / 2, x1: w.x + w.width / 2, y0: w.y - w.height / 2, y1: w.y + w.height / 2 }));
}

describe("文字の大きさ", () => {
  it("回数の平方根に応じて、最も少ない語を 12px、最も多い語を maxFont にする（整数の px）", () => {
    // 25 回: 12 + 36 × (5 - 1) / (10 - 1) = 28
    expect(fontSizes([100, 25, 1], 12, 48)).toEqual([48, 28, 12]);
    expect(fontSizes([100, 30, 1], 12, 48)).toEqual([48, 30, 12]);
    // 回数が 4 倍なら、平方根では 2 倍
    const [a, b, c] = fontSizes([1, 4, 9], 10, 30);
    expect([a, b, c]).toEqual([10, 20, 30]);
  });

  it("すべて同じ回数なら、最も少ない語と最も多い語の中間の大きさ", () => {
    expect(fontSizes([3, 3, 3], 12, 48)).toEqual([30, 30, 30]);
    expect(fontSizes([3, 3], 12, 20)).toEqual([16, 16]);
    expect(fontSizes([], 12, 48)).toEqual([]);
  });

  it("倍率から、最も少ない語と最も多い語の大きさ（4 倍の幅。12px と 20px より小さくしない）", () => {
    expect(fontRange(1)).toEqual([12, 48]);
    expect(fontRange(2)).toEqual([24, 96]);
    expect(fontRange(0.5)).toEqual([12, 24]);
    expect(fontRange(0.1)).toEqual([12, 20]);
  });
});

describe("領域の高さ", () => {
  it("渡した高さを、幅の 0.5〜1.5 倍に収める。渡さなければ幅の 1.5 倍", () => {
    expect(regionHeight(400, 500)).toBe(500);
    expect(regionHeight(400, 100)).toBe(400 * MIN_REGION_RATIO);
    expect(regionHeight(400, 2000)).toBe(400 * REGION_RATIO);
    expect(regionHeight(400, undefined)).toBe(400 * REGION_RATIO);
  });
});

describe("領域を埋める", () => {
  /** 置いた語の外接矩形の面積の合計 */
  const area = (l: CloudLayout) => l.words.reduce((sum, w) => sum + w.width * w.height, 0);

  it("広い領域ほど、最も少ない語も最も多い語も大きく描く", () => {
    const items = sampleItems(80);
    const small = layoutCloud(items, { width: 320, height: 400, measure });
    const large = layoutCloud(items, { width: 800, height: 900, measure });
    expect(small.skipped).toEqual([]);
    expect(large.skipped).toEqual([]);
    expect(large.minFont).toBeGreaterThan(small.minFont);
    expect(large.maxFont).toBeGreaterThan(small.maxFont);
    expect(large.minFont).toBeGreaterThan(MIN_FONT);
  });

  it("語の面積が領域の FILL 近くになり、縦の領域も使う", () => {
    const items = sampleItems(80);
    for (const [width, height] of [
      [320, 400],
      [800, 500],
      [800, 900],
    ] as const) {
      const l = layoutCloud(items, { width, height, measure });
      expect(l.skipped).toEqual([]);
      // 余白（GAP）を含まない面積なので、FILL より少し小さい
      expect(area(l) / (width * height)).toBeGreaterThan(FILL * 0.6);
      expect(l.height).toBeLessThanOrEqual(height);
      expect(l.height).toBeGreaterThan(height * 0.75);
    }
  });

  it("置いた語の上下で切り詰めても、領域の高さ近くまで埋める（足りなければ語を大きくして置き直す）", () => {
    const items = sampleItems(100);
    for (const [width, height] of [
      [300, 450],
      [480, 500],
      [480, 700],
      [800, 600],
    ] as const) {
      const l = layoutCloud(items, { width, height, measure });
      expect(l.skipped).toEqual([]);
      expect(l.height / height, `${width}×${height}`).toBeGreaterThan(0.95);
      expect(l.height).toBeLessThanOrEqual(height);
      // 最も多い語は幅の 1/8 まで。最も少ない語を 12px より大きくしたなら、最も多い語との比は GROW_FONT_RATIO 以上
      expect(l.maxFont).toBeLessThanOrEqual(Math.max(20, Math.round(width * MAX_FONT_SHARE)));
      if (l.minFont > MIN_FONT) expect(l.maxFont / l.minFont).toBeGreaterThanOrEqual(GROW_FONT_RATIO);
    }
  });

  it("語が少なければ、最も多い語を幅の 1/8 より大きくしない", () => {
    const l = layoutCloud(sampleItems(3), { width: 800, height: 900, measure });
    expect(l.maxFont).toBeLessThanOrEqual(800 * MAX_FONT_SHARE);
    expect(l.words[0]!.fontSize).toBe(l.maxFont);
  });

  it("見えている高さに置けない語が残れば、幅の 1.5 倍の高さまで使う", () => {
    const items = sampleItems(100);
    const l = layoutCloud(items, { width: 200, height: 100, measure });
    expect(l.height).toBeGreaterThan(200 * MIN_REGION_RATIO);
    expect(l.height).toBeLessThanOrEqual(200 * REGION_RATIO);
  });
});

describe("配置", () => {
  const width = 320;
  const items = sampleItems(100);
  const layout = layoutCloud(items, { width, measure });

  it("語どうしが重ならない", () => {
    const rs = rects(layout);
    expect(rs.length).toBeGreaterThan(50);
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i]!;
        const b = rs[j]!;
        const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(overlap, `${layout.words[i]!.text} と ${layout.words[j]!.text}`).toBe(false);
      }
  });

  it("領域（幅 × 幅の 1.5 倍を、上下で切り詰めたもの）の外に出ない", () => {
    expect(layout.width).toBe(width);
    expect(layout.height).toBeLessThanOrEqual(width * REGION_RATIO);
    for (const r of rects(layout)) {
      expect(r.x0).toBeGreaterThanOrEqual(0);
      expect(r.y0).toBeGreaterThanOrEqual(0);
      expect(r.x1).toBeLessThanOrEqual(layout.width);
      expect(r.y1).toBeLessThanOrEqual(layout.height);
    }
  });

  it("同じ入力なら同じ配置になる", () => {
    expect(layoutCloud(items, { width, measure })).toEqual(layout);
  });

  it("最も多い語を中心に置き、置いた語と置けなかった語で入力のすべて。結果は入力の順", () => {
    const first = layout.words[0]!;
    expect(first.index).toBe(0);
    expect(first.fontSize).toBe(layout.maxFont);
    expect(first.x).toBe(width / 2);
    expect(layout.skipped).toEqual([]);
    expect(layout.words.length + layout.skipped.length).toBe(100);
    const indexes = layout.words.map((w) => w.index);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it("狭い領域では置けない語を省き、その数を返す。大きい語を先に置く", () => {
    const narrow = layoutCloud(items, { width: 100, measure });
    expect(narrow.skipped.length).toBeGreaterThan(0);
    expect(narrow.words.length + narrow.skipped.length).toBe(100);
    expect(narrow.words[0]!.index).toBe(0);
    expect(narrow.skipped).toEqual([...narrow.skipped].sort((a, b) => a - b));
  });

  it("領域より長い語は、収まる大きさまで小さくする。12px でも収まらなければ省く", () => {
    const long = layoutCloud(
      [
        { text: "x".repeat(20), count: 10 },
        { text: "y".repeat(60), count: 1 },
      ],
      { width: 200, measure },
    );
    expect(long.words.map((w) => w.index)).toEqual([0]);
    expect(long.words[0]!.width).toBeLessThanOrEqual(200 - 8);
    expect(long.words[0]!.fontSize).toBeLessThan(long.maxFont);
    expect(long.words[0]!.fontSize).toBeGreaterThanOrEqual(MIN_FONT);
    expect(long.skipped).toEqual([1]);
  });

  it("語がなければ高さ 0", () => {
    expect(layoutCloud([], { width, measure })).toEqual({ words: [], skipped: [], width, height: 0, minFont: 0, maxFont: 0 });
  });

  it("minFont と maxFont を渡すと、その大きさで置く", () => {
    const fixed = layoutCloud(items, { width, measure, minFont: 12, maxFont: 30 });
    expect([fixed.minFont, fixed.maxFont]).toEqual([12, 30]);
    expect(fixed.words[0]!.fontSize).toBe(30);
  });

  it("100 語の配置が 100 ms 以内（置けない語が多い狭い幅も）", () => {
    layoutCloud(items, { width, measure }); // 準備運転
    for (const w of [480, 320, 160]) {
      const t = performance.now();
      const result = layoutCloud(items, { width: w, measure });
      const ms = performance.now() - t;
      console.info(`幅 ${w}px: ${ms.toFixed(1)} ms（${result.words.length} 語を配置）`);
      expect(ms).toBeLessThan(100);
    }
  });
});
