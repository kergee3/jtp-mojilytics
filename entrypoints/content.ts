// Content Script（spec 2 章）。テキストを抽出して分析し、サイドパネルへ送る。ページの変更を検知して知らせる（spec 20 章）。
// 範囲「本文」では、ページ全体を抽出してから本文を見つけ、その部分だけを数える（spec 3.5）。

import { PORT_NAME, type AnalysisScope, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";
import { extractText, OWN_UI_ATTR, scrollToOffset, segmentText, type Extracted, type ExtractOptions } from "@/src/content/extract";
import { detectMainContent } from "@/src/content/main-content";
import { Highlighter, type HighlightLayer } from "@/src/content/highlight";
import { SearchSession } from "@/src/content/search-session";
import { VariantPopup } from "@/src/content/variant-popup";
import { currentSelectionRange, isUsableRange, watchSelection } from "@/src/content/selection";
import { isPdfDocument, readPdf } from "@/src/content/pdf";
import { deliverHandoff } from "@/src/content/handoff";
import { viewerDocumentOf, viewerOpenedAnother, type ViewerDocumentState } from "@/src/bridge/viewer-document";
import { analyzeText } from "@/src/core/stats";
import { graphemes } from "@/src/core/segment";
import { charTypeOf } from "@/src/core/char-type";
import { kanjiInfo, type KanjiInfo } from "@/src/core/kanji-db";
import { highlightName, highlightPriority, matchesClass, type HighlightRequest } from "@/src/core/highlight-classes";

declare global {
  interface Window {
    __mojilyticsLoaded?: boolean;
  }
}

/** ページ変更の通知を待つ時間（ms）。連続する変更をまとめて 1 回だけ通知する */
const CHANGE_DEBOUNCE_MS = 1000;
/**
 * ページの読み込み完了（load）からこの時間（ms）までに始まった文字の変化は、通知せずに自動で数え直す。
 * 読み込み後に非同期で入る広告など（日経のトップページで load から約 1 秒後）で、開いた直後に通知しないため
 */
const SETTLE_AFTER_LOAD_MS = 3000;

/** 「範囲を表示」で、本文として数えた文字に付ける色（spec 3.5）。分類（priority 1〜10）と検索（100〜）のハイライトの下に描く */
const MAIN_AREA_LAYER = { name: "mojilytics-main", priority: 0, color: "", css: "background-color: rgba(56, 132, 255, 0.18);" };

/** 抽出する範囲。selection の range は選択部分を分析するときの範囲 */
type Target = { scope: "all" } | { scope: "main" } | { scope: "selection"; range: Range };

interface Extraction {
  extracted: Extracted;
  /** 数えた範囲。本文が見つからなかったときは all */
  scope: AnalysisScope;
  mainNotFound: boolean;
}

/** target の範囲を抽出する。本文はページ全体を抽出してから見つけ、見つからなければページ全体にする */
function extractFor(options: ExtractOptions, target: Target): Extraction {
  if (target.scope === "selection") return { extracted: extractText(document, options, target.range), scope: "selection", mainNotFound: false };
  const all = extractText(document, options);
  if (target.scope === "all") return { extracted: all, scope: "all", mainNotFound: false };
  const main = detectMainContent(all);
  return main ? { extracted: main.extracted, scope: "main", mainNotFound: false } : { extracted: all, scope: "all", mainNotFound: true };
}

// manifest には登録せず、サイドパネルから chrome.scripting.executeScript で注入する（spec 2.1）
export default defineContentScript({
  matches: [],
  registration: "runtime",
  main() {
    if (window.__mojilyticsLoaded) return; // 二重注入を防ぐ
    window.__mojilyticsLoaded = true;

    /** 最後に抽出した結果。ハイライト・検索に使う */
    let extracted: Extracted | null = null;
    /** 抽出の番号。分析のたびに増やし、単語の出現のハイライトの要求と照らし合わせる（spec 19.2） */
    let extractionId = 0;
    /** いま付けている出現（検索のヒット・単語の出現）を付けた要求の番号。前後への移動の要求と照らし合わせる（spec 19.1） */
    let occurrenceSeq = -1;
    /** 最後に数えた範囲（本文が見つからなかったときは all） */
    let extractedScope: AnalysisScope = "all";
    /** 「範囲を表示」の色 */
    const mainArea = new Highlighter();
    let observer: MutationObserver | null = null;
    const classHighlighter = new Highlighter();
    const searchSession = new SearchSession();
    let bodyFontFamily = "";
    /** 分析したときの URL（# 以降を除く）。同じタブの中での画面の切り替え（SPA）を検知する */
    let analyzedUrl = "";
    let urlChangeNotified = false;
    /** 分析したときにビューアー（viewer-spec）が表示していたファイル。ビューアーでないページは null */
    let analyzedViewerDoc: ViewerDocumentState | null = null;
    /** 選択部分を分析したときの範囲。選択がないときの「分析」で数え直す（DOM が変わっても位置は追従する） */
    let scopeRange: Range | null = null;
    let stopSelectionWatch: (() => void) | null = null;
    const variantPopup = new VariantPopup(searchSession, () => bodyFontFamily);
    /** Chrome の PDF ビューアーで開いた PDF のタブ（spec 3.6） */
    const pdfTab = isPdfDocument();

    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== PORT_NAME) return;
      const send = (msg: ContentToPanel) => port.postMessage(msg);

      // SPA の画面の切り替え（history.pushState など）。ページの再読み込みと違い Content Script は残るので、自分で検知する。
      // # 以降だけの変化（ページ内リンク）は対象にしない
      const onNavigate = () => {
        if (urlChangeNotified || !isUrlChanged()) return;
        urlChangeNotified = true;
        send({ type: "pageChanged", reason: "url" });
      };
      const navigation = (window as Window & { navigation?: EventTarget }).navigation;
      navigation?.addEventListener("navigatesuccess", onNavigate);
      window.addEventListener("popstate", onNavigate);

      const sendError = (e: unknown) => send({ type: "error", message: e instanceof Error ? e.message : String(e) });

      /** 分析して結果を送り、その後の変更を監視する。fresh は抽出し直したばかりの結果（自動で数え直すとき） */
      const analyze = (options: ExtractOptions, target: Target, fresh?: Extraction) => {
        classHighlighter.clear(); // 抽出し直すので古い Range は使わない
        mainArea.clear();
        const t0 = performance.now();
        variantPopup.detach();
        const result = fresh ?? extractFor(options, target);
        extracted = result.extracted;
        extractedScope = result.scope;
        if (target.scope === "selection" && !extracted.text) {
          stopAnalysis();
          send({ type: "noSelection", reason: "empty" });
          return;
        }
        const stats = analyzeText(segmentText(extracted)); // ブロックの境界の改行は数えない（spec 3.3）
        searchSession.reset(extracted, stats.frequency.kanji);
        bodyFontFamily = document.body ? getComputedStyle(document.body).fontFamily : "";
        analyzedUrl = urlKey();
        urlChangeNotified = false;
        analyzedViewerDoc = viewerDocumentOf(document);
        send({
          type: "analysis",
          extractionId: ++extractionId,
          page: { url: location.href, title: document.title, bodyFontFamily },
          scope: result.scope,
          mainNotFound: result.mainNotFound,
          stats,
          text: extracted.text,
          textNodes: extracted.segments.length,
          elapsedMs: Math.round(performance.now() - t0),
        });
        watchChanges(options, target, rebind, (changedAt, latest) => {
          // 読み込み直後の変化（同じ画面のまま）と、ビューアーで別のファイルを開いて表示し終えたときは、数え直す。
          // サイドパネルはハイライトと検索を付け直す。選択部分の分析は、別のファイルを開いても数え直さない（選んだ範囲がない）
          const opened = target.scope !== "selection" && viewerOpenedAnother(analyzedViewerDoc, viewerDocumentOf(document));
          if (!isUrlChanged() && (isSettling(changedAt) || opened)) {
            try {
              analyze(options, target, latest);
            } catch (e) {
              sendError(e);
            }
          } else send({ type: "pageChanged", reason: isUrlChanged() ? "url" : "content" });
        });
        stopSelectionWatch?.();
        stopSelectionWatch = target.scope === "selection" ? watchSelection(target.range, () => send({ type: "pageChanged", reason: "selection" })) : null;
      };

      /**
       * 文字は同じで、テキストノードが入れ替わったとき（ビューアーのテキスト表示とページ表示の切り替え）。数え直さず、知らせも出さずに、
       * 抽出の結果を差し替えて、ハイライト（文字種・本文の範囲・検索のヒット・単語の出現）を新しいノードに付け直す（spec 20 章）。
       * 位置は連結文字列の位置なので変わらず、パネルの結果（extractionId）もそのまま使える
       */
      const rebind = (latest: Extraction) => {
        extracted = latest.extracted;
        extractedScope = latest.scope;
        // 表示の番号（12-text → 12-page）も今のものにする。前のままだと、後の変化を「別のファイルを開いた」とみなして黙って数え直す
        analyzedViewerDoc = viewerDocumentOf(document);
        classHighlighter.reapply(extracted);
        mainArea.reapply(extracted);
        searchSession.rebind(extracted);
        variantPopup.refresh();
      };

      /** 分析した結果を捨て、ハイライトと監視をやめる */
      const stopAnalysis = () => {
        extracted = null;
        classHighlighter.clear();
        mainArea.clear();
        searchSession.reset(null);
        variantPopup.detach();
        observer?.disconnect();
        observer = null;
        stopSelectionWatch?.();
        stopSelectionWatch = null;
      };

      port.onMessage.addListener((msg: PanelToContent) => {
        // PDF のタブ（spec 3.6）: 分析の要求に PDF の中身を返す。ページの中のハイライト・検索・変更の検知はしない
        if (pdfTab) {
          if (msg.type !== "analyze") return;
          // # 以降（ページの位置）だけの違いは同じ PDF とみなす
          if (msg.pdfCachedUrl !== undefined && msg.pdfCachedUrl.replace(/#.*$/, "") === urlKey()) send({ type: "pdfCached", url: location.href });
          else void readPdf().then(send, sendError);
          return;
        }
        try {
          switch (msg.type) {
            case "analyze": {
              if (msg.scope !== "selection") {
                analyze(msg.options, { scope: msg.scope });
                break;
              }
              const range = currentSelectionRange() ?? (isUsableRange(scopeRange) ? scopeRange : null);
              if (!range) {
                stopAnalysis();
                send({ type: "noSelection", reason: "none" });
                break;
              }
              scopeRange = range;
              analyze(msg.options, { scope: "selection", range });
              break;
            }
            case "highlight": {
              if (!extracted || msg.requests.length === 0) {
                classHighlighter.clear();
                send({ type: "highlighted", seq: msg.seq, ranges: 0, truncated: false, elapsedMs: 0 });
                break;
              }
              const t0 = performance.now();
              const layers = classLayers(extracted.text, msg.requests);
              const result = classHighlighter.apply(extracted, layers);
              const first = layers[msg.requests.findIndex((r) => r.id === msg.scrollTo)]?.intervals[0];
              if (first) scrollToOffset(extracted, first[0], { ifHidden: true });
              send({ type: "highlighted", seq: msg.seq, ...result, elapsedMs: Math.round(performance.now() - t0) });
              break;
            }
            // 出現（spec 11.3）: 検索のヒットと単語・フレーズの出現は、同じハイライトにどちらか 1 つだけを付ける
            case "search": {
              const t0 = performance.now();
              occurrenceSeq = msg.seq;
              const result = searchSession.run(msg.query, msg.options);
              send({ ...result, seq: msg.seq, elapsedMs: Math.round(performance.now() - t0) });
              variantPopup.refresh();
              break;
            }
            case "highlightWord": {
              // 抽出し直した後の古い位置は使わない（パネルは新しい分析の結果で要求し直す）
              if (msg.extractionId !== extractionId) break;
              occurrenceSeq = msg.seq;
              const result = searchSession.showOccurrences(msg.intervals, msg.focus, msg.scroll);
              send({ type: "wordHighlighted", seq: msg.seq, ...result });
              variantPopup.refresh(); // 単語の出現には異体字のポップアップを出さない
              break;
            }
            case "focusOccurrence":
              if (msg.seq === occurrenceSeq) searchSession.focus(msg.index);
              break;
            case "clearOccurrences":
              occurrenceSeq = -1;
              searchSession.clear();
              variantPopup.refresh();
              break;
            case "handoff":
              // ビューアーのタブ（spec 3.7）: ページに PDF を渡し、ビューアーの返事をパネルへ返す。パネルは返事を受けてから分析する
              void deliverHandoff(msg).then(send, sendError);
              break;
            case "showMainArea":
              mainArea.clear();
              if (msg.show && extracted && extractedScope === "main") {
                mainArea.apply(extracted, [{ ...MAIN_AREA_LAYER, intervals: extracted.segments.map((seg) => [seg.start, seg.end]) }]);
                scrollToOffset(extracted, 0);
              }
              break;
          }
        } catch (e) {
          sendError(e);
        }
      });

      // サイドパネルが閉じた・別のタブに移ったら、ハイライトを消して監視をやめる
      port.onDisconnect.addListener(() => {
        navigation?.removeEventListener("navigatesuccess", onNavigate);
        window.removeEventListener("popstate", onNavigate);
        classHighlighter.clear();
        mainArea.clear();
        searchSession.clear();
        variantPopup.detach();
        observer?.disconnect();
        observer = null;
        stopSelectionWatch?.();
        stopSelectionWatch = null;
      });
    });

    function isUrlChanged() {
      return analyzedUrl !== "" && urlKey() !== analyzedUrl;
    }

    /** time（performance.now()）が、ページの読み込み完了から SETTLE_AFTER_LOAD_MS 以内か。読み込み中なら真 */
    function isSettling(time: number) {
      if (document.readyState !== "complete") return true;
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!nav || nav.loadEventEnd <= 0) return false; // load の処理中（まだ終わっていない）なら、時刻が分からないので通知する
      return time - nav.loadEventEnd <= SETTLE_AFTER_LOAD_MS;
    }

    /**
     * 分析後のページ変更を検知して 1 回だけ onChange を呼ぶ（自動では再分析しない。spec 20 章）。
     * DOM が変わっても、数える文字が変わらなければ呼ばない。読み込み直後のページの JS による
     * 要素の組み替え（Wikipedia の表示設定メニューなど）や、非表示の要素の追加で通知しないため。
     * 選択部分はその中の文字だけを、本文は見つけ直した本文の文字を比べる。
     * 文字が同じでもテキストノードが入れ替わっていれば（ビューアーの表示の切り替え）、onRebind を呼んで監視を続ける。
     * changedAt は一続きの変更の最初の時刻（performance.now()）、latest は抽出し直した結果
     */
    function watchChanges(
      options: ExtractOptions,
      target: Target,
      onRebind: (latest: Extraction) => void,
      onChange: (changedAt: number, latest: Extraction) => void,
    ) {
      observer?.disconnect();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let changedAt: number | null = null;
      const current = new MutationObserver((records) => {
        const relevant = records.some((r) => {
          const target = r.target instanceof Element ? r.target : r.target.parentElement;
          return !target?.closest(`[${OWN_UI_ATTR}]`);
        });
        if (!relevant) return;
        changedAt ??= performance.now();
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (observer !== current) return; // 再分析・切断の後に残ったタイマー
          const at = changedAt!;
          changedAt = null;
          // ビューアーがファイルを読み込んでいる途中は、読み終えるまで待つ（読み終えて表示を変えると、また検知する）
          if (viewerDocumentOf(document)?.loading) return;
          const latest = extractFor(options, target);
          if (extracted && latest.extracted.text === extracted.text) {
            // 監視を続ける。ノードが入れ替わっていれば、古いノードに付いたハイライトを付け直す
            if (nodesMoved(extracted, latest.extracted)) onRebind(latest);
            return;
          }
          current.disconnect();
          observer = null;
          onChange(at, latest);
        }, CHANGE_DEBOUNCE_MS);
      });
      observer = current;
      current.observe(document.body ?? document.documentElement, { subtree: true, childList: true, characterData: true });
    }
  },
});

