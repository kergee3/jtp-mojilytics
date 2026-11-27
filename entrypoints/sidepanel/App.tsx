import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AnalysisResult, BackgroundToPanel, ContentToPanel } from "@/src/shared/messages";
import { DEFAULT_EXTRACT_OPTIONS } from "@/src/content/extract";
import { detectGlyphStyle, GLYPH_FONT_FAMILY } from "@/src/core/font-style";
import { FIXED_TAB_ID, InjectError, injectAndConnect, resolveTargetTab } from "./connection";
import { CharTypeView } from "./CharTypeView";
import { GlyphTest } from "./GlyphTest";

type State =
  | { status: "analyzing" }
  | { status: "ready"; result: AnalysisResult; changed: boolean }
  /** 分析していない（権限がない・ページが遷移した）。message で理由を、detail で元のエラーを示す */
  | { status: "idle"; message: string; noPermission?: boolean; detail?: string }
  | { status: "error"; message: string };

type Tab = "charTypes" | "kanji" | "search";
const TABS: [Tab, string][] = [
  ["charTypes", "文字種"],
  ["kanji", "漢字分類"],
  ["search", "検索"],
];

const NO_PERMISSION_MESSAGE = "このタブはまだ分析できません。ツールバーの mojilytics のアイコンをクリックすると、このタブを分析します。";

/** 任意の権限（spec 2.1）。許可すると、アイコンをクリックしなくてもタブの切り替え時に分析できる */
const ALL_SITES = { origins: ["<all_urls>"] };

export function App() {
  const [state, setState] = useState<State>({ status: "analyzing" });
  const [tab, setTab] = useState<Tab>("charTypes");
  const connection = useRef<{ close: () => void } | null>(null);
  const targetTabId = useRef<number | null>(null);
  /** 分析の要求番号。タブを素早く切り替えたとき、古い要求の結果を捨てる */
  const generation = useRef(0);

  const analyze = useCallback(async () => {
    const gen = ++generation.current;
    const update = (s: State | ((prev: State) => State)) => {
      if (gen === generation.current) setState(s);
    };
    connection.current?.close();
    connection.current = null;
    setState({ status: "analyzing" });
    const target = await resolveTargetTab();
    if (target?.id === undefined) {
      update({ status: "error", message: "対象のタブが見つかりません" });
      return;
    }
    targetTabId.current = target.id;
    try {
      const conn = await injectAndConnect(
        target.id,
        (msg: ContentToPanel) => {
          if (msg.type === "analysis") update({ status: "ready", result: msg, changed: false });
          else if (msg.type === "pageChanged") update((s) => (s.status === "ready" ? { ...s, changed: true } : s));
          else if (msg.type === "error") update({ status: "error", message: msg.message });
        },
        () => update({ status: "idle", message: "ページが移動または再読み込みされました。" }),
      );
      if (gen !== generation.current) {
        conn.close();
        return;
      }
      connection.current = conn;
      conn.send({ type: "analyze", options: DEFAULT_EXTRACT_OPTIONS });
    } catch (e) {
      if (e instanceof InjectError && e.noPermission)
        update({ status: "idle", message: NO_PERMISSION_MESSAGE, noPermission: true, detail: e.message });
      else update({ status: "error", message: `このページは分析できません（chrome:// のページ、Chrome ウェブストアなど）。\n${String(e)}` });
    }
  }, []);

  // パネルを開いたら分析する。ツールバーのアイコンのクリック（Service Worker から通知）、
  // タブの切り替え、ページの読み込み完了でも分析を試みる（権限がなければアイコンのクリックを案内する）
  useEffect(() => {
    void analyze();
    if (FIXED_TAB_ID !== null) return;
    let windowId: number | undefined;
    chrome.windows.getCurrent().then((w) => (windowId = w.id));
    const onActivated = (info: chrome.tabs.OnActivatedInfo) => {
      if (info.windowId === windowId) void analyze();
    };
    const onUpdated = (tabId: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (tabId === targetTabId.current && info.status === "complete") void analyze();
    };
    const onMessage = (msg: BackgroundToPanel) => {
      if (msg.type === "actionClicked") void analyze();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.runtime.onMessage.addListener(onMessage);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.runtime.onMessage.removeListener(onMessage);
      connection.current?.close();
    };
  }, [analyze]);

  /** 全サイトへのアクセスを求める（ボタンのクリックの中で呼ぶ必要がある） */
  const requestAllSites = async () => {
    if (await chrome.permissions.request(ALL_SITES)) void analyze();
  };

  const result = state.status === "ready" ? state.result : null;
  const glyphStyle = detectGlyphStyle(result?.page.bodyFontFamily ?? "");

  return (
    <main>
      <header>
        <h1>mojilytics</h1>
        <button onClick={analyze} disabled={state.status === "analyzing"} data-testid="analyze">
          {state.status === "ready" ? "再分析" : "このタブを分析"}
        </button>
      </header>

      {state.status === "analyzing" && <p class="status">分析中…</p>}
      {state.status === "idle" && (
        <div class="idle" data-testid="idle">
          <p class="status">{state.message}</p>
          {state.noPermission && (
            <>
              <p class="note">
                アイコンをクリックしなくても、タブを切り替えたときに自動で分析させたい場合は、すべてのサイトへのアクセスを許可してください（任意）。
              </p>
              <button onClick={requestAllSites}>すべてのサイトで自動分析を許可</button>
            </>
          )}
          {state.detail && (
            <details class="detail">
              <summary>詳細</summary>
              <pre>{state.detail}</pre>
            </details>
          )}
        </div>
      )}
      {state.status === "error" && <p class="status error">{state.message}</p>}

      {result && (
        <>
          <section class="page-info">
            <p class="page-title">{result.page.title || "(無題)"}</p>
            <p class="page-url">{result.page.url}</p>
            <p class="summary">
              総文字数 <strong data-testid="total">{result.stats.total.toLocaleString("ja-JP")}</strong>
              <span class="sub">
                （テキストノード {result.textNodes.toLocaleString("ja-JP")}・{result.elapsedMs} ms）
              </span>
            </p>
            {state.status === "ready" && state.changed && (
              <p class="changed" data-testid="changed">
                ページが変更されました。最新の内容を数えるには「再分析」を押してください。
              </p>
            )}
          </section>

          <nav class="tabs" role="tablist">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} class={tab === id ? "active" : ""} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </nav>

          {tab === "charTypes" && <CharTypeView stats={result.stats} />}
          {tab === "kanji" && <p class="note">漢字分類の表示は Phase 4 で実装します。</p>}
          {tab === "search" && <p class="note">検索は Phase 5 で実装します。</p>}

          <p class="note">
            字形表示の書体: {GLYPH_FONT_FAMILY[glyphStyle]}（body の font-family: {result.page.bodyFontFamily || "なし"}）
          </p>
        </>
      )}

      <GlyphTest style={glyphStyle} />
    </main>
  );
}
