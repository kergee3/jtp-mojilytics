// ビューアーが表示しているファイルの印（spec 20 章の「動的ページ」・viewer-spec 4 章）。拡張機能とビューアーの両方が使う。
// ビューアーは <main> に、表示しているファイルの番号と、読み込み中かを付ける。Content Script は、分析した後に
// ビューアーが別のファイルを開いて表示し終えたら、「ページが変更されました」を出さずに自動で数え直す。
// このファイルは拡張機能の API に依存しない（ビューアーのビルドにも入る）

/** 表示しているファイルの番号（別のファイルを開くたびに変わる。何も表示していないときは空） */
export const VIEWER_DOCUMENT_ATTR = "data-mojilytics-document";
/** ファイルを読み込んでいる途中（PDF の読み込み中。読めたページまでの仮の表示を含む）に付ける */
export const VIEWER_LOADING_ATTR = "data-mojilytics-loading";

export interface ViewerDocumentState {
  /** 表示しているファイルの番号（何も表示していなければ空） */
  id: string;
  loading: boolean;
}

/** ページの中のビューアーの印。ビューアーでないページは null */
export function viewerDocumentOf(root: ParentNode): ViewerDocumentState | null {
  const el = root.querySelector(`[${VIEWER_DOCUMENT_ATTR}]`);
  if (!el) return null;
  return { id: el.getAttribute(VIEWER_DOCUMENT_ATTR) ?? "", loading: el.hasAttribute(VIEWER_LOADING_ATTR) };
}

/**
 * 分析したとき（analyzed）から今（now）までに、ビューアーが別のファイルを開いて表示し終えたか。
 * 分析したときに読み込み中だったファイルを読み終えたときも真。今何も表示していない（開けなかった）ときは偽
 */
export function viewerOpenedAnother(analyzed: ViewerDocumentState | null, now: ViewerDocumentState | null): boolean {
  if (!now || now.loading || !now.id) return false;
  return !analyzed || analyzed.id !== now.id || analyzed.loading;
}
