// 「ビューアーで開く」（spec 3.7）のパネル側の、読み込みの完了で分析し直すかの判断。
// ビューアーが URL の番号を消す（history.replaceState）と、Chrome は status: "complete" を知らせる（実際の Chromium で確かめた）

import { describe, expect, it } from "vitest";
import { reanalyzeOnUpdate } from "@/entrypoints/sidepanel/viewer-handoff";

describe("reanalyzeOnUpdate", () => {
  it("対象のタブの読み込みが終わったら分析し直す", () => {
    expect(reanalyzeOnUpdate(5, "complete", 5, null)).toBe(true);
  });

  it("ほかのタブ・読み込みの途中・タイトルだけの変化では分析し直さない", () => {
    expect(reanalyzeOnUpdate(6, "complete", 5, null)).toBe(false);
    expect(reanalyzeOnUpdate(5, "loading", 5, null)).toBe(false);
    expect(reanalyzeOnUpdate(5, undefined, 5, null)).toBe(false);
  });

  it("PDF を渡して返事を待っているタブは、読み込みが終わっても分析し直さない（返事が届いてから分析する）", () => {
    expect(reanalyzeOnUpdate(5, "complete", 5, 5)).toBe(false);
    // 受け渡しを待っているのが別のタブなら、対象のタブは今までどおり
    expect(reanalyzeOnUpdate(5, "complete", 5, 7)).toBe(true);
  });
});
