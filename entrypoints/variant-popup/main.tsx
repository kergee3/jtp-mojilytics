// ページ内の異体字ポップアップ（spec 8.2）。Content Script がページに iframe で重ねて表示する。
// 表示する内容（PopupData）は URL のハッシュに JSON で入っている。別の字をクリックするとハッシュだけが変わる。
// 大きさの変化と「閉じる」は window.postMessage で Content Script に伝える。

import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { PopupData, PopupToContent } from "@/src/shared/messages";
import { DEFAULT_SETTINGS, loadSettings, resolveGlyphStyle, type Settings } from "@/src/shared/settings";
import { VariantCards } from "@/src/ui/VariantCards";
import "./style.css";

function readHash(): PopupData | null {
  try {
    return JSON.parse(decodeURIComponent(location.hash.slice(1))) as PopupData;
  } catch {
    return null;
  }
}

function post(msg: PopupToContent) {
  parent.postMessage(msg, "*");
}

function focusSelected() {
  document.querySelector<HTMLElement>(".variant-card.selected")?.focus({ preventScroll: true });
}

function Popup() {
  const [data, setData] = useState(readHash);
  const [glyphSetting, setGlyphSetting] = useState<Settings["glyphStyle"]>(DEFAULT_SETTINGS.glyphStyle);
  useEffect(() => {
    loadSettings().then((s) => setGlyphSetting(s.glyphStyle));
    const onHash = () => setData(readHash());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") post({ mojilytics: "popup", type: "close" });
    };
    addEventListener("hashchange", onHash);
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("hashchange", onHash);
      removeEventListener("keydown", onKey);
    };
  }, []);

  // キーボードで操作できるよう、選んだ字のカードにフォーカスを置く。
  // 編集できる領域の文字をクリックしたとき（data.focus が偽）は置かない（ページのカーソルを奪わない）
  useEffect(() => {
    if (data?.focus) focusSelected();
  }, [data]);

  if (!data) return null;
  return (
    <div class="popup" role="dialog" aria-label={`「${data.set.source}」の異体字の候補`}>
      <button class="close" onClick={() => post({ mojilytics: "popup", type: "close" })} aria-label="閉じる" title="閉じる（Esc）">
        ×
      </button>
      <VariantCards key={data.set.source} set={data.set} style={resolveGlyphStyle(glyphSetting, data.bodyFontFamily)} />
    </div>
  );
}

render(<Popup />, document.getElementById("app")!);

// 中身の高さを Content Script に伝え、iframe の高さを合わせてもらう
new ResizeObserver(() => post({ mojilytics: "popup", type: "size", height: document.documentElement.scrollHeight })).observe(document.body);
