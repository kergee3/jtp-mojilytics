// ファイルを渡せるビューアーの一覧（spec 3.7。2.2.0 から）。ビューアーは拡張機能の外の Web アプリで、
// パネルの「ビューアーで開く」で新しいタブに開き、Content Script を通してファイルを渡す（handoff.ts）。
// ビューアーを足しても manifest は変わらない（ホストの権限は optional_host_permissions の <all_urls> の一部として求める）。
// ある形式を扱うビューアーが 2 つ以上になったら、設定で選ばせる（1 つのうちは設定を出さない）

import { chooseProtocol, withoutHash } from "./handoff";

/** ビューアーに渡せる形式（markdown はパソコンの中の Markdown と、その相対パスの画像） */
export type ViewerFormat = "pdf" | "markdown";

export interface ViewerInfo {
  /** 設定に保存する名前（変えない） */
  id: string;
  /** ボタンのツールチップと設定に出す名前 */
  name: string;
  /**
   * 開く URL。タブの URL（`#` より前）がこれで始まれば、そのビューアーとみなす。
   * 別のパスのページと取り違えないよう、`/` かファイル名で終える
   */
  url: string;
  formats: readonly ViewerFormat[];
  /** 扱える受け渡しの版（ビューアーの印と同じもの。handoff.ts） */
  protocols: readonly number[];
}

/** mojilytics ビューアー（このリポジトリの viewer/。GitHub Pages。viewer-spec.md） */
export const MOJILYTICS_VIEWER: ViewerInfo = {
  id: "mojilytics-viewer",
  name: "mojilytics ビューアー",
  url: "https://kergee3.github.io/jtp-mojilytics/",
  formats: ["pdf", "markdown"],
  protocols: [1],
};

export const VIEWERS: readonly ViewerInfo[] = [MOJILYTICS_VIEWER];

/**
 * 開発と E2E のビルドだけ、chrome.storage.local のこの名前の値（URL）で mojilytics ビューアーの URL を差し替える
 * （手元のビューアー・ポートが毎回変わるテスト用のサーバーのビューアーに渡すため）。公開用のビルドでは読まない
 */
export const VIEWER_URL_OVERRIDE_KEY = "viewerUrlOverride";

/** その形式を扱い、受け渡しの版が合うビューアー（一覧の順） */
export function viewersFor(format: ViewerFormat, list: readonly ViewerInfo[] = VIEWERS): ViewerInfo[] {
  return list.filter((v) => v.formats.includes(format) && chooseProtocol(v.protocols) !== null);
}

/** タブの URL がそのビューアーのものか（`#` より前が、ビューアーの URL で始まる） */
export function isViewerUrl(url: string | undefined, viewer: ViewerInfo): boolean {
  return !!url && withoutHash(url).startsWith(withoutHash(viewer.url));
}

/** ビューアーの出どころのホストの権限（chrome.permissions.request に渡す） */
export function viewerPermission(viewer: ViewerInfo): { origins: string[] } {
  return { origins: [`${new URL(viewer.url).origin}/*`] };
}

/** ビューアーのサイトの名前（権限のエラーの文言に出す。kergee3.github.io） */
export function viewerHost(viewer: ViewerInfo): string {
  return new URL(viewer.url).host;
}

/** URL を差し替えたビューアー（VIEWER_URL_OVERRIDE_KEY）。URL が正しくなければ元のまま */
export function withViewerUrl(viewer: ViewerInfo, url: string | undefined): ViewerInfo {
  if (!url) return viewer;
  try {
    new URL(url);
  } catch {
    return viewer;
  }
  return { ...viewer, url };
}
