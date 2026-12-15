// 文字サイズ（viewer-spec 3.4）。本文（と後ろの欄）の文字の大きさを、標準（14px）に対する割合（%）で選ぶ。ツールバーの操作は
// PDF のページ表示の拡大と同じ「−」「割合」「+」。このビューアーの出どころの localStorage に覚え、<html> の --text-size で CSS に伝える

/** 「−」「+」で選ぶ段階（%）。2026-12-15 まで選べた「大」（16px）は 115%、「特大」（18px）は 130% にあたる */
export const TEXT_SIZE_STEPS = [80, 90, 100, 115, 130, 150, 175, 200];
export const MIN_TEXT_SIZE = 80;
export const MAX_TEXT_SIZE = 200;
/** 標準（100%）の文字の大きさ（px） */
export const BASE_TEXT_PX = 14;

const KEY = "mojilytics-viewer-text-size";
/** 2026-12-15 までに覚えた名前 */
const OLD_NAMES: Record<string, number> = { large: 115, xlarge: 130 };

export const clampTextSize = (percent: number) => Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round(percent)));

/** 覚えている大きさ（覚えていない・読めないときは 100%） */
export function loadTextSize(): number {
  try {
    const value = localStorage.getItem(KEY);
    if (value === null) return 100;
    if (value in OLD_NAMES) return OLD_NAMES[value]!;
    const n = Number(value);
    return Number.isFinite(n) ? clampTextSize(n) : 100;
  } catch {
    // 保存領域が使えない設定（サイトのデータをブロックしているなど）
    return 100;
  }
}

/** 大きさを画面に当て、remember なら覚える。覚えられなくても、このタブでは選んだ大きさで表示する。100% は何も残さない */
export function applyTextSize(percent: number, remember: boolean) {
  const root = document.documentElement;
  if (percent === 100) {
    root.style.removeProperty("--text-size");
    delete root.dataset.textSize;
  } else {
    root.style.setProperty("--text-size", `${Math.round(BASE_TEXT_PX * percent) / 100}px`);
    root.dataset.textSize = String(percent);
  }
  if (!remember) return;
  try {
    if (percent === 100) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(percent));
  } catch {
    // 覚えられないときは、次に開いたときに標準に戻るだけ
  }
}

/** 「−」「+」の次の段階 */
export function stepTextSize(percent: number, direction: 1 | -1): number {
  if (direction > 0) return TEXT_SIZE_STEPS.find((s) => s > percent + 0.5) ?? MAX_TEXT_SIZE;
  return [...TEXT_SIZE_STEPS].reverse().find((s) => s < percent - 0.5) ?? MIN_TEXT_SIZE;
}

/** 欄に入れた大きさ（「120」「120%」、全角の数字も）。数でなければ null */
export function parseTextSize(input: string): number | null {
  const n = Number.parseFloat(input.normalize("NFKC").replace(/[%％\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? clampTextSize(n) : null;
}
