// 表示の幅（viewer-spec 3.3）。本文と、その上下の案内・後ろの欄の最大幅を「標準・広い・最大」から選び、
// このビューアーの出どころの localStorage に覚える。幅は <html> の data-width で CSS（style.css の --content-width）に伝える

import { storedChoice } from "./view-choice";

export type ContentWidth = "standard" | "wide" | "full";

/** 選べる幅（ツールバーに並べる順） */
export const CONTENT_WIDTHS: { value: ContentWidth; label: string; title: string }[] = [
  { value: "standard", label: "標準", title: "読みやすい幅で表示します（1 行は日本語で 48 文字）" },
  { value: "wide", label: "広い", title: "標準の 1.5 倍の幅で表示します（1 行は日本語で 72 文字）" },
  { value: "full", label: "最大", title: "ウィンドウの幅いっぱいに表示します" },
];

const choice = storedChoice<ContentWidth>(
  "mojilytics-viewer-width",
  "width",
  CONTENT_WIDTHS.map((w) => w.value),
  "standard",
);

/** 覚えている幅（覚えていない・読めないときは標準） */
export const loadWidth = (): ContentWidth => choice.load();

/** 幅を画面に当て、覚える。覚えられなくても、このタブでは選んだ幅で表示する */
export const applyWidth = (width: ContentWidth, remember: boolean) => choice.apply(width, remember);
