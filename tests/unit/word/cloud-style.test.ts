// Phase 14: ワードクラウドの配色と、画像に保存する SVG（spec 17 章）。

import { describe, expect, it } from "vitest";
import {
  CLOUD_PALETTES,
  COLORFUL,
  GRADIENT_FROM,
  GRADIENT_TO,
  NIGHT,
  PALETTE_BACKGROUND,
  POS_COLORS,
  cloudSvgMarkup,
  contrastRatio,
  mixColor,
  wordColors,
} from "@/src/core/word/cloud-style";
import { DEFAULT_SETTINGS } from "@/src/shared/settings";

describe("配色", () => {
  it("既定はカラフル。選択肢は カラフル・夜空・グラデーション・品詞", () => {
    expect(DEFAULT_SETTINGS.cloudPalette).toBe("colorful");
    expect(CLOUD_PALETTES.map(([, label]) => label)).toEqual(["カラフル", "夜空", "グラデーション", "品詞"]);
  });

  it("どの配色の色も、背景とのコントラスト比が 4.5:1 以上（グラデーションは途中の色も）", () => {
    const gradient = Array.from({ length: 21 }, (_, i) => mixColor(GRADIENT_FROM, GRADIENT_TO, i / 20));
    const sets: [string, string[]][] = [
      [PALETTE_BACKGROUND.colorful, COLORFUL],
      [PALETTE_BACKGROUND.night, NIGHT],
      [PALETTE_BACKGROUND.gradient, gradient],
      [PALETTE_BACKGROUND.pos, Object.values(POS_COLORS)],
    ];
    for (const [bg, colors] of sets) for (const c of colors) expect(contrastRatio(c, bg), `${c} / ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21);
  });

  const rows = [
    { pos: "名詞", count: 100 },
    { pos: "動詞", count: 25 },
    { pos: "用語", count: 9 },
    { pos: "機能語", count: 1 },
  ] as const;

  it("カラフル・夜空は順位の順に色をくり返す。隣の順位の語は違う色", () => {
    const many = Array.from({ length: 10 }, () => ({ pos: "名詞" as const, count: 1 }));
    const colors = wordColors("colorful", "words", many);
    expect(colors.slice(0, 8)).toEqual(COLORFUL);
    expect(colors[8]).toBe(COLORFUL[0]);
    for (let i = 1; i < colors.length; i++) expect(colors[i]).not.toBe(colors[i - 1]);
    expect(wordColors("night", "words", rows)).toEqual(NIGHT.slice(0, 4));
  });

  it("グラデーションは回数が多いほど濃い色。すべて同じ回数なら中間の色", () => {
    const colors = wordColors("gradient", "words", rows);
    expect(colors[0]).toBe(GRADIENT_TO);
    expect(colors[3]).toBe(GRADIENT_FROM);
    const ratios = colors.map((c) => contrastRatio(c, "#ffffff"));
    for (let i = 1; i < ratios.length; i++) expect(ratios[i]).toBeLessThan(ratios[i - 1]!);
    expect(wordColors("gradient", "words", [rows[1], rows[1]])).toEqual([mixColor(GRADIENT_FROM, GRADIENT_TO, 0.5), mixColor(GRADIENT_FROM, GRADIENT_TO, 0.5)]);
  });

  it("品詞は品詞ごとの色。用語・複合語とフレーズは 1 色、機能語などは「そのほか」", () => {
    expect(wordColors("pos", "words", rows)).toEqual([POS_COLORS.名詞, POS_COLORS.動詞, POS_COLORS.unit, POS_COLORS.そのほか]);
    expect(new Set(wordColors("pos", "phrases", rows))).toEqual(new Set([POS_COLORS.unit]));
  });
});

describe("画像の SVG", () => {
  it("配色の背景と太字で描き、語の文字とフォント名を XML に入れられる形にする", () => {
    const layout = { width: 100, height: 40, minFont: 12, maxFont: 20, skipped: [], words: [{ index: 0, text: "R&D <a>", fontSize: 20, x: 50, y: 20, width: 60, height: 22 }] };
    const svg = cloudSvgMarkup(layout, ["#ffd166"], PALETTE_BACKGROUND.night, '"Segoe UI", Meiryo');
    expect(svg).toContain('<rect width="100%" height="100%" fill="#1a1d2e"/>');
    expect(svg).toContain('font-weight="bold"');
    expect(svg).toContain('font-family="&#34;Segoe UI&#34;, Meiryo"');
    expect(svg).toContain('fill="#ffd166"');
    expect(svg).toContain(">R&#38;D &#60;a&#62;</text>");
  });
});