/** 同じ文字の 2 つの抽出の結果で、テキストノード（またはその中の位置）が違うか */
function nodesMoved(a: Extracted, b: Extracted): boolean {
  if (a.segments.length !== b.segments.length) return true;
  return a.segments.some((s, i) => {
    const t = b.segments[i]!;
    return s.node !== t.node || s.start !== t.start || s.nodeStart !== t.nodeStart;
  });
}

/** # 以降を除いた URL */
function urlKey(): string {
  return location.href.replace(/#.*$/, "");
}

/** 漢字分類ごとに、当てはまる文字の範囲を集める。連続する文字は 1 つの範囲にまとめる */
function classLayers(text: string, requests: HighlightRequest[]): HighlightLayer[] {
  const layers: HighlightLayer[] = requests.map((r) => ({
    name: highlightName(r.id),
    color: r.color,
    priority: highlightPriority(r.id), // 範囲の狭い分類を優先する
    intervals: [],
  }));
  const infoCache = new Map<string, KanjiInfo | null>();
  for (const { segment: g, index } of graphemes(text)) {
    let info = infoCache.get(g);
    if (info === undefined) {
      info = charTypeOf(g) === "kanji" ? kanjiInfo(g) : null;
      infoCache.set(g, info);
    }
    if (!info) continue;
    const end = index + g.length;
    requests.forEach((r, i) => {
      if (!matchesClass(info, r)) return;
      const intervals = layers[i]!.intervals;
      const last = intervals[intervals.length - 1];
      if (last && last[1] === index) last[1] = end;
      else intervals.push([index, end]);
    });
  }
  return layers;
}
