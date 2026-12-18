// Content Script を注入できなかったときの理由を、利用者向けの説明に直す（spec 2.1）。
// chrome.scripting.executeScript のエラーの文言と、分かればタブの URL で判定する。

export type InjectFailure =
  /** 権限がない（このタブでツールバーのアイコンをクリックしていない）。アイコンのクリックを案内する */
  | "noPermission"
  /** chrome:// や拡張機能のページなど、ブラウザーの内部のページ */
  | "browserPage"
  /** Chrome ウェブストア */
  | "webStore"
  /** file:// のページ（「ファイルの URL へのアクセスを許可する」がオフ） */
  | "file"
  /** 読み込みに失敗したときのエラーページ */
  | "errorPage"
  | "unknown";

export const INJECT_FAILURE_MESSAGES: Record<InjectFailure, string> = {
  noPermission: "このタブはまだ分析できません。ツールバーの mojilytics のアイコンをクリックすると、このタブを分析します。",
  browserPage: "Chrome の設定画面や拡張機能のページなど、ブラウザーの内部のページは分析できません。",
  webStore: "Chrome ウェブストアのページは、Chrome の制限により分析できません。",
  file:
    "パソコンの中のファイル（file://）を分析するには、chrome://extensions で mojilytics の「詳細」を開き、「ファイルの URL へのアクセスを許可する」をオンにしてください。",
  errorPage: "ページを読み込めなかったときのエラー画面は分析できません。ページを読み込み直してから、もう一度お試しください。",
  unknown: "このページは分析できません。",
};

const BROWSER_SCHEMES = /^(chrome|chrome-extension|chrome-untrusted|devtools|edge|about|view-source|chrome-search):/i;

export function classifyInjectError(error: string, url?: string): InjectFailure {
  if (/extensions gallery|chromewebstore\.google\.com|chrome\.google\.com\/webstore/i.test(error + " " + (url ?? ""))) return "webStore";
  if (/error page/i.test(error) || url?.startsWith("chrome-error:")) return "errorPage";
  if (/url "file:|file:\/\//i.test(error) || url?.startsWith("file:")) return "file";
  if (/Cannot access a [\w-]+:\/\/ URL|Cannot access a (chrome|about|view-source|devtools)/i.test(error) || (url && BROWSER_SCHEMES.test(url)))
    return "browserPage";
  if (/permission|Cannot access contents/i.test(error)) return "noPermission";
  return "unknown";
}

/** 「ファイルの URL へのアクセスを許可する」がオフのときに、権限がないときの案内に足す説明 */
export const FILE_ACCESS_HINT =
  "パソコンの中のファイル（file://）を開いているときは、アイコンをクリックしても分析できません。chrome://extensions で mojilytics の「詳細」を開き、「ファイルの URL へのアクセスを許可する」をオンにしてください。";

/**
 * 「ファイルの URL へのアクセスを許可する」の状態で、判定を見直す。
 * ストアから入れた拡張機能では、この設定が既定でオフになっている。パッケージ化せずに読み込んだ拡張機能では既定でオン。
 * オフのときは、すべてのサイトへのアクセスを許可していても file:// のタブの URL が拡張機能から見えない。注入のエラーの文言にも
 * URL が入らないので、file:// のタブでも noPermission と判定され、役に立たない「アイコンをクリック」を案内してしまう。
 * - すべてのサイトを許可しているのに注入できない: Web のページなら注入できるはずなので、file:// とみなす
 * - 許可していない: Web のページか file:// か分からないので、noPermission の案内に file:// の説明を足す（fileHint）
 */
export function refineForFileAccess(
  kind: InjectFailure,
  fileSchemeAllowed: boolean,
  allSitesGranted: boolean,
): { kind: InjectFailure; fileHint: boolean } {
  if (fileSchemeAllowed || kind !== "noPermission") return { kind, fileHint: false };
  return allSitesGranted ? { kind: "file", fileHint: false } : { kind, fileHint: true };
}
