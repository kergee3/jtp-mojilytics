import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AnalysisResult, AnalysisScope, BackgroundToPanel, ContentToPanel, PageChangeReason, PanelToContent } from "@/src/shared/messages";
import { GLYPH_FONT_FAMILY } from "@/src/core/font-style";
import { HIGHLIGHT_CLASS_IDS, type GradedClassId, type HighlightClassId } from "@/src/core/highlight-classes";
import { DEFAULT_SEARCH_OPTIONS, EXACT_SEARCH_OPTIONS, type SearchOptions } from "@/src/core/search";
import { loadSettings, panelZoom, resolveGlyphStyle, saveSettings, type Settings } from "@/src/shared/settings";
import { FIXED_TAB_ID, InjectError, injectAndConnect, resolveTargetTab } from "./connection";
import { INJECT_FAILURE_MESSAGES } from "@/src/shared/inject-error";
import { CharPickContext, type CharPick } from "./CharList";
import { CharTypeView } from "./CharTypeView";
import { KanjiView, type HighlightState } from "./KanjiView";
import { SettingsView } from "./SettingsView";
import { SearchView, type SearchResult } from "./SearchView";

type State =
  | { status: "analyzing" }
  /** version は分析結果を受け取るたびに増える（ハイライトと検索を付け直すきっかけにする） */
  /**
   * changed: 分析した後にページが変わった（content: 内容が変わった / url: 同じタブの中で別の画面に移った /
   * selection: 選択部分を分析した後に別の範囲を選んだ）
   */
  | { status: "ready"; result: AnalysisResult; changed: false | PageChangeReason; version: number }
  /**
   * 分析していない（権限がない・ページが遷移した・選択がない）。message で理由を、detail で元のエラーを示す。
   * noSelection は選択部分を分析しようとして選択がなかった（「すべてを分析」ボタンを出す）
   */
  | { status: "idle"; message: string; noPermission?: boolean; noSelection?: boolean; detail?: string }
  | { status: "error"; message: string; detail?: string };

type Tab = "charTypes" | "kanji" | "search";
const TABS: [Tab, string][] = [
  ["charTypes", "文字種"],
  ["kanji", "漢字分類"],
  ["search", "検索"],
];

/** 任意の権限（spec 2.1）。許可すると、アイコンをクリックしなくてもタブの切り替え時に分析できる */
const ALL_SITES = { origins: ["<all_urls>"] };

/** 分析する範囲の切り替え（spec 3.4・3.5、9 章） */
const SCOPES: [AnalysisScope, string][] = [
  ["all", "すべて"],
  ["main", "本文"],
  ["selection", "選択部分"],
];

/** 分析する範囲の既定（spec 3.5） */
const DEFAULT_SCOPE: AnalysisScope = "main";

const NO_SELECTION_MESSAGES = {
  none: "ページで分析したい部分を選択してから「再分析」を押してください。",
  empty: "選択した部分に数えられる文字がありません（入力欄の中の文字や、非表示の文字は数えません）。",
};

/** 変化の知らせが重なったときに、どれを表示するか。URL の変化 > 選択の変化 > 内容の変化 */
const CHANGE_PRIORITY: Record<PageChangeReason, number> = { content: 0, selection: 1, url: 2 };

/** 検索語の入力が止まってから検索するまでの時間（ms） */
const SEARCH_DEBOUNCE_MS = 300;

