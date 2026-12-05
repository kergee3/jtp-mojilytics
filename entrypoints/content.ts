import { PORT_NAME, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";
import { extractText, OWN_UI_ATTR, scrollToOffset, type Extracted, type ExtractOptions } from "@/src/content/extract";
import { Highlighter, type HighlightLayer } from "@/src/content/highlight";
import { SearchSession } from "@/src/content/search-session";
import { VariantPopup } from "@/src/content/variant-popup";
import { currentSelectionRange, isUsableRange, watchSelection } from "@/src/content/selection";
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

// manifest には登録せず、サイドパネルから chrome.scripting.executeScript で注入する（spec 2.1）
export default defineContentScript({
  matches: [],
  registration: "runtime",
  main() {
    if (window.__mojilyticsLoaded) return; // 二重注入を防ぐ
    window.__mojilyticsLoaded = true;

    /** 最後に抽出した結果。ハイライト・検索に使う */
    let extracted: Extracted | null = null;
    let observer: MutationObserver | null = null;
    const classHighlighter = new Highlighter();
    const searchSession = new SearchSession();
    let bodyFontFamily = "";
    /** 分析したときの URL（# 以降を除く）。同じタブの中での画面の切り替え（SPA）を検知する */
    let analyzedUrl = "";
    let urlChangeNotified = false;
    /** 選択部分を分析したときの範囲。選択がないときの「再分析」で数え直す（DOM が変わっても位置は追従する） */
    let scopeRange: Range | null = null;
    let stopSelectionWatch: (() => void) | null = null;
    const variantPopup = new VariantPopup(searchSession, () => bodyFontFamily);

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

      /**
       * 分析して結果を送り、その後の変更を監視する。range は選択部分を分析するときの範囲（ページ全体なら null）。
       * fresh は抽出し直したばかりのテキスト（自動で数え直すとき）
       */
      const analyze = (options: ExtractOptions, range: Range | null, fresh?: Extracted) => {
        classHighlighter.clear(); // 抽出し直すので古い Range は使わない
        const t0 = performance.now();
        variantPopup.detach();
        extracted = fresh ?? extractText(document, options, range);
        if (range && !extracted.text) {
          stopAnalysis();
          send({ type: "noSelection", reason: "empty" });
          return;
        }
        const stats = analyzeText(extracted.text);
        searchSession.reset(extracted, stats.frequency.kanji);
        bodyFontFamily = document.body ? getComputedStyle(document.body).fontFamily : "";
        analyzedUrl = urlKey();
        urlChangeNotified = false;
        send({
          type: "analysis",
          page: { url: location.href, title: document.title, bodyFontFamily },
          scope: range ? "selection" : "all",
          stats,
          textNodes: extracted.segments.length,
          elapsedMs: Math.round(performance.now() - t0),
        });
        watchChanges(options, range, (changedAt, latest) => {
          // 読み込み直後の変化（同じ画面のまま）は数え直す。サイドパネルはハイライトと検索を付け直す
          if (!isUrlChanged() && isSettling(changedAt)) {
            try {
              analyze(options, range, latest);
            } catch (e) {
              sendError(e);
            }
          } else send({ type: "pageChanged", reason: isUrlChanged() ? "url" : "content" });
        });
        stopSelectionWatch?.();
        stopSelectionWatch = range ? watchSelection(range, () => send({ type: "pageChanged", reason: "selection" })) : null;
      };

      /** 分析した結果を捨て、ハイライトと監視をやめる */
      const stopAnalysis = () => {
        extracted = null;
        classHighlighter.clear();
        searchSession.reset(null);
        variantPopup.detach();
        observer?.disconnect();
        observer = null;
        stopSelectionWatch?.();
        stopSelectionWatch = null;
      };

      port.onMessage.addListener((msg: PanelToContent) => {
        try {
          switch (msg.type) {
            case "analyze": {
              let range: Range | null = null;
              if (msg.scope === "selection") {
                range = currentSelectionRange() ?? (isUsableRange(scopeRange) ? scopeRange : null);
                if (!range) {
                  stopAnalysis();
                  send({ type: "noSelection", reason: "none" });
                  break;
                }
                scopeRange = range;
              }
              analyze(msg.options, range);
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
            case "search": {
              const t0 = performance.now();
              const result = searchSession.run(msg.query, msg.options);
              send({ ...result, seq: msg.seq, elapsedMs: Math.round(performance.now() - t0) });
              variantPopup.refresh();
              break;
            }
            case "focusHit":
              searchSession.focus(msg.index);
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
     * 分析後のページ変更を検知して 1 回だけ onChange を呼ぶ（自動では再分析しない。spec 10 章）。
     * DOM が変わっても、数える文字が変わらなければ呼ばない。読み込み直後のページの JS による
     * 要素の組み替え（Wikipedia の表示設定メニューなど）や、非表示の要素の追加で通知しないため。
     * range は選択部分を分析したときの範囲で、その中の文字だけを比べる。
     * changedAt は一続きの変更の最初の時刻（performance.now()）、latest は抽出し直したテキスト
     */
    function watchChanges(options: ExtractOptions, range: Range | null, onChange: (changedAt: number, latest: Extracted) => void) {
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
          const latest = extractText(document, options, range);
          if (extracted && latest.text === extracted.text) return; // 監視を続ける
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
