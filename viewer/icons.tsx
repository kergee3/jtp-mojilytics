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

/** 縮小（虫眼鏡に −） */
export const ZoomOutIcon = () => (
  <Icon>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="M15.5 15.5 20 20M7.5 10.5h6" />
  </Icon>
);

/** 拡大（虫眼鏡に +） */
export const ZoomInIcon = () => (
  <Icon>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="M15.5 15.5 20 20M7.5 10.5h6M10.5 7.5v6" />
  </Icon>
);

/** 幅に合わせる（左右の矢印） */
export const FitWidthIcon = () => (
  <Icon>
    <rect x="3" y="5" width="18" height="14" rx="1.5" />
    <path d="M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5" />
  </Icon>
);

/** ページに合わせる（ページ全体） */
export const FitPageIcon = () => (
  <Icon>
    <rect x="3" y="3" width="18" height="18" rx="1.5" />
    <rect x="8" y="6.5" width="8" height="11" rx="0.5" />
  </Icon>
);

/** サイドバー（左に欄のある窓） */
export const SidebarIcon = () => (
  <Icon>
    <rect x="3" y="4" width="18" height="16" rx="1.5" />
    <path d="M9 4v16M5.5 8h1.5M5.5 11h1.5M5.5 14h1.5" />
  </Icon>
);

/** 左に回す（反時計回りの矢印） */
export const RotateLeftIcon = () => (
  <Icon>
    <path d="M4 4v5h5" />
    <path d="M4.6 9A8 8 0 1 1 6 16.5" />
  </Icon>
);

/** 表示幅の標準（窓の中の細い段の文字） */
export const WidthStandardIcon = () => (
  <Icon>
    <rect x="3" y="5" width="18" height="14" rx="1.5" />
    <path d="M9.5 9h5M9.5 12h5M9.5 15h5" />
  </Icon>
);

/** 表示幅の広い（窓の中の広い段の文字） */
export const WidthWideIcon = () => (
  <Icon>
    <rect x="3" y="5" width="18" height="14" rx="1.5" />
    <path d="M6.5 9h11M6.5 12h11M6.5 15h11" />
  </Icon>
);