/** %E3%83… のようにエンコードされた URL を読める形にする */
function displayUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [state, setState] = useState<State>({ status: "analyzing" });
  const [tab, setTab] = useState<Tab>("charTypes");
  /** 分析する範囲。保存しない（サイドパネルを開くたびに「本文」に戻る。spec 3.5） */
  const [scope, setScope] = useState<AnalysisScope>(DEFAULT_SCOPE);
  const scopeRef = useRef<AnalysisScope>(DEFAULT_SCOPE);
  /** 「範囲を表示」で、本文として数えた文字に色を付けているか。抽出し直したら消える */
  const [mainShown, setMainShown] = useState(false);
  const [selected, setSelected] = useState<HighlightClassId[]>([]);
  /** 学年を選べる分類の学年（0 = 全て） */
  const [grades, setGrades] = useState<Record<GradedClassId, number>>({ edu: 0, nonEdu: 0 });
  const [highlightResult, setHighlightResult] = useState<HighlightState["result"]>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOptions, setSearchOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [currentHit, setCurrentHit] = useState(-1);
  /** 文字の一覧のボックスから検索した（その字だけに完全一致で検索する。検索語かオプションを変えると通常の検索に戻る） */
  const [exactSearch, setExactSearch] = useState(false);
  /** 「再分析」ボタンで増やす。タブの中身を作り直し、行の開閉などの表示の状態も初めに戻す */
  const [resetCount, setResetCount] = useState(0);

  const connection = useRef<{ send: (msg: PanelToContent) => void; close: () => void } | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const targetTabId = useRef<number | null>(null);
  /** 分析の要求番号。タブを素早く切り替えたとき、古い要求の結果を捨てる */
  const generation = useRef(0);
  /** ハイライトの要求番号。前の要求への応答が後から届いても表示しない */
  const highlightSeq = useRef(0);
  /** 次のハイライトで、最初の文字へスクロールする分類（チェックを入れた分類・学年を変えた教育漢字） */
  const highlightScrollTo = useRef<HighlightClassId | undefined>(undefined);
  /** 検索の要求番号。前の検索の結果が後から届いても表示しない */
  const searchSeq = useRef(0);
  /** 次の検索を待たずにすぐ送る（文字のボックスをクリックしたとき） */
  const searchNow = useRef(false);
  /** 受け取った分析結果の数。Content Script が読み込み直後に自動で数え直したときも増える */
  const analysisCount = useRef(0);

  const analyze = useCallback(async () => {
    const current = settingsRef.current;
    if (!current) return;
    const gen = ++generation.current;
    const update = (s: State | ((prev: State) => State)) => {
      if (gen === generation.current) setState(s);
    };
    connection.current?.close();
    connection.current = null;
    setState({ status: "analyzing" });
    setHighlightResult(null);
    setSearchResult(null);
    setCurrentHit(-1);
    const target = await resolveTargetTab();
    if (target?.id === undefined) {
      update({ status: "error", message: "対象のタブが見つかりません" });
      return;
    }
    targetTabId.current = target.id;
    try {
      const conn = await injectAndConnect(
        target.id,
        target.url ?? target.pendingUrl,
        (msg: ContentToPanel) => {
          if (gen !== generation.current) return;
          if (msg.type === "analysis") {
            setMainShown(false); // Content Script は抽出し直すと色を消す
            setState({ status: "ready", result: msg, changed: false, version: ++analysisCount.current });
          }
          else if (msg.type === "pageChanged")
            setState((s) =>
              s.status === "ready" && (!s.changed || CHANGE_PRIORITY[msg.reason] > CHANGE_PRIORITY[s.changed]) ? { ...s, changed: msg.reason } : s,
            );
          else if (msg.type === "noSelection") setState({ status: "idle", message: NO_SELECTION_MESSAGES[msg.reason], noSelection: true });
          else if (msg.type === "highlighted") {
            if (msg.seq === highlightSeq.current) setHighlightResult({ ranges: msg.ranges, truncated: msg.truncated, elapsedMs: msg.elapsedMs });
          } else if (msg.type === "searchResult") {
            if (msg.seq !== searchSeq.current) return; // 検索語・オプションを変えた後に届いた、前の検索の結果
            setSearchResult(msg);
            setCurrentHit(msg.total > 0 ? 0 : -1);
          }
          else if (msg.type === "error") setState({ status: "error", message: msg.message });
        },
        () => update({ status: "idle", message: "ページが移動または再読み込みされました。" }),
      );
      if (gen !== generation.current) {
        conn.close();
        return;
      }
      connection.current = conn;
      conn.send({ type: "analyze", options: { includeRuby: current.includeRuby, includeHidden: current.includeHidden }, scope: scopeRef.current });
    } catch (e) {
      const kind = e instanceof InjectError ? e.kind : "unknown";
      const detail = e instanceof Error ? e.message : String(e);
      if (kind === "noPermission") update({ status: "idle", message: INJECT_FAILURE_MESSAGES.noPermission, noPermission: true, detail });
      else update({ status: "error", message: INJECT_FAILURE_MESSAGES[kind], detail });
    }
  }, []);

  // 設定を読み込んでから最初の分析をする
  useEffect(() => {
    loadSettings().then((s) => {
      settingsRef.current = s;
      setSettings(s);
      void analyze();
    });
  }, [analyze]);

  // 文字の大きさ: サイドパネル全体を拡大する
  const panelSize = settings?.panelSize ?? "normal";
  useEffect(() => {
    document.documentElement.style.zoom = String(panelZoom(panelSize));
    document.documentElement.dataset.panelSize = panelSize;
  }, [panelSize]);

  // ツールバーのアイコンのクリック（Service Worker から通知）、タブの切り替え、ページの読み込み完了でも分析を試みる
  // （権限がなければアイコンのクリックを案内する）
  useEffect(() => {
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

  // 分析が終わったとき・選んだ分類や色が変わったときに、ハイライトを付け直す
  const version = state.status === "ready" ? state.version : null;
  useEffect(() => {
    if (version === null || !settings || !connection.current) return;
    setHighlightResult(null); // 結果が届くまで、前の結果を表示しない
    const scrollTo = highlightScrollTo.current;
    highlightScrollTo.current = undefined;
    connection.current.send({
      type: "highlight",
      seq: ++highlightSeq.current,
      requests: selected.map((id) => ({ id, color: settings.colors[id], ...(id in grades ? { grade: grades[id as GradedClassId] } : {}) })),
      ...(scrollTo && selected.includes(scrollTo) ? { scrollTo } : {}),
    });
  }, [version, selected, grades, settings?.colors]);

  // 分析が終わったとき・検索語やオプションが変わったときに検索する（入力中は待つ）。
  // 日本の異体字の同一視は、検索タブではなく設定で指定する
  const jpVariants = settings?.searchJpVariants ?? false;
  useEffect(() => {
    if (version === null) return;
    const delay = searchNow.current ? 0 : SEARCH_DEBOUNCE_MS;
    searchNow.current = false;
    const timer = setTimeout(() => {
      const options = exactSearch ? EXACT_SEARCH_OPTIONS : { ...searchOptions, jpVariants };
      connection.current?.send({ type: "search", query: searchQuery, options, seq: ++searchSeq.current });
    }, delay);
    return () => clearTimeout(timer);
  }, [version, searchQuery, searchOptions, jpVariants, exactSearch]);

  /** 表示しているヒット一覧の index 番目へ移る。番号は、その一覧を返した検索の番号（Content Script が別の出現を付けていれば無視される） */
  const focusHit = (index: number) => {
    if (!searchResult) return;
    setCurrentHit(index);
    connection.current?.send({ type: "focusOccurrence", index, seq: searchResult.seq });
  };

  /**
   * 文字の一覧のボックスのクリック: その字を検索してハイライトし、最初の出現へスクロールする（検索側で最初のヒットを選ぶ）。
   * 同じ字をもう一度クリックすると、次の出現へ移る（最後まで行ったら最初に戻る）
   */
  const clearCharPick = () => {
    searchNow.current = true;
    setExactSearch(false);
    setSearchQuery("");
  };
  const pickPosition = exactSearch && searchResult?.query === searchQuery ? { current: currentHit, total: searchResult.total } : null;
  /** 前後の出現へ移る（delta = -1 / 1。端まで行ったら反対の端に戻る） */
  const moveCharPick = (delta: number) => {
    if (pickPosition && pickPosition.total > 0) focusHit((pickPosition.current + delta + pickPosition.total) % pickPosition.total);
  };
  const charPick: CharPick = {
    picked: exactSearch ? searchQuery : null,
    position: pickPosition,
    onClear: clearCharPick,
    onMove: moveCharPick,
    onPick: (g) => {
      if (exactSearch && searchQuery === g) {
        moveCharPick(1);
        return;
      }
      searchNow.current = true;
      setExactSearch(true);
      setSearchQuery(g);
    },
  };

  // 一覧から検索しているときは ← → で前後の出現へ移り、Esc で解除する。
  // 入力欄・タブ・ヒット一覧では、それぞれのキー操作を優先する
  const charPickRef = useRef(charPick);
  charPickRef.current = charPick;
  useEffect(() => {
    if (!exactSearch) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [role="tablist"], [role="listbox"]')) return;
      const pick = charPickRef.current;
      if (e.key === "Escape") pick.onClear();
      else if (e.key === "ArrowLeft") pick.onMove(-1);
      else if (e.key === "ArrowRight") pick.onMove(1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [exactSearch]);

  const changeSettings = (next: Settings) => {
    const prev = settingsRef.current;
    settingsRef.current = next;
    setSettings(next);
    void saveSettings(next);
    if (prev && (prev.includeRuby !== next.includeRuby || prev.includeHidden !== next.includeHidden)) void analyze();
  };

  /** タブの切り替え（← → Home End。WAI-ARIA のタブのパターン） */
  const onTabKeyDown = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([id]) => id === tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = TABS[next]![0];
    setTab(id);
    document.getElementById(`tab-${id}`)?.focus();
  };

  // 分類や学年を変えたら、前の結果をすぐ消す（ハイライトを付け直す effect は描画の後に動くので、
  // そこで消すと、新しいチェックと前の結果（たとえば何も選んでいないときの「0 箇所」）が一瞬並んで表示される）
  const toggleClass = (id: HighlightClassId) => {
    if (!selected.includes(id)) highlightScrollTo.current = id;
    setHighlightResult(null);
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : HIGHLIGHT_CLASS_IDS.filter((x) => x === id || s.includes(x))));
  };
  const changeGrade = (id: GradedClassId, grade: number) => {
    highlightScrollTo.current = id;
    setHighlightResult(null);
    setGrades((g) => ({ ...g, [id]: grade }));
  };

  /**
   * 「再分析」ボタン: 分類のハイライト・学年・検索（検索語・オプション・一覧から選んだ字）と、
   * 表の行の開閉などの表示の状態を初めに戻してから分析し直す。表示中のタブと分析する範囲はそのまま
   */
  const reanalyze = () => {
    setSelected([]);
    setGrades({ edu: 0, nonEdu: 0 });
    highlightScrollTo.current = undefined;
    setExactSearch(false);
    setSearchQuery("");
    setSearchOptions(DEFAULT_SEARCH_OPTIONS);
    searchNow.current = true; // 前の検索のハイライトを、分析が終わったらすぐ消す
    setResetCount((n) => n + 1);
    void analyze();
  };

  /** 「範囲を表示」: 本文として数えた文字に色を付ける・消す */
  const toggleMainArea = () => {
    const next = !mainShown;
    setMainShown(next);
    connection.current?.send({ type: "showMainArea", show: next });
  };

  const changeScope = (next: AnalysisScope) => {
    scopeRef.current = next;
    setScope(next);
    void analyze();
  };

  const requestAllSites = async () => {
    if (await chrome.permissions.request(ALL_SITES)) void analyze();
  };

  const result = state.status === "ready" ? state.result : null;
  const glyphStyle = resolveGlyphStyle(settings?.glyphStyle ?? "auto", result?.page.bodyFontFamily ?? "");
  const grandTotal = result ? result.stats.total + (settings?.spaceInTotal ? result.stats.space : 0) : 0;

  if (showSettings && settings) {
    return (
      <main>
        <SettingsView settings={settings} onChange={changeSettings} onClose={() => setShowSettings(false)} />
      </main>
    );
  }

  return (
    <main>
      {/* 拡張機能の名前は Chrome のサイドパネルの見出しに出るので、パネルの中には書かない */}
      <header class="panel-header">
        <button onClick={reanalyze} disabled={state.status === "analyzing"} data-testid="analyze">
          {state.status === "ready" ? "再分析" : "このタブを分析"}
        </button>
        <div class="scope-switch" role="radiogroup" aria-label="分析する範囲">
          {SCOPES.map(([value, label]) => (
            <label key={value}>
              <input type="radio" name="scope" checked={scope === value} onChange={() => changeScope(value)} data-testid={`scope-${value}`} />
              <span data-label={label}>{label}</span>
            </label>
          ))}
        </div>
        <button class="open-settings" onClick={() => setShowSettings(true)} data-testid="open-settings">
          設定
        </button>
      </header>

      {state.status === "analyzing" && (
        <p class="status" role="status">
          分析中…
        </p>
      )}
      {state.status === "idle" && (
        <div class="idle" role="status" data-testid="idle">
          <p class="status">{state.message}</p>
          {state.noPermission && (
            <>
              <p class="note">
                アイコンをクリックしなくても、タブを切り替えたときに自動で分析させたい場合は、すべてのサイトへのアクセスを許可してください（任意）。
              </p>
              <button onClick={requestAllSites}>すべてのサイトで自動分析を許可</button>
            </>
          )}
          {state.noSelection && (
            <button onClick={() => changeScope("all")} data-testid="analyze-all">
              すべてを分析
            </button>
          )}
          {state.detail && (
            <details class="detail">
              <summary>詳細</summary>
              <pre>{state.detail}</pre>
            </details>
          )}
        </div>
      )}
      {state.status === "error" && (
        <div role="alert" data-testid="error">
          <p class="status error">{state.message}</p>
          {state.detail && (
            <details class="detail">
              <summary>詳細</summary>
              <pre>{state.detail}</pre>
            </details>
          )}
        </div>
      )}

      {result && settings && (
        <>
          <section class="page-info">
            {/* ページの説明だけを 1 行で出し、長いときは右端を「…」にする。説明の全体と URL はツールチップで見られる */}
            <p
              class="page-title"
              title={[result.page.title, displayUrl(result.page.url)].filter(Boolean).join("\n")}
              data-url={displayUrl(result.page.url)}
              data-testid="page-title"
            >
              {result.page.title || "(無題)"}
            </p>
            {/* テキストノードの数と処理時間はツールチップで見られる（性能の計測では data 属性を読む） */}
            <p
              class="summary page-summary"
              title={`テキストノード ${result.textNodes.toLocaleString("ja-JP")}・${result.elapsedMs.toLocaleString("ja-JP")} ms`}
              data-testid="timing"
              data-text-nodes={result.textNodes}
              data-elapsed-ms={result.elapsedMs}
            >
              <span>
                総文字数{result.scope === "selection" && <span data-testid="scope-label">（選択部分）</span>}
                {result.scope === "main" && <span data-testid="main-label">（本文）</span>}{" "}
                <strong data-testid="total">{grandTotal.toLocaleString("ja-JP")}</strong>
              </span>
              {/* 「範囲を表示」（spec 3.5）。本文を数えたことは総文字数の「（本文）」で示し、説明はツールチップに出す */}
              {result.scope === "main" && (
                <button
                  class="show-main"
                  aria-pressed={mainShown}
                  onClick={toggleMainArea}
                  title="ページの本文と判断した部分だけを数えています。押すと、その部分に色を付けます"
                  data-testid="show-main"
                >
                  範囲を表示
                </button>
              )}
            </p>
            {result.scope === "selection" && (
              <p class="note" data-testid="selection-note">
                ページの選択を解除すると、ハイライトが見やすくなります（分析した範囲はそのままです）。
              </p>
            )}
            {result.mainNotFound && (
              <p class="note" data-testid="main-not-found">
                本文らしい文章が見つからなかったため、ページ全体を数えました。
              </p>
            )}
            {state.status === "ready" && state.changed && (
              <p class="changed" role="status" data-testid="changed">
                {state.changed === "url"
                  ? "このタブの中で別の画面に移りました（URL が変わりました）。新しい画面を分析するには「再分析」を押してください。"
                  : state.changed === "selection"
                    ? "選択範囲が変わりました。新しい選択部分を数えるには「再分析」を押してください。"
                    : "ページが変更されました。最新の内容を数えるには「再分析」を押してください。"}
              </p>
            )}
          </section>

          <div class="tabs" role="tablist" aria-label="分析の種類" onKeyDown={onTabKeyDown}>
            {TABS.map(([id, label]) => (
              <button
                key={id}
                id={`tab-${id}`}
                role="tab"
                aria-selected={tab === id}
                aria-controls="tabpanel"
                tabIndex={tab === id ? 0 : -1}
                class={tab === id ? "active" : ""}
                onClick={() => setTab(id)}
                data-testid={`tab-${id}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`} key={resetCount}>
            <CharPickContext.Provider value={charPick}>
            {tab === "charTypes" && <CharTypeView stats={result.stats} spaceInTotal={settings.spaceInTotal} />}
            {tab === "kanji" && (
              <KanjiView
                stats={result.stats}
                grandTotal={grandTotal}
                highlight={{ selected, grades, colors: settings.colors, result: highlightResult }}
                onToggleClass={toggleClass}
                onGrade={changeGrade}
                onClearHighlight={() => {
                  setHighlightResult(null);
                  setSelected([]);
                }}
              />
            )}
            </CharPickContext.Provider>
            {tab === "search" && (
              <SearchView
                query={searchQuery}
                options={searchOptions}
                result={searchResult}
                current={currentHit}
                exact={exactSearch}
                onQuery={(q) => {
                  setExactSearch(false);
                  setSearchQuery(q);
                }}
                onOptions={(o) => {
                  setExactSearch(false);
                  setSearchOptions(o);
                }}
                onFocus={focusHit}
                frequency={result.stats.frequency.kanji}
                glyphStyle={glyphStyle}
                jpVariants={jpVariants}
              />
            )}
          </div>

          <p class="note">
            字形表示の書体: {GLYPH_FONT_FAMILY[glyphStyle]}
            {settings.glyphStyle === "auto" ? `（自動。body の font-family: ${result.page.bodyFontFamily || "なし"}）` : "（設定で指定）"}
          </p>
        </>
      )}
    </main>
  );
}
