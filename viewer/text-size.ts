// 文字サイズ（viewer-spec 3.4）。本文（と後ろの欄）の文字の大きさを「標準・大・特大」から選び、
// このビューアーの出どころの localStorage に覚える。大きさは <html> の data-text-size で CSS（style.css の --text-size）に伝える

import { storedChoice } from "./view-choice";

export type TextSize = "standard" | "large" | "xlarge";

/** 選べる大きさ（ツールバーに並べる順）。px は style.css の --text-size と同じ */
export const TEXT_SIZES: { value: TextSize; label: string; title: string }[] = [
  { value: "standard", label: "標準", title: "本文の文字を標準の大きさにします（14px）" },
  { value: "large", label: "大", title: "本文の文字を大きくします（16px）" },
  { value: "xlarge", label: "特大", title: "本文の文字をさらに大きくします（18px）" },
];

const choice = storedChoice<TextSize>(
  "mojilytics-viewer-text-size",
  "textSize",
  TEXT_SIZES.map((s) => s.value),
  "standard",
);

/** 覚えている大きさ（覚えていない・読めないときは標準） */
export const loadTextSize = (): TextSize => choice.load();

/** 大きさを画面に当て、覚える。覚えられなくても、このタブでは選んだ大きさで表示する */
export const applyTextSize = (size: TextSize, remember: boolean) => choice.apply(size, remember);
