import { PORT_NAME, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";
import { extractText, OWN_UI_ATTR, type Extracted } from "@/src/content/extract";
import { analyzeText } from "@/src/core/stats";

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

    /** 最後に抽出した結果。後のフェーズでハイライト・検索に使う */
    let extracted: Extracted | null = null;
    let observer: MutationObserver | null = null;

    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== PORT_NAME) return;
      const send = (msg: ContentToPanel) => port.postMessage(msg);

      port.onMessage.addListener((msg: PanelToContent) => {
        if (msg.type !== "analyze") return;
        try {
          const t0 = performance.now();
          extracted = extractText(document, msg.options);
          const stats = analyzeText(extracted.text);
          send({
            type: "analysis",
            page: {
              url: location.href,
              title: document.title,
              bodyFontFamily: document.body ? getComputedStyle(document.body).fontFamily : "",
            },
            stats,
            textNodes: extracted.segments.length,
            elapsedMs: Math.round(performance.now() - t0),
          });
          watchChanges(() => send({ type: "pageChanged" }));
        } catch (e) {
          send({ type: "error", message: e instanceof Error ? e.message : String(e) });
        }
      });

      port.onDisconnect.addListener(() => {
        observer?.disconnect();
        observer = null;
      });
    });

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
