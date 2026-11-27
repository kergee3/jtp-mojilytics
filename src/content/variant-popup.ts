// ページ内の異体字ポップアップ（spec 8.2）。特別ハイライトした文字のクリックで、文字の近くに表示する。
//
// - Highlight API はクリックイベントを持たないので、クリック位置の文字を SearchSession に判定させる
// - ポップアップは拡張機能のページ（web_accessible_resources）を iframe で重ねる。ページの CSP やスタイルの影響を受けない
// - iframe は最上位の文書に置く。同一オリジンの iframe の中の文字は、その iframe の位置を足して座標を直す
// - Esc キー、外側のクリック、ページのスクロールで閉じる
// - 編集できる領域（contenteditable）の中の文字は、カーソルの移動を妨げないよう、クリックをページにも渡し、フォーカスも移さない

import { OWN_UI_ATTR } from "./extract";
import type { SearchSession } from "./search-session";
import type { VariantSet } from "@/src/core/variants";
import { POPUP_PAGE, type PopupData, type PopupToContent } from "@/src/shared/messages";

const WIDTH = 320;
const INITIAL_HEIGHT = 200;
const GAP = 6;
const MARGIN = 4;

export class VariantPopup {
  private iframe: HTMLIFrameElement | null = null;
  private anchor: DOMRect | null = null;
  private height = INITIAL_HEIGHT;
  /** 開いたときにポップアップへフォーカスを移すか（編集できる領域の中の文字では移さない） */
  private takeFocus = true;
  private readonly docs = new Set<Document>();

  constructor(
    private readonly session: SearchSession,
    private readonly bodyFontFamily: () => string,
  ) {}

  /** 検索し直したら呼ぶ。特別ハイライトした文字がある文書でクリックを受け付ける */
  refresh() {
    this.detach();
    const docs = this.session.aj1Documents();
    if (docs.size === 0) return;
    docs.add(document); // 外側のクリックで閉じるため、最上位の文書は常に見る
    for (const doc of docs) {
      doc.addEventListener("click", this.onClick, true);
      doc.addEventListener("keydown", this.onKeyDown, true);
      doc.defaultView?.addEventListener("scroll", this.onScroll);
      this.docs.add(doc);
    }
    window.addEventListener("message", this.onMessage);
    window.addEventListener("resize", this.onScroll);
  }

  /** ポップアップを閉じ、イベントの受け付けをやめる */
  detach() {
    this.close();
    for (const doc of this.docs) {
      doc.removeEventListener("click", this.onClick, true);
      doc.removeEventListener("keydown", this.onKeyDown, true);
      doc.defaultView?.removeEventListener("scroll", this.onScroll);
    }
    this.docs.clear();
    window.removeEventListener("message", this.onMessage);
    window.removeEventListener("resize", this.onScroll);
  }

  close() {
    this.iframe?.remove();
    this.iframe = null;
    this.anchor = null;
  }

  private open(set: VariantSet, anchor: DOMRect, takeFocus: boolean) {
    const data: PopupData = { set, bodyFontFamily: this.bodyFontFamily(), focus: takeFocus };
    const url = chrome.runtime.getURL(`/${POPUP_PAGE}`) + "#" + encodeURIComponent(JSON.stringify(data));
    // 編集できる領域にフォーカスがあると、iframe を挿入しただけで iframe にフォーカスが移ることがある（Chrome で確認）。
    // フォーカスを移さないときは、元の要素に戻す
    const previous = document.activeElement;
    let iframe = this.iframe;
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.setAttribute(OWN_UI_ATTR, "");
      iframe.setAttribute("data-testid", "mojilytics-popup");
      iframe.allow = "clipboard-write";
      iframe.title = "異体字の候補";
      // style 属性ではなく CSSOM で指定する（ページの CSP の style-src に妨げられない）
      const style: Record<string, string> = {
        position: "fixed",
        "z-index": "2147483647",
        width: `${WIDTH}px`,
        height: `${INITIAL_HEIGHT}px`,
        margin: "0",
        padding: "0",
        border: "1px solid #bbb",
        "border-radius": "8px",
        "box-shadow": "0 4px 16px rgba(0, 0, 0, 0.25)",
        background: "#fff",
        "color-scheme": "light",
        display: "block",
        "max-width": "none",
        "max-height": "none",
      };
      for (const [k, v] of Object.entries(style)) iframe.style.setProperty(k, v, "important");
      iframe.addEventListener("load", () => {
        if (this.takeFocus) iframe?.focus();
      });
      this.height = INITIAL_HEIGHT;
      document.documentElement.append(iframe);
      this.iframe = iframe;
    }
    iframe.src = url; // 開いたままなら、ハッシュだけが変わる（読み込み直さない）
    this.takeFocus = takeFocus;
    if (takeFocus) iframe.focus();
    else if (previous instanceof HTMLElement && previous !== iframe && document.activeElement !== previous) previous.focus({ preventScroll: true });
    this.anchor = anchor;
    this.place();
  }

  /** 文字の下（入らなければ上）に置き、画面からはみ出さないようにする */
  private place() {
    const iframe = this.iframe;
    const a = this.anchor;
    if (!iframe || !a) return;
    const vw = document.documentElement.clientWidth || innerWidth;
    const vh = innerHeight;
    const h = Math.min(this.height, vh - MARGIN * 2);
    let top = a.bottom + GAP;
    if (top + h > vh - MARGIN && a.top - GAP - h >= MARGIN) top = a.top - GAP - h;
    top = Math.max(MARGIN, Math.min(top, vh - MARGIN - h));
    const left = Math.max(MARGIN, Math.min(a.left - 24, vw - WIDTH - MARGIN));
    iframe.style.setProperty("top", `${top}px`, "important");
    iframe.style.setProperty("left", `${left}px`, "important");
    iframe.style.setProperty("height", `${h}px`, "important");
  }

  private readonly onClick = (e: MouseEvent) => {
    const doc = e.currentTarget as Document;
    if ((e.target as Element | null)?.closest?.(`[${OWN_UI_ATTR}]`)) return;
    const found = this.session.aj1CharAtPoint(doc, e.clientX, e.clientY);
    if (!found) {
      this.close();
      return;
    }
    const editable = (e.target as HTMLElement | null)?.isContentEditable === true;
    if (!editable) {
      // 特別ハイライトの文字のクリックは、リンクの移動などページの動作より優先する
      e.preventDefault();
      e.stopPropagation();
    }
    this.open(found.set, toTopRect(found.rect, doc.defaultView), !editable);
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.iframe) this.close();
  };

  private readonly onScroll = () => this.close();

  private readonly onMessage = (e: MessageEvent) => {
    if (!this.iframe || e.source !== this.iframe.contentWindow) return;
    const msg = e.data as PopupToContent;
    if (msg?.mojilytics !== "popup") return;
    if (msg.type === "close") this.close();
    else if (msg.type === "size" && msg.height > 0) {
      this.height = Math.ceil(msg.height) + 2; // 枠線の分
      this.place();
    }
  };
}

/** 同一オリジンの iframe の中の矩形を、最上位の文書の座標に直す */
function toTopRect(rect: DOMRect, win: Window | null): DOMRect {
  let x = rect.left;
  let y = rect.top;
  for (let w = win; w && w !== window && w.frameElement; w = w.parent) {
    const frame = w.frameElement as HTMLElement;
    const r = frame.getBoundingClientRect();
    x += r.left + frame.clientLeft;
    y += r.top + frame.clientTop;
  }
  return new DOMRect(x, y, rect.width, rect.height);
}
