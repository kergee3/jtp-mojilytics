// 拡張機能からビューアーへの受け渡しの約束とビューアーの一覧（docs/spec.md 3.7。src/bridge/）。
// 実際の受け渡しは E2E（tests/e2e/viewer/handoff.spec.ts）で確かめる

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  chooseProtocol,
  HANDOFF_PROTOCOLS,
  VIEWER_META_NAME,
  handoffFileName,
  handoffToken,
  handoffUrl,
  isHandoffToViewer,
  isViewerToHandoff,
  parseProtocols,
  withoutHash,
} from "@/src/bridge/handoff";
import { viewerOpenedAnother } from "@/src/bridge/viewer-document";
import { isViewerUrl, MOJILYTICS_VIEWER, viewerHost, viewerPermission, viewersFor, withViewerUrl, type ViewerInfo } from "@/src/bridge/viewers";

describe("受け渡しの約束", () => {
  it("handoffUrl と handoffToken: 番号を # の後ろに入れて読み戻す。元の # は置き換える", () => {
    const url = handoffUrl("https://kergee3.github.io/jtp-mojilytics/#old", "a b/c");
    expect(url).toBe("https://kergee3.github.io/jtp-mojilytics/#handoff=a%20b%2Fc");
    expect(handoffToken(new URL(url).hash)).toBe("a b/c");
    expect(handoffToken("#handoff=")).toBeNull();
    expect(handoffToken("")).toBeNull();
    expect(handoffToken("#page=3")).toBeNull();
    expect(withoutHash("https://a.test/x?q=1#y")).toBe("https://a.test/x?q=1");
  });

  it("parseProtocols と chooseProtocol: 両方が扱える版のうち、いちばん大きいもの", () => {
    expect(parseProtocols(" 1  2 x 3.5 ")).toEqual([1, 2]);
    expect(parseProtocols(null)).toEqual([]);
    expect(chooseProtocol([1, 2], [1])).toBe(1);
    expect(chooseProtocol([1, 2, 3], [2, 3, 4])).toBe(3);
    expect(chooseProtocol([2], [1])).toBeNull();
    expect(chooseProtocol([])).toBeNull();
  });

  it("handoffFileName: URL の最後の部分。.pdf で終わらなければ足し、なければ document.pdf", () => {
    expect(handoffFileName("https://example.com/files/%E8%B3%87%E6%96%99.pdf?x=1#page=2")).toBe("資料.pdf");
    expect(handoffFileName("https://example.com/download.php")).toBe("download.php.pdf");
    expect(handoffFileName("https://example.com/report.PDF")).toBe("report.PDF");
    expect(handoffFileName("https://example.com/")).toBe("document.pdf");
    expect(handoffFileName("file:///C:/Users/me/%E6%97%A5%E6%9C%AC%20%E8%AA%9E.pdf")).toBe("日本 語.pdf");
    // Markdown は拡張子を足さない
    expect(handoffFileName("file:///C:/notes/%E3%83%A1%E3%83%A2.md", "text/markdown")).toBe("メモ.md");
    expect(handoffFileName("file:///", "text/markdown")).toBe("document.md");
  });

  it("ビューアーの index.html の印は、拡張機能と同じ版を扱う", () => {
    const html = readFileSync("viewer/index.html", "utf8");
    const content = new RegExp(`<meta name="${VIEWER_META_NAME}" content="([^"]*)"`).exec(html)?.[1];
    expect(parseProtocols(content)).toEqual([...HANDOFF_PROTOCOLS]);
  });

  it("メッセージの形を確かめる", () => {
    const msg = { type: "mojilytics:handoff", protocol: 1, token: "t", name: "a.pdf", mimeType: "application/pdf", data: new ArrayBuffer(4) };
    expect(isHandoffToViewer(msg)).toBe(true);
    expect(isHandoffToViewer({ ...msg, data: "AAAA" })).toBe(false);
    expect(isHandoffToViewer({ ...msg, token: undefined })).toBe(false);
    // Markdown と一緒に渡す画像
    const image = { src: "../png/a.png", mimeType: "image/png", data: new ArrayBuffer(2) };
    expect(isHandoffToViewer({ ...msg, mimeType: "text/markdown", images: [image] })).toBe(true);
    expect(isHandoffToViewer({ ...msg, mimeType: "text/markdown", images: [{ ...image, data: "AA" }] })).toBe(false);
    expect(isHandoffToViewer({ ...msg, images: "a.png" })).toBe(false);
    expect(isHandoffToViewer(null)).toBe(false);
    expect(isViewerToHandoff({ type: "mojilytics:handoff-result", token: "t", ok: true })).toBe(true);
    expect(isViewerToHandoff({ type: "mojilytics:handoff-result", token: "t", ok: false, message: "理由" })).toBe(true);
    expect(isViewerToHandoff({ type: "mojilytics:handoff-result", token: "t", ok: "yes" })).toBe(false);
    expect(isViewerToHandoff({ type: "mojilytics:handoff", token: "t", ok: true })).toBe(false);
  });
});

