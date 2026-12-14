// 表示の幅（viewer-spec 3.3）。本文と、その上下の案内・後ろの欄の最大幅を「標準・広い・画面幅」から選び、
// このビューアーの出どころの localStorage に覚える。幅は <html> の data-width で CSS（style.css の --content-width）に伝える

export type ContentWidth = "standard" | "wide" | "full";

/** 選べる幅（ツールバーに並べる順） */
export const CONTENT_WIDTHS: { value: ContentWidth; label: string; title: string }[] = [
  { value: "standard", label: "標準", title: "読みやすい幅で表示します（1 行は日本語で 48 文字）" },
  { value: "wide", label: "広い", title: "標準の 1.5 倍の幅で表示します（1 行は日本語で 72 文字）" },
  { value: "full", label: "画面幅", title: "ウィンドウの幅いっぱいに表示します" },
];

const STORAGE_KEY = "mojilytics-viewer-width";

const isContentWidth = (value: unknown): value is ContentWidth => CONTENT_WIDTHS.some((w) => w.value === value);

/** 覚えている幅（覚えていない・読めないときは標準） */
export function loadWidth(): ContentWidth {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isContentWidth(value) ? value : "standard";
  } catch {
    // 保存領域が使えない設定（サイトのデータをブロックしているなど）
    return "standard";
  }
}

/** 幅を画面に当て、覚える。覚えられなくても、このタブでは選んだ幅で表示する */
export function applyWidth(width: ContentWidth, remember: boolean) {
  if (width === "standard") delete document.documentElement.dataset.width;
  else document.documentElement.dataset.width = width;
  if (!remember) return;
  try {
    if (width === "standard") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, width);
  } catch {
    // 覚えられないときは、次に開いたときに標準に戻るだけ
  }
}
