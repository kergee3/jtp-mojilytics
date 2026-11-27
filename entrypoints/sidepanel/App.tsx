import { useEffect, useState } from "preact/hooks";
import { CONTENT_SCRIPT_FILE, PORT_NAME, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";
import { detectGlyphStyle, GLYPH_FONT_FAMILY, type GlyphStyle } from "@/src/core/font-style";
import { ensureGlyphs } from "@/src/shared/glyph-font";

type State =
  | { status: "idle" }
  | { status: "connecting" }
  | { status: "connected"; page: Extract<ContentToPanel, { type: "pong" }>; style: GlyphStyle }
  | { status: "error"; message: string };

/** 字形表示テスト用（spec 5.2 の例）。[基底字, VS の番号, 説明] */
const GLYPH_SAMPLES: [string, number | null, string][] = [
  ["葛", null, "葛 U+845B（代表字）"],
  ["葛", 0, "葛 + U+E0100（異体字）"],
  ["辻", null, "辻 U+8FBB（代表字）"],
  ["辻", 0, "辻 + U+E0100（異体字）"],
  ["父", null, "父 U+7236（代表字）"],
  ["父", 1, "父 + U+E0101（異体字）"],
];
const sampleText = ([base, vs]: (typeof GLYPH_SAMPLES)[number]) =>
  vs === null ? base : base + String.fromCodePoint(0xe0100 + vs);

async function connectToActiveTab(): Promise<Extract<ContentToPanel, { type: "pong" }>> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) throw new Error("対象のタブが見つかりません");
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [CONTENT_SCRIPT_FILE] });
  } catch (e) {
    throw new Error(
      "このページには注入できません。chrome:// などのページか、ツールバーのアイコンをこのタブでまだクリックしていない可能性があります。\n" +
        String(e),
    );
  }
  const port = chrome.tabs.connect(tab.id, { name: PORT_NAME });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Content Script から応答がありません")), 3000);
    port.onMessage.addListener((msg: ContentToPanel) => {
      if (msg.type === "pong") {
        clearTimeout(timer);
        port.disconnect();
        resolve(msg);
      }
    });
    port.postMessage({ type: "ping" } satisfies PanelToContent);
  });
}

export function App() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [fontStatus, setFontStatus] = useState<"loading" | "ok" | "failed">("loading");

  const analyze = async () => {
    setState({ status: "connecting" });
    try {
      const page = await connectToActiveTab();
      setState({ status: "connected", page, style: detectGlyphStyle(page.bodyFontFamily) });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  // パネルを開いたら、いまのタブを分析する
  useEffect(() => {
    void analyze();
    const reset = () => setState({ status: "idle" });
    const onUpdated = (_id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.status === "complete") reset();
    };
    chrome.tabs.onActivated.addListener(reset);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(reset);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);

  const style: GlyphStyle = state.status === "connected" ? state.style : "sans";
  useEffect(() => {
    setFontStatus("loading");
    ensureGlyphs(style, GLYPH_SAMPLES.map(sampleText).join("")).then((ok) => setFontStatus(ok ? "ok" : "failed"));
  }, [style]);

  return (
    <main>
      <header>
        <h1>mojilytics</h1>
        <button onClick={analyze} disabled={state.status === "connecting"}>
          {state.status === "idle" ? "このタブを分析" : "再分析"}
        </button>
      </header>

      {state.status === "connecting" && <p>接続中…</p>}
      {state.status === "idle" && <p>タブが切り替わりました。「このタブを分析」を押してください。</p>}
      {state.status === "error" && <p class="error">{state.message}</p>}
      {state.status === "connected" && (
        <section>
          <p class="page-title">{state.page.title || "(無題)"}</p>
          <p class="page-url">{state.page.url}</p>
          <dl>
            <dt>body の font-family</dt>
            <dd>{state.page.bodyFontFamily || "(なし)"}</dd>
            <dt>字形表示の書体</dt>
            <dd>
              {GLYPH_FONT_FAMILY[state.style]}（{state.style === "serif" ? "明朝系" : "ゴシック系"}）
            </dd>
          </dl>
        </section>
      )}

      <section>
        <h2>字形表示テスト</h2>
        <p class="note">
          {GLYPH_FONT_FAMILY[style]} を text= 付きで読み込んでいます：
          {fontStatus === "loading" ? "読み込み中…" : fontStatus === "ok" ? "読み込み完了" : "読み込みに失敗しました"}
        </p>
        <ul class="glyphs" style={{ fontFamily: `"${GLYPH_FONT_FAMILY[style]}"` }}>
          {GLYPH_SAMPLES.map((s) => (
            <li key={s[2]}>
              <span class="glyph">{sampleText(s)}</span>
              <span class="label">{s[2]}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
