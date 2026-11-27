import { PORT_NAME, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";
import { extractText, OWN_UI_ATTR, type Extracted } from "@/src/content/extract";
import { Highlighter, type HighlightLayer } from "@/src/content/highlight";
import { SearchSession } from "@/src/content/search-session";
import { VariantPopup } from "@/src/content/variant-popup";
import { analyzeText } from "@/src/core/stats";
import { graphemes } from "@/src/core/segment";
import { charTypeOf } from "@/src/core/char-type";
import { kanjiInfo, type KanjiInfo } from "@/src/core/kanji-db";
import { highlightName, matchesClass, type HighlightRequest } from "@/src/core/highlight-classes";

declare global {
  interface Window {
    __mojilyticsLoaded?: boolean;
  }
}

/** ページ変更の通知を待つ時間（ms）。連続する変更をまとめて 1 回だけ通知する */
const CHANGE_DEBOUNCE_MS = 1000;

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
    const variantPopup = new VariantPopup(searchSession, () => bodyFontFamily);

    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== PORT_NAME) return;
      const send = (msg: ContentToPanel) => port.postMessage(msg);

      // SPA の画面の切り替え（history.pushState など）。ページの再読み込みと違い Content Script は残るので、自分で検知する。
      // # 以降だけの変化（ページ内リンク）は対象にしない
      const onNavigate = () => {
        if (urlChangeNotified || !isUrlChanged()) return;
        urlChangeNotified = true;
        send({ type: "pageChanged", urlChanged: true });
      };
      const navigation = (window as Window & { navigation?: EventTarget }).navigation;
      navigation?.addEventListener("navigatesuccess", onNavigate);
      window.addEventListener("popstate", onNavigate);

      port.onMessage.addListener((msg: PanelToContent) => {
        try {
          switch (msg.type) {
            case "analyze": {
              classHighlighter.clear(); // 抽出し直すので古い Range は使わない
              const t0 = performance.now();
              variantPopup.detach();
              extracted = extractText(document, msg.options);
              const stats = analyzeText(extracted.text);
              searchSession.reset(extracted, stats.frequency.kanji);
              bodyFontFamily = document.body ? getComputedStyle(document.body).fontFamily : "";
              analyzedUrl = urlKey();
              urlChangeNotified = false;
              send({
                type: "analysis",
                page: { url: location.href, title: document.title, bodyFontFamily },
                stats,
                textNodes: extracted.segments.length,
                elapsedMs: Math.round(performance.now() - t0),
              });
              watchChanges(() => send({ type: "pageChanged", urlChanged: isUrlChanged() }));
              break;
            }
            case "highlight": {
              if (!extracted || msg.requests.length === 0) {
                classHighlighter.clear();
                send({ type: "highlighted", seq: msg.seq, ranges: 0, truncated: false, elapsedMs: 0 });
                break;
              }
              const t0 = performance.now();
              const result = classHighlighter.apply(extracted, classLayers(extracted.text, msg.requests));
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
          send({ type: "error", message: e instanceof Error ? e.message : String(e) });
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
      });
    });

    function isUrlChanged() {
      return analyzedUrl !== "" && urlKey() !== analyzedUrl;
    }

    /** 分析後のページ変更を検知して 1 回だけ通知する（自動では再分析しない。spec 10 章） */
    function watchChanges(notify: () => void) {
      observer?.disconnect();
      let timer: ReturnType<typeof setTimeout> | undefined;
      observer = new MutationObserver((records) => {
        const relevant = records.some((r) => {
          const target = r.target instanceof Element ? r.target : r.target.parentElement;
          return !target?.closest(`[${OWN_UI_ATTR}]`);
        });
        if (!relevant) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          observer?.disconnect();
          observer = null;
          notify();
        }, CHANGE_DEBOUNCE_MS);
      });
      observer.observe(document.body ?? document.documentElement, { subtree: true, childList: true, characterData: true });
    }
  },
});

/** # 以降を除いた URL */
function urlKey(): string {
  return location.href.replace(/#.*$/, "");
}

/** 漢字分類ごとに、当てはまる文字の範囲を集める。連続する文字は 1 つの範囲にまとめる */
function classLayers(text: string, requests: HighlightRequest[]): HighlightLayer[] {
  const layers: HighlightLayer[] = requests.map((r, i) => ({
    name: highlightName(r.id),
    color: r.color,
    priority: requests.length - i, // 一覧の上にある分類を優先する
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
