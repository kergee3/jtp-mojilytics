import { PORT_NAME, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";

declare global {
  interface Window {
    __mojilyticsLoaded?: boolean;
  }
}

// manifest には登録せず、サイドパネルから chrome.scripting.executeScript で注入する（spec 2.1）
export default defineContentScript({
  matches: [],
  registration: "runtime",
  main() {
    if (window.__mojilyticsLoaded) return; // 二重注入を防ぐ
    window.__mojilyticsLoaded = true;

    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== PORT_NAME) return;
      port.onMessage.addListener((msg: PanelToContent) => {
        switch (msg.type) {
          case "ping": {
            const reply: ContentToPanel = {
              type: "pong",
              url: location.href,
              title: document.title,
              bodyFontFamily: document.body ? getComputedStyle(document.body).fontFamily : "",
            };
            port.postMessage(reply);
            break;
          }
        }
      });
    });
  },
});