describe("ビューアーの一覧", () => {
  it("viewersFor: 形式を扱い、受け渡しの版が合うものだけ", () => {
    expect(viewersFor("pdf")).toEqual([MOJILYTICS_VIEWER]);
    expect(viewersFor("markdown")).toEqual([MOJILYTICS_VIEWER]);
    const future: ViewerInfo = { ...MOJILYTICS_VIEWER, id: "future", protocols: [99] };
    expect(viewersFor("pdf", [future, MOJILYTICS_VIEWER])).toEqual([MOJILYTICS_VIEWER]);
  });

  it("isViewerUrl: # より前がビューアーの URL で始まるか。同じ出どころの別のパスは違う", () => {
    const v = MOJILYTICS_VIEWER;
    expect(isViewerUrl("https://kergee3.github.io/jtp-mojilytics/#handoff=t", v)).toBe(true);
    expect(isViewerUrl("https://kergee3.github.io/jtp-mojilytics/index.html", v)).toBe(true);
    expect(isViewerUrl("https://kergee3.github.io/jtp-mojilytics-other/", v)).toBe(false);
    expect(isViewerUrl("https://kergee3.github.io/other/#https://kergee3.github.io/jtp-mojilytics/", v)).toBe(false);
    expect(isViewerUrl("http://kergee3.github.io/jtp-mojilytics/", v)).toBe(false);
    expect(isViewerUrl(undefined, v)).toBe(false);
  });

  it("viewerPermission と viewerHost: 出どころ全体（ホストの権限はパスで絞れない）", () => {
    expect(viewerPermission(MOJILYTICS_VIEWER)).toEqual({ origins: ["https://kergee3.github.io/*"] });
    expect(viewerHost(MOJILYTICS_VIEWER)).toBe("kergee3.github.io");
    const local = withViewerUrl(MOJILYTICS_VIEWER, "http://127.0.0.1:5173/viewer/index.html");
    expect(viewerPermission(local)).toEqual({ origins: ["http://127.0.0.1:5173/*"] });
  });

  it("withViewerUrl: 正しい URL のときだけ差し替える", () => {
    expect(withViewerUrl(MOJILYTICS_VIEWER, "http://localhost:5173/").url).toBe("http://localhost:5173/");
    expect(withViewerUrl(MOJILYTICS_VIEWER, "not a url")).toBe(MOJILYTICS_VIEWER);
    expect(withViewerUrl(MOJILYTICS_VIEWER, undefined)).toBe(MOJILYTICS_VIEWER);
  });
});

describe("ビューアーが表示しているファイルの印", () => {
  it("viewerOpenedAnother: 別のファイルを開いて表示し終えたとき、分析したときに読み込み中だったものを読み終えたときだけ真", () => {
    const shown = (id: string) => ({ id, loading: false });
    const loading = (id: string) => ({ id, loading: true });
    expect(viewerOpenedAnother(shown("1"), shown("2"))).toBe(true);
    expect(viewerOpenedAnother(loading("2"), shown("2"))).toBe(true);
    // 何も表示していなかった（ようこその画面）ときに開いた
    expect(viewerOpenedAnother(shown(""), shown("3"))).toBe(true);
    // 同じファイル（表示の切り替え・文字コードの選び直し）、読み込みの途中、開けなかった（何も表示していない）、ビューアーでないページ
    expect(viewerOpenedAnother(shown("1"), shown("1"))).toBe(false);
    expect(viewerOpenedAnother(shown("1"), loading("2"))).toBe(false);
    expect(viewerOpenedAnother(shown("1"), shown(""))).toBe(false);
    expect(viewerOpenedAnother(null, null)).toBe(false);
  });
});
