// ツールバーのアイコン（viewer-spec 3.1）。線で描く 24 × 24 の SVG で、色は文字の色（currentColor）に合わせる。
// 名前は持たない（ボタンの aria-label が名前になる）

import type { ComponentChildren } from "preact";

function Icon({ children }: { children: ComponentChildren }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** ファイルを開く（開いたフォルダー） */
export const OpenFileIcon = () => (
  <Icon>
    <path d="M3 17.5V6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h6.5A1.5 1.5 0 0 1 19 8.5V10" />
    <path d="M3 17.5 5.6 11a1.5 1.5 0 0 1 1.4-1h13a1 1 0 0 1 .95 1.3l-2.2 6.6a1.5 1.5 0 0 1-1.4 1.1H4.5A1.5 1.5 0 0 1 3 17.5z" />
  </Icon>
);

/** 貼り付けて開く（クリップボード） */
export const PasteIcon = () => (
  <Icon>
    <rect x="5" y="4.5" width="14" height="16.5" rx="2" />
    <rect x="9" y="2.5" width="6" height="4" rx="1" />
    <path d="M9 12h6M9 16h4" />
  </Icon>
);

/** 戻る */
export const BackIcon = () => (
  <Icon>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Icon>
);

/** 進む */
export const ForwardIcon = () => (
  <Icon>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);
