// サイドパネルの UI。タブは「文字種｜漢字分類｜単語｜フレーズ｜検索」（spec 18.2）。
//
// 流れ: Content Script がテキストを抽出して文字を数え、結果と抽出したテキストを送る（analysis）→ 文字のタブに表示する。
// 解析 Worker を起動した後は（単語かフレーズのタブを初めて開いたとき。spec 9.8）、そのテキストを Worker で単語に分け、
// 単語・フレーズのタブに集計して表示する（wordlytics の entrypoints/sidepanel/App.tsx から流用）。
//
// ページのハイライトは 2 系統（spec 11.3）: 漢字分類（highlight）と出現（検索の search・単語の highlightWord）。
// 出現は 1 つだけで、検索と単語の行のどちらかを付けると、もう一方を消す。出現の要求には 1 つの続き番号を付ける（spec 19.1）。

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { MAX_PDF_BYTES } from "@/src/shared/messages";
import type { AnalysisResult, AnalysisScope, BackgroundToPanel, ContentToPanel, PageChangeReason, PanelToContent, WorkerToPanel } from "@/src/shared/messages";
import { analyzeText } from "@/src/core/stats";
import { buildPdfText, fileNameOf, type PdfPageText } from "@/src/core/pdf-text";
import { GLYPH_FONT_FAMILY } from "@/src/core/font-style";
import { HIGHLIGHT_CLASS_IDS, type GradedClassId, type HighlightClassId } from "@/src/core/highlight-classes";
import { DEFAULT_SEARCH_OPTIONS, EXACT_SEARCH_OPTIONS, type SearchOptions } from "@/src/core/search";
import type { CountOptions, LangFilter, ListMode } from "@/src/core/word/aggregate";
import { cooccurOccurrences, cooccurrences, sentenceIds, unitItems, type CooccurOrder } from "@/src/core/word/cooccur";
import { buildPhrases, DEFAULT_PHRASE_SIZE, ELEMENT_COUNT_OPTIONS, type PhraseSize } from "@/src/core/word/phrases";
import { appendTerm, buildTerms, hasForm, matchTerms, parseDictionary } from "@/src/core/word/terms";
import { aggregateUnits, unitOccurrences, type UnitList } from "@/src/core/word/units";
import { spellingMerge } from "@/src/core/word/spelling";
import { DEFAULT_CLOUD_PALETTE } from "@/src/core/word/cloud-style";
import type { TokenTable } from "@/src/core/word/token-table";
import { DEFAULT_TAB, loadLastTab, saveLastTab, type PanelTab } from "@/src/shared/last-tab";
import { DEFAULT_SETTINGS, loadSettings, panelZoom, resolveGlyphStyle, saveSettings, type Settings } from "@/src/shared/settings";
import { loadTermText, saveTermText, watchTermText } from "@/src/shared/term-store";
import { FIXED_TAB_ID, InjectError, injectAndConnect, resolveTargetTab, retargetFixedTab } from "./connection";
import { FILE_ACCESS_HINT, INJECT_FAILURE_MESSAGES, refineForFileAccess } from "@/src/shared/inject-error";
import { AnalyzerClient, type AnalyzerStatus } from "./analyzer-client";
import { CharPickContext, type CharPick } from "./CharList";
import { CharTypeView } from "./CharTypeView";
import { KanjiView, type HighlightState } from "./KanjiView";
import { SettingsView } from "./SettingsView";
import { SearchView, type SearchResult } from "./SearchView";
import { WordList, type PickState, type PickTarget } from "./WordList";
import { CooccurList } from "./CooccurList";
import { TermEditor } from "./TermEditor";
import { PDF_MESSAGES, PdfReadError, readPdfText } from "./pdf-reader";
import { decodeBase64, encodeBase64 } from "@/src/shared/base64";
import { handoffFileName, handoffUrl } from "@/src/bridge/handoff";
import { isLocalMarkdownUrl } from "@/src/bridge/markdown-images";
import { viewerPermission, type ViewerFormat, type ViewerInfo } from "@/src/bridge/viewers";
import {
  HANDOFF_MESSAGES,
  isHandoffTab,
  permissionMessage,
  readLocalMarkdown,
  reanalyzeOnUpdate,
  resolveViewer,
  waitForTabComplete,
  type PendingHandoff,
} from "./viewer-handoff";
import { fetchPdf, type PdfFetchError } from "@/src/shared/pdf-fetch";
import { PdfSearch } from "./pdf-search";

/** 取り出した PDF の断片（spec 3.6）。同じ URL の PDF を自動で分析し直すとき・設定を変えたときに、読み直さずに組み立て直す */
interface PdfDocument {
  url: string;
  title: string;
  pages: PdfPageText[];
  bytes: number;
  fetchMs: number;
  transferMs: number;
  extractMs: number;
  /** PDF の中身（base64）。「ビューアーで開く」で渡す（spec 3.7。2.2.0 から） */
  data: string;
}

/** PDF を読めなかったときの表示（spec 3.6） */
function pdfErrorMessage(e: PdfFetchError): string {
  if (e.reason === "tooLarge") return `PDF が大きすぎるため分析できません（${mb(e.bytes ?? 0)} MB。上限は ${mb(MAX_PDF_BYTES)} MB）。`;
  if (e.reason === "http") return `PDF を読み込めませんでした（HTTP ${e.status}）。`;
  return "PDF を読み込めませんでした。";
}

const mb = (bytes: number) => (Math.round((bytes / 1024 / 1024) * 10) / 10).toLocaleString("ja-JP");

/** PDF では使えない範囲（本文・選択部分）の切り替えのツールチップ（spec 3.6） */
const PDF_SCOPE_TITLE = "PDF には本文を見分ける手がかりがなく、PDF の表示の中で選んだ範囲も読めないため、PDF ではすべての文字を数えます";

/** ヘッダーのボタンのアイコン（16 × 16 の線。一覧の「クラウド｜一覧」のアイコンと同じ描き方）。「分析」は実行（右向きの三角）、「設定」は歯車 */
const ANALYZE_ICON = <path d="M4.5 2.75v10.5l8.5-5.25z" />;
const SETTINGS_ICON = (
  <>
    <path d="M12.71 6.65L14.48 6.74L14.48 9.26L12.71 9.35L12.29 10.38L13.47 11.69L11.69 13.47L10.38 12.29L9.35 12.71L9.26 14.48L6.74 14.48L6.65 12.71L5.62 12.29L4.31 13.47L2.53 11.69L3.71 10.38L3.29 9.35L1.52 9.26L1.52 6.74L3.29 6.65L3.71 5.62L2.53 4.31L4.31 2.53L5.62 3.71L6.65 3.29L6.74 1.52L9.26 1.52L9.35 3.29L10.38 3.71L11.69 2.53L13.47 4.31L12.29 5.62z" />
    <circle cx="8" cy="8" r="2" />
  </>
);

type State =
  /**
   * pdf は PDF からテキストを取り出している進み具合（取り出し終えたページの数。spec 3.6）。
   * handoff はビューアーのタブに PDF を渡している（spec 3.7）
   */
  | { status: "analyzing"; pdf?: { done: number; total: number }; handoff?: boolean }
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
  | {
      status: "idle";
      message: string;
      noPermission?: boolean;
      /** すべてのサイトへのアクセスを許可済み（noPermission のとき、許可のボタンを出さない） */
      allSites?: boolean;
      /** 「ファイルの URL へのアクセスを許可する」がオフ。file:// の説明と、拡張機能の詳細ページを開くボタンを出す */
      fileSetting?: boolean;
      noSelection?: boolean;
      fileAccess?: boolean;
      detail?: string;
    }
  | { status: "error"; message: string; detail?: string };

/** 単語の解析（解析 Worker）の状態。off は Worker をまだ起動していない */
type WordState =
  | { status: "off" }
  /** 単語に分けている。progress は進捗（0〜1）。辞書の読み込みを待っているときは null */
  | { status: "tokenizing"; progress: number | null }
  | { status: "ready"; table: TokenTable; tokenizeMs: number }
  | { status: "error"; message: string };

type Tab = PanelTab;

/** タブの名前と、ホバーで出す説明（単語・フレーズは spec 10.1） */
const TABS: [Tab, string, string?][] = [
  ["charTypes", "文字種"],
  ["kanji", "漢字分類"],
  [
    "words",
    "単語",
    "ページに出てくる単語を、辞書の見出しの形（進めた → 進める、dogs → dog）にまとめて数えます。続けて出る名詞の並び（地球温暖化、climate change）と用語辞書の用語は、1 語として数えます",
  ],
  ["phrases", "フレーズ", "続けて出る 2〜3 語の言い回し（気温の上昇、影響を受ける、effects of climate）を数えます。複合語（地球温暖化）は 1 語として扱います"],
  ["search", "検索"],
];

const isListTab = (tab: Tab): tab is ListMode => tab === "words" || tab === "phrases";

/** 任意の権限（spec 2.1）。許可すると、アイコンをクリックしなくてもタブの切り替え時に分析できる */
const ALL_SITES = { origins: ["<all_urls>"] };
/**
 * パソコンの中のファイル（file://）を読む任意の権限（manifest の optional_host_permissions の <all_urls> に含まれる）。
 * file:// の PDF はパネルが読む（spec 3.6）が、アイコンのクリックの activeTab で読めないときに頼む
 */
const FILE_ACCESS = { origins: ["file:///*"] };

/** 分析する範囲の切り替え（spec 3.4・3.5、18 章） */
const SCOPES: [AnalysisScope, string][] = [
  ["all", "すべて"],
  ["main", "本文"],
  ["selection", "選択部分"],
];

/** 分析する範囲の既定（spec 3.5） */
const DEFAULT_SCOPE: AnalysisScope = "main";

const NO_SELECTION_MESSAGES = {
  none: "ページで分析したい部分を選択してから「分析」を押してください。",
  empty: "選択した部分に数えられる文字がありません（入力欄の中の文字や、非表示の文字は数えません）。",
};

/** 変化の知らせが重なったときに、どれを表示するか。URL の変化 > 選択の変化 > 内容の変化 */
const CHANGE_PRIORITY: Record<PageChangeReason, number> = { content: 0, selection: 1, url: 2 };

/** 検索語の入力が止まってから検索するまでの時間（ms） */
const SEARCH_DEBOUNCE_MS = 300;

/** 同じ文書の URL か（# 以降を除いて比べる。Content Script の判定と同じ） */
const sameDocument = (a: string, b: string) => a.replace(/#.*$/, "") === b.replace(/#.*$/, "");

/** %E3%83… のようにエンコードされた URL を読める形にする */
function displayUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

const fmt = (n: number) => n.toLocaleString("ja-JP");

/** 解析 Worker。単語かフレーズのタブを初めて開いたときに起動し、パネルを閉じるまで止めない（spec 9.8） */
const analyzer = new AnalyzerClient();

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [state, setState] = useState<State>({ status: "analyzing" });
  /** 表示中のタブ。最後に表示していたタブを保存し、パネルを開いたときにそのタブから始める（spec 18.2） */
  const [tab, setTab] = useState<Tab>(DEFAULT_TAB);
  const tabRestored = useRef(false);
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
  /** 「分析」ボタンで増やす。タブの中身を作り直し、行の開閉などの表示の状態も初めに戻す */
  const [resetCount, setResetCount] = useState(0);

  // --- 単語・フレーズ（wordlytics から） ---
  const [wordState, setWordState] = useState<WordState>({ status: "off" });
  const [analyzerStatus, setAnalyzerStatus] = useState<AnalyzerStatus>(analyzer.status);
  /** 最後に開いた単語かフレーズのタブ。文字のタブに移っても、一覧・共起語・ハイライトはこのタブのものを保つ */
  const [listMode, setListMode] = useState<ListMode>("words");
  /** 言語の絞り込み。保存しない */
  const [lang, setLang] = useState<LangFilter>("all");
  const countOptions = useMemo<CountOptions>(
    () => ({ includeFunction: settings?.includeFunction ?? false, includeNumbers: settings?.includeNumbers ?? false, lang }),
    [settings?.includeFunction, settings?.includeNumbers, lang],
  );
  /** 一覧の文字列の絞り込み */
  const [wordQuery, setWordQuery] = useState("");
  /** 「ゆれのある行だけ」。保存しない */
  const [mergedOnly, setMergedOnly] = useState(false);
  /** フレーズの語数。保存しない */
  const [phraseSize, setPhraseSize] = useState<PhraseSize>(DEFAULT_PHRASE_SIZE);
  /** 単語のタブの「複合語・用語だけ」。保存しない */
  const [termsOnly, setTermsOnly] = useState(false);
  /** 用語辞書のテキストと、編集画面を開いているか */
  const [termText, setTermText] = useState("");
  const [showTermEditor, setShowTermEditor] = useState(false);
  /** 共起語の一覧を出している対象の語（行を見分ける文字列と、行の見出し）と並び順。保存しない */
  const [cooccur, setCooccur] = useState<{ mode: "words"; key: string; label?: string } | null>(null);
  const [cooccurOrder, setCooccurOrder] = useState<CooccurOrder>("count");
  /** 「一覧に戻る」の後に、対象の語の行に移る */
  const focusPickedRow = useRef(false);
  /** 設定・用語辞書の画面を開閉した後に、キーボードの位置を移す要素（CSS セレクター） */
  const focusAfterSwitch = useRef<string | null>(null);
  /** ハイライトしている単語・フレーズの行 */
  const [pick, setPick] = useState<PickState | null>(null);
  const pickRef = useRef<PickState | null>(null);
  pickRef.current = pick;
  /** 単語の出現を付けた要求の番号（前後への移動の要求に付ける） */
  const pickSeq = useRef(-1);

  const connection = useRef<{ send: (msg: PanelToContent) => void; close: () => void } | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const targetTabId = useRef<number | null>(null);
  /** 分析の要求番号。タブを素早く切り替えたとき、古い要求の結果を捨てる */
  const generation = useRef(0);
  /** 漢字分類のハイライトの要求番号。前の要求への応答が後から届いても表示しない */
  const highlightSeq = useRef(0);
  /** 次のハイライトで、最初の文字へスクロールする分類（チェックを入れた分類・学年を変えた教育漢字） */
  const highlightScrollTo = useRef<HighlightClassId | undefined>(undefined);
  /**
   * 出現（検索・単語の出現）の要求番号（spec 19.1）。前の要求への応答が後から届いても表示しない。
   * 出現を消す（clearOccurrences）ときも進める
   */
  const occurrenceSeq = useRef(0);
  /** いまページに付けている出現。search: 検索 / word: 単語・フレーズの行 */
  const occurrenceOwner = useRef<"search" | "word" | null>(null);
  /** 次の検索を待たずにすぐ送る（文字のボックスをクリックしたとき） */
  const searchNow = useRef(false);
  /** 受け取った分析結果の数。Content Script が読み込み直後に自動で数え直したときも増える */
  const analysisCount = useRef(0);
  /** 単語の解析の要求番号。最新の要求への結果だけを表示する */
  const analyzeSeq = useRef(0);
  /** 最後に受け取った分析の結果（Worker を起動したとき・辞書を読み込み直したときに解析する） */
  const lastResult = useRef<AnalysisResult | null>(null);
  /** パネルが分析を頼んだ時刻（performance.now()）と、頼んでから結果が届くまでの時間（ms。性能の計測用。自動で数え直した結果では null） */
  const requestedAt = useRef<number | null>(null);
  const roundtripMs = useRef<number | null>(null);
  /** 最後に取り出した PDF（spec 3.6）。タブを切り替えても持っておき、同じ URL の PDF に戻ったときに読み直さない */
  const pdfDoc = useRef<PdfDocument | null>(null);
  /** 表示している結果が PDF のときの検索（ページにハイライトできないので、パネルで検索する） */
  const pdfSearch = useRef<PdfSearch | null>(null);
  /** 表示している結果が PDF か。ページへのハイライト・移動の要求を送らない */
  const pdfMode = useRef(false);
  /** PDF・パソコンの中の Markdown を渡すビューアー（spec 3.7）。ボタンを押した処理の中で権限を求めるので、先に決めておく */
  const [pdfViewer, setPdfViewer] = useState<ViewerInfo | null>(null);
  const [markdownViewer, setMarkdownViewer] = useState<ViewerInfo | null>(null);
  /** 渡そうとしている PDF。開いたビューアーのタブを分析するときに、先に渡す */
  const pendingHandoff = useRef<PendingHandoff | null>(null);
  /** PDF を渡して、ビューアーの返事を待っているタブ（その間は、読み込みの完了で分析し直さない。reanalyzeOnUpdate） */
  const handoffTabId = useRef<number | null>(null);
  /** 「ビューアーで開く」を押してから、新しいタブを開くまで（ボタンを押せなくする） */
  const [openingViewer, setOpeningViewer] = useState(false);
  /** 「ビューアーで開く」で、タブを開けなかった理由（権限が許可されなかったなど） */
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);

  /** 抽出したテキストを解析 Worker に渡す */
  const tokenize = useCallback((res: AnalysisResult) => {
    setWordState({ status: "tokenizing", progress: null });
    analyzer.send({ type: "analyze", seq: ++analyzeSeq.current, extractionId: res.extractionId, text: res.text });
  }, []);

  useEffect(
    () =>
      analyzer.subscribe((msg: WorkerToPanel) => {
        setAnalyzerStatus(analyzer.status);
        if (!("seq" in msg) || msg.seq !== analyzeSeq.current) return;
        if (msg.type === "progress")
          setWordState((s) => (s.status === "tokenizing" ? { ...s, progress: msg.total > 0 ? msg.done / msg.total : null } : s));
        else if (msg.type === "result") setWordState((s) => (s.status === "tokenizing" ? { status: "ready", table: msg.table, tokenizeMs: msg.elapsedMs } : s));
        else if (msg.type === "error") setWordState({ status: "error", message: msg.message });
      }),
    [],
  );

  /**
   * 取り出した PDF の断片からテキストを組み立てて数え、結果を表示する（spec 3.6）。
   * PDF を読んだとき・同じ PDF を読み直さずに分析し直すとき・ヘッダーとフッターの設定を変えたときに呼ぶ
   */
  const showPdf = useCallback(
    (gen: number) => {
      const doc = pdfDoc.current;
      const current = settingsRef.current;
      if (!doc || !current || gen !== generation.current) return;
      const t0 = performance.now();
      const built = buildPdfText(doc.pages, { includeHeaderFooter: current.pdfHeaderFooter });
      // 行とページの間の改行は、Web ページのブロックの境界と同じく文字として数えない（spec 3.3・3.6）
      const counted = built.text.replaceAll("\n", "");
      if (!/\S/.test(counted)) {
        pdfMode.current = false;
        pdfSearch.current = null;
        setState({ status: "idle", message: PDF_MESSAGES.noText });
        return;
      }
      const result: AnalysisResult = {
        extractionId: 0,
        page: { url: doc.url, title: doc.title || fileNameOf(doc.url), bodyFontFamily: "" },
        scope: "all",
        mainNotFound: false,
        stats: analyzeText(counted),
        text: built.text,
        textNodes: 0,
        elapsedMs: Math.round(performance.now() - t0),
        pdf: {
          pages: doc.pages.length,
          bytes: doc.bytes,
          headerFooterLines: built.headerFooterLines,
          headerFooterIncluded: current.pdfHeaderFooter,
          fetchMs: doc.fetchMs,
          transferMs: doc.transferMs,
          extractMs: doc.extractMs,
        },
      };
      pdfMode.current = true;
      pdfSearch.current = new PdfSearch(built.text);
      setMainShown(false);
      setState({ status: "ready", result, changed: false, version: ++analysisCount.current });
      lastResult.current = result;
      if (analyzer.started) tokenize(result);
    },
    [tokenize],
  );

  /**
   * PDF を pdf.js で読み、テキストの断片を取り出してから表示する（spec 3.6）。data は、Content Script から届いた base64 か、
   * パネルが読んだ file:// の PDF の中身
   */
  const loadPdf = useCallback(
    async (gen: number, msg: { url: string; bytes: number; fetchMs: number; data: string | ArrayBuffer }, transferMs: number) => {
      const update = (s: State) => {
        if (gen === generation.current) setState(s);
      };
      update({ status: "analyzing", pdf: { done: 0, total: 0 } });
      const t0 = performance.now();
      try {
        // 「ビューアーで開く」のために base64 で持っておく。pdf.js に渡した ArrayBuffer は Worker に移って空になるので、その前に変換する
        const data = typeof msg.data === "string" ? msg.data : await encodeBase64(msg.data);
        const text = await readPdfText(
          typeof msg.data === "string" ? await decodeBase64(msg.data) : msg.data,
          (done, total) => update({ status: "analyzing", pdf: { done, total } }),
          () => gen !== generation.current,
        );
        if (!text || gen !== generation.current) return;
        const { url, bytes, fetchMs } = msg;
        pdfDoc.current = { url, title: text.title, pages: text.pages, bytes, fetchMs, transferMs, extractMs: Math.round(performance.now() - t0), data };
        showPdf(gen);
      } catch (e) {
        if (gen !== generation.current) return;
        pdfMode.current = false;
        const detail = e instanceof Error ? e.message : String(e);
        if (e instanceof PdfReadError) update({ status: "idle", message: PDF_MESSAGES[e.kind], detail });
        else update({ status: "error", message: "PDF からテキストを取り出せませんでした。", detail });
      }
    },
    [showPdf],
  );

  /**
   * 開いているタブを分析する。reread が偽のとき、タブが前回と同じ URL の PDF なら、読み直さずに持っている断片から数える
   * （タブの切り替え・読み込み完了・設定の変更などの自動の再分析。spec 3.6・Q53）。「分析」ボタンは読み直す
   */
  const analyze = useCallback(async (reread = false) => {
    const current = settingsRef.current;
    if (!current) return;
    const gen = ++generation.current;
    const update = (s: State | ((prev: State) => State)) => {
      if (gen === generation.current) setState(s);
    };
    pdfMode.current = false;
    pdfSearch.current = null;
    handoffTabId.current = null; // 前の分析の受け渡しはやめる
    connection.current?.close(); // Content Script はハイライトを消す
    connection.current = null;
    setState({ status: "analyzing" });
    setHandoffNotice(null);
    setHighlightResult(null);
    setSearchResult(null);
    setCurrentHit(-1);
    // パネルから分析し直したら、単語・フレーズのハイライトと共起語の一覧を解除する（spec 11.3）。検索は分析の後に検索し直す
    ++occurrenceSeq.current;
    occurrenceOwner.current = null;
    setPick(null);
    setCooccur(null);
    ++analyzeSeq.current; // 解析中の結果を捨てる
    lastResult.current = null;
    setWordState(analyzer.started ? { status: "tokenizing", progress: null } : { status: "off" });
    const target = await resolveTargetTab();
    if (target?.id === undefined) {
      update({ status: "error", message: "対象のタブが見つかりません" });
      return;
    }
    targetTabId.current = target.id;
    // 「ビューアーで開く」で開いたタブ（spec 3.7）: 読み込みが終わるのを待ち、分析の前に PDF を渡す。
    // 返事が届くまでは、そのタブの読み込みの完了で分析し直さない（reanalyzeOnUpdate）
    const handoff = pendingHandoff.current && isHandoffTab(target, pendingHandoff.current) ? pendingHandoff.current : null;
    handoffTabId.current = handoff ? target.id : null;
    if (handoff) {
      update({ status: "analyzing", handoff: true });
      if (target.status !== "complete" && !(await waitForTabComplete(target.id))) {
        if (gen === generation.current && pendingHandoff.current === handoff) pendingHandoff.current = null;
        if (gen === generation.current) handoffTabId.current = null;
        update({ status: "error", message: HANDOFF_MESSAGES.timeout });
        return;
      }
      if (gen !== generation.current) return;
    }
    try {
      const conn = await injectAndConnect(
        target.id,
        target.url ?? target.pendingUrl,
        (msg: ContentToPanel) => {
          if (gen !== generation.current) return;
          if (msg.type === "analysis") {
            roundtripMs.current = requestedAt.current === null ? null : Math.round(performance.now() - requestedAt.current);
            requestedAt.current = null;
            setMainShown(false); // Content Script は抽出し直すと色を消す
            setState({ status: "ready", result: msg, changed: false, version: ++analysisCount.current });
            lastResult.current = msg;
            if (analyzer.started) tokenize(msg);
          } else if (msg.type === "pageChanged")
            setState((s) =>
              s.status === "ready" && (!s.changed || CHANGE_PRIORITY[msg.reason] > CHANGE_PRIORITY[s.changed]) ? { ...s, changed: msg.reason } : s,
            );
          else if (msg.type === "noSelection") {
            ++analyzeSeq.current;
            setState({ status: "idle", message: NO_SELECTION_MESSAGES[msg.reason], noSelection: true });
          } else if (msg.type === "pdf") {
            const total = requestedAt.current === null ? 0 : performance.now() - requestedAt.current;
            roundtripMs.current = requestedAt.current === null ? null : Math.round(total);
            requestedAt.current = null;
            void loadPdf(gen, msg, Math.max(0, Math.round(total - msg.fetchMs)));
          } else if (msg.type === "pdfLocal") {
            // パソコンの中の PDF は Content Script から読めないので、パネルが読む（src/shared/pdf-fetch.ts）
            roundtripMs.current = null;
            requestedAt.current = null;
            setState({ status: "analyzing", pdf: { done: 0, total: 0 } });
            void fetchPdf(msg.url).then((fetched) => {
              if (gen !== generation.current) return;
              if ("buffer" in fetched) void loadPdf(gen, { url: msg.url, bytes: fetched.buffer.byteLength, fetchMs: fetched.fetchMs, data: fetched.buffer }, 0);
              else
                void chrome.permissions.contains(FILE_ACCESS).then((granted) => {
                  if (gen !== generation.current) return;
                  // 読み取りの権限がなくて読めなかったときは、許可のボタンを出す
                  if (!granted && fetched.reason === "network")
                    setState({ status: "idle", message: "パソコンの中の PDF を読むには、ファイルの読み取りの許可が必要です。", fileAccess: true, detail: fetched.message });
                  else setState({ status: "error", message: pdfErrorMessage(fetched), detail: fetched.message });
                });
            });
          } else if (msg.type === "pdfCached") {
            // Content Script は同じ URL だと判断した。パネルが持っていなければ（届く前に別の PDF を読んだなど）読み直す
            if (pdfDoc.current && sameDocument(pdfDoc.current.url, msg.url)) showPdf(gen);
            else connection.current?.send({ type: "analyze", options: { includeRuby: current.includeRuby, includeHidden: current.includeHidden }, scope: "all" });
          } else if (msg.type === "handoffResult") {
            if (!handoff || msg.token !== handoff.token) return;
            if (pendingHandoff.current === handoff) pendingHandoff.current = null;
            handoffTabId.current = null;
            if (msg.result !== "shown") {
              setState({ status: "error", message: HANDOFF_MESSAGES[msg.result], ...(msg.message ? { detail: msg.message } : {}) });
              return;
            }
            // ビューアーが表示し終えたので、そのタブを分析する
            requestedAt.current = performance.now();
            connection.current?.send({
              type: "analyze",
              options: { includeRuby: current.includeRuby, includeHidden: current.includeHidden },
              scope: scopeRef.current,
            });
          } else if (msg.type === "pdfError") {
            setState({ status: "error", message: pdfErrorMessage(msg), detail: msg.message });
          } else if (msg.type === "highlighted") {
            if (msg.seq === highlightSeq.current) setHighlightResult({ ranges: msg.ranges, truncated: msg.truncated, elapsedMs: msg.elapsedMs });
          } else if (msg.type === "searchResult") {
            if (msg.seq !== occurrenceSeq.current) return; // 後から別の出現を要求した後に届いた、前の検索の結果
            setSearchResult(msg);
            setCurrentHit(msg.total > 0 ? 0 : -1);
          } else if (msg.type === "wordHighlighted") {
            if (msg.seq === occurrenceSeq.current) setPick((p) => (p ? { ...p, truncated: msg.truncated } : p));
          } else if (msg.type === "error") setState({ status: "error", message: msg.message });
        },
        () => update({ status: "idle", message: "ページが移動または再読み込みされました。" }),
      );
      if (gen !== generation.current) {
        conn.close();
        return;
      }
      connection.current = conn;
      if (handoff) {
        conn.send({
          type: "handoff",
          token: handoff.token,
          name: handoff.name,
          mimeType: handoff.mimeType,
          data: handoff.data,
          ...(handoff.images && { images: handoff.images }),
        });
        return;
      }
      requestedAt.current = performance.now();
      conn.send({
        type: "analyze",
        options: { includeRuby: current.includeRuby, includeHidden: current.includeHidden },
        scope: scopeRef.current,
        ...(!reread && pdfDoc.current ? { pdfCachedUrl: pdfDoc.current.url } : {}),
      });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      // ストアから入れた拡張機能は「ファイルの URL へのアクセスを許可する」が既定でオフで、file:// のタブも noPermission になる（refineForFileAccess）
      const [fileSchemeAllowed, allSites] = await Promise.all([
        chrome.extension.isAllowedFileSchemeAccess(),
        chrome.permissions.contains(ALL_SITES),
      ]);
      const { kind, fileHint } = refineForFileAccess(e instanceof InjectError ? e.kind : "unknown", fileSchemeAllowed, allSites);
      if (kind === "noPermission")
        update({ status: "idle", message: INJECT_FAILURE_MESSAGES.noPermission, noPermission: true, allSites, fileSetting: fileHint, detail });
      else if (kind === "file") update({ status: "idle", message: INJECT_FAILURE_MESSAGES.file, fileSetting: true, detail });
      else update({ status: "error", message: INJECT_FAILURE_MESSAGES[kind], detail });
    }
  }, [tokenize, loadPdf, showPdf]);

  // 設定と最後に表示していたタブを読み込んでから最初の分析をする。単語かフレーズのタブから始めるときは、
  // 分析の前に解析 Worker を起動しておく（分析の結果が届いたら、そのまま単語に分ける）
  useEffect(() => {
    Promise.all([loadSettings(), loadLastTab()]).then(([s, lastTab]) => {
      settingsRef.current = s;
      setSettings(s);
      if (!tabRestored.current) {
        tabRestored.current = true;
        setTab(lastTab);
        if (isListTab(lastTab)) {
          setListMode(lastTab);
          startAnalyzer();
        }
      }
      void analyze();
    });
  }, [analyze]);

  // PDF・Markdown を渡すビューアーを決めておく（spec 3.7）
  useEffect(() => {
    void resolveViewer("pdf").then(setPdfViewer);
    void resolveViewer("markdown").then(setMarkdownViewer);
  }, []);

  // 用語辞書を読み込み、変わったら（編集画面・「用語に登録」・別のサイドパネルでの保存）数え直す
  useEffect(() => {
    void loadTermText().then(setTermText);
    return watchTermText(setTermText);
  }, []);
  const termDict = useMemo(() => parseDictionary(termText), [termText]);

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
      if (reanalyzeOnUpdate(tabId, info.status, targetTabId.current, handoffTabId.current)) void analyze();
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
    if (version === null || !settings || !connection.current || pdfMode.current) return; // PDF はページにハイライトできない（spec 3.6）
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
      // PDF はパネルで検索し、件数と前後の文脈だけを出す（spec 3.6）。ページにハイライトしないので、単語の行の印は消さない
      const local = pdfSearch.current;
      if (local) {
        const result = local.run(searchQuery, exactSearch ? EXACT_SEARCH_OPTIONS : { ...searchOptions, jpVariants }, ++occurrenceSeq.current);
        setSearchResult(result.query ? result : null);
        setCurrentHit(result.total > 0 ? 0 : -1);
        return;
      }
      // 検索語が空でも、検索の出現を消すために送る。単語の出現を付けているときは送らない（単語の出現が消えるため）
      if (!searchQuery && occurrenceOwner.current !== "search") return;
      const options = exactSearch ? EXACT_SEARCH_OPTIONS : { ...searchOptions, jpVariants };
      occurrenceOwner.current = searchQuery ? "search" : null;
      // 検索で出現を付けたら、単語・フレーズの行の印と出現の行を消す（spec 11.3。ページの出現は Content Script が置き換える）
      if (searchQuery) setPick(null);
      connection.current?.send({ type: "search", query: searchQuery, options, seq: ++occurrenceSeq.current });
    }, delay);
    return () => clearTimeout(timer);
  }, [version, searchQuery, searchOptions, jpVariants, exactSearch]);

  /** 表示しているヒット一覧の index 番目へ移る。番号は、その一覧を返した検索の番号（Content Script が別の出現を付けていれば無視される） */
  const focusHit = (index: number) => {
    if (!searchResult) return;
    setCurrentHit(index);
    if (!pdfMode.current) connection.current?.send({ type: "focusOccurrence", index, seq: searchResult.seq });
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

  // 一覧から検索しているときは ← → で前後の出現へ移り、Esc で解除する（出現の行を出す文字種・漢字分類のタブだけ。spec 11.3）。
  // 入力欄・タブ・ヒット一覧では、それぞれのキー操作を優先する
  const charPickRef = useRef(charPick);
  charPickRef.current = charPick;
  const charPickKeys = exactSearch && (tab === "charTypes" || tab === "kanji");
  useEffect(() => {
    if (!charPickKeys) return;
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
  }, [charPickKeys]);

  const changeSettings = (next: Settings) => {
    const prev = settingsRef.current;
    settingsRef.current = next;
    setSettings(next);
    void saveSettings(next);
    // 分析の対象（ルビ・非表示）を変えたら読み取り直す。数える単語（機能語・数字）は集計だけやり直す
    if (prev && (prev.includeRuby !== next.includeRuby || prev.includeHidden !== next.includeHidden)) void analyze();
    // PDF のヘッダー・フッターの設定は、表示中の PDF を読み直さずに組み立て直す（spec 3.6）
    else if (prev && prev.pdfHeaderFooter !== next.pdfHeaderFooter && pdfMode.current) showPdf(generation.current);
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
   * 「分析」ボタン（spec 18.4）: 分類のハイライト・学年・検索（検索語・オプション・一覧から選んだ字）と、
   * 表や一覧の行の開閉などの表示の状態を初めに戻してから分析し直す（単語のハイライトと共起語の一覧は analyze で解除する）。
   * 表示中のタブ・分析する範囲・単語の一覧の絞り込みはそのまま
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
    void analyze(true); // PDF も読み直す（spec 3.6・Q53）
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

  /** 拡張機能の詳細ページ（「ファイルの URL へのアクセスを許可する」がある）を開く */
  const openExtensionDetails = () => void chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });

  const requestFileAccess = async () => {
    if (await chrome.permissions.request(FILE_ACCESS)) void analyze(true);
  };

  /**
   * 「ビューアーで開く」（spec 3.7）: ビューアーの出どころの権限を求め、元のタブの右隣にビューアーを開く。
   * 開いたタブに移ると、パネルはそのタブを分析しにいき（analyze）、分析の前にファイルを渡す。
   * PDF は取り出したときの中身を、パソコンの中の Markdown は、その時点のファイルと相対パスの画像を読んで渡す
   */
  const openInViewer = async (format: ViewerFormat) => {
    const viewer = format === "pdf" ? pdfViewer : markdownViewer;
    const doc = pdfDoc.current;
    const markdownUrl = state.status === "ready" ? state.result.page.url : "";
    if (!viewer || (format === "pdf" ? !doc : !isLocalMarkdownUrl(markdownUrl))) return;
    setHandoffNotice(null);
    setOpeningViewer(true);
    try {
      // 権限はユーザーの操作の中で求める必要があるので、ほかの await より前に呼ぶ。許可済みなら確認は出ない
      const granted = await chrome.permissions.request(viewerPermission(viewer)).catch(() => false);
      if (!granted) {
        setHandoffNotice(permissionMessage(viewer));
        return;
      }
      const source = await resolveTargetTab();
      const token = crypto.randomUUID();
      let pending: PendingHandoff;
      if (format === "pdf") pending = { token, viewer, name: handoffFileName(doc!.url), mimeType: "application/pdf", data: doc!.data };
      else {
        let read: Awaited<ReturnType<typeof readLocalMarkdown>>;
        try {
          read = await readLocalMarkdown(markdownUrl);
        } catch (e) {
          setHandoffNotice(`Markdown のファイルを読めませんでした（${e instanceof Error ? e.message : String(e)}）。`);
          return;
        }
        pending = { token, viewer, name: handoffFileName(markdownUrl, "text/markdown"), mimeType: "text/markdown", ...read };
      }
      pendingHandoff.current = pending;
      const tab = await chrome.tabs.create({
        url: handoffUrl(viewer.url, token),
        ...(source?.id !== undefined ? { index: source.index + 1, openerTabId: source.id, windowId: source.windowId } : {}),
      });
      // タブに固定したパネル（?tabId=。E2E）はタブの切り替えに付いていかないので、自分で対象を移して分析する
      if (FIXED_TAB_ID !== null && tab.id !== undefined) {
        retargetFixedTab(tab.id);
        void analyze();
      }
    } catch (e) {
      pendingHandoff.current = null;
      setHandoffNotice(`ビューアーを開けませんでした（${e instanceof Error ? e.message : String(e)}）。`);
    } finally {
      setOpeningViewer(false);
    }
  };

  // --- 単語・フレーズの集計（wordlytics から） ---
  const table = wordState.status === "ready" ? wordState.table : null;
  const result = state.status === "ready" ? state.result : null;

  // 表記ゆれの対応表。設定がオンのときだけ作る。解析し直さずに、集計だけやり直す
  const lemmaMerge = useMemo(() => (table && settings?.mergeSpellingVariants ? spellingMerge(table) : null), [table, settings?.mergeSpellingVariants]);

  // 用語辞書との照合。辞書と本文が変わったときだけやり直す（数え方・まとめ方を変えたときは区切り直すだけ）。
  // 単語の表は、いつも最新の分析の結果のテキストを解析したもの（古い要求の結果は捨てている）
  const tableText = table && result ? result.text : null;
  const termMatches = useMemo(() => (table && tableText !== null ? matchTerms(table, tableText, termDict) : null), [table, tableText, termDict]);

  // 単語のタブの単位（複合語はいつも 1 語にまとめる。spec 13.1）。単語の一覧を出すときと、単語の行をハイライトしているときだけ作る
  const needWords = listMode === "words" || pick?.mode === "words";
  const words = useMemo(
    () => (table && termMatches && needWords ? buildTerms(table, termDict, termMatches, countOptions, { autoCompounds: true, lemmaMerge }) : null),
    [table, termDict, termMatches, needWords, countOptions, lemmaMerge],
  );

  // フレーズ。要素は、すべての語を単位にし、複合語をいつもまとめた単位。
  // フレーズの一覧を出すときと、フレーズの行をハイライトしているときだけ作る
  const needPhrases = listMode === "phrases" || pick?.mode === "phrases";
  const phraseElements = useMemo(
    () => (table && termMatches && needPhrases ? buildTerms(table, termDict, termMatches, ELEMENT_COUNT_OPTIONS, { autoCompounds: true, lemmaMerge }) : null),
    [table, termDict, termMatches, needPhrases, lemmaMerge],
  );
  const phrases = useMemo(
    () => (table && tableText !== null && phraseElements ? buildPhrases(table, tableText, phraseSize, countOptions, phraseElements) : null),
    [table, tableText, phraseElements, phraseSize, countOptions],
  );
  const unitsOf = (m: ListMode): UnitList | null => (m === "phrases" ? phrases : words);

  /** 行を見分ける文字列（Row.keyText）から、集計の行の番号を探す。なければ -1 */
  const findKeyId = (m: ListMode, key: string): number => unitsOf(m)?.keyNames.indexOf(key) ?? -1;

  /**
   * target の出現をハイライトし、focus 番目を選ぶ。出現がなければ解除する。
   * 検索の出現は Content Script が置き換えるので、パネルでは検索語を空にしてヒット一覧を消す（spec 11.3）
   */
  const showOccurrences = (target: PickTarget, tbl: TokenTable, focus: number, scroll: boolean) => {
    let intervals: number[];
    const units = unitsOf(target.mode);
    if (target.partner && target.mode === "words") {
      // 共起語: 両方の語を含む文の中の、両方の出現。単語のタブの単位で数える
      const co = units ? cooccurOccurrences(unitItems(tbl, sentenceIds(tbl), units), target.keyId, target.partner.keyId) : { intervals: [], sentences: 0 };
      intervals = co.intervals;
      target = { ...target, partner: { ...target.partner, sentences: co.sentences } };
    } else intervals = units ? unitOccurrences(tbl, units, target.keyId, target.surfaceId) : [];
    const total = intervals.length / 2;
    if (total === 0) {
      clearPick();
      return;
    }
    // PDF はページにハイライトできないので、行を選んで件数を出すだけにする（共起語・用語に登録は使える。spec 3.6）
    if (pdfMode.current) {
      setPick({ ...target, current: 0, total, truncated: false, pageless: true });
      return;
    }
    const seq = ++occurrenceSeq.current;
    pickSeq.current = seq;
    occurrenceOwner.current = "word";
    connection.current?.send({ type: "highlightWord", extractionId: tbl.extractionId, intervals, focus, scroll, seq });
    setPick({ ...target, current: Math.min(focus, total - 1), total, truncated: false });
    setExactSearch(false);
    setSearchQuery("");
    setSearchResult(null);
    setCurrentHit(-1);
  };

  /** 単語・フレーズの行のハイライトを解除する。検索の出現を付けているときは、ページの出現は消さない */
  const clearPick = () => {
    setPick(null);
    if (occurrenceOwner.current !== "word") return;
    ++occurrenceSeq.current; // 解除する前の要求への応答を捨てる
    occurrenceOwner.current = null;
    connection.current?.send({ type: "clearOccurrences" });
  };

  /** 前後の出現へ移る（delta = -1 / 1。端まで行ったら反対の端に戻る） */
  const movePick = (delta: number) => {
    const p = pickRef.current;
    if (!p || p.total === 0 || p.pageless) return;
    const current = (p.current + delta + p.total) % p.total;
    setPick({ ...p, current });
    connection.current?.send({ type: "focusOccurrence", index: current, seq: pickSeq.current });
  };

  /** 一覧の単語のクリック。同じ単語をもう一度クリックすると、次の出現へ移る */
  const onPick = (target: PickTarget) => {
    const p = pickRef.current;
    if (p && p.mode === target.mode && p.keyId === target.keyId && p.surfaceId === target.surfaceId && p.partner?.keyId === target.partner?.keyId) {
      movePick(1);
      return;
    }
    if (table) showOccurrences(target, table, 0, true);
  };

  // 読み込み直後に自動で数え直したとき・数え方（機能語・数字・言語・まとめ方）や用語辞書を変えたときは、同じ単語が残っていれば付け直す（スクロールはしない）。
  // パネルから分析し直したとき（「分析」・範囲・タブの切り替えなど）は analyze で解除している。
  // まとめ方を変えたときは、同じ単語を含む行（まとめた先）に付け直す
  useEffect(() => {
    const p = pickRef.current;
    if (!p) return;
    if (!table) return;
    // 行のキー（keyText）と本文の文字列（surface）で探す。フレーズの語数を変えたとき・辞書から消した用語は見つからないので解除する
    const keyId = findKeyId(p.mode, p.key);
    const units = unitsOf(p.mode);
    const surfaceId = p.surface !== undefined ? (units ? units.subNames.indexOf(p.surface) : -1) : undefined;
    // 共起語の相手の語も探し直す
    let partner = p.partner;
    if (partner) partner = { ...partner, keyId: findKeyId(p.mode, partner.key) };
    if (keyId < 0 || surfaceId === -1 || (partner && partner.keyId < 0)) clearPick();
    else showOccurrences({ ...p, keyId, surfaceId, partner }, table, 0, false);
  }, [table, countOptions, lemmaMerge, phrases, words]);

  // ハイライトしているときは ← → で前後の出現へ移り、Esc で解除する（出現の行を出すタブだけ。spec 11.3）。
  // 入力欄・タブ・切り替えでは、それぞれのキー操作を優先する
  const pickKeys = pick !== null && tab === pick.mode;
  useEffect(() => {
    if (!pickKeys) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [role="tablist"], [role="radiogroup"]')) return;
      if (e.key === "Escape") clearPick();
      else if (e.key === "ArrowLeft") movePick(-1);
      else if (e.key === "ArrowRight") movePick(1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [pickKeys]);

  /** 解析 Worker を起動し、最新の分析の結果を解析する（spec 9.8）。起動していれば何もしない */
  const startAnalyzer = () => {
    if (analyzer.started) return;
    analyzer.start();
    setAnalyzerStatus(analyzer.status);
    if (lastResult.current) tokenize(lastResult.current);
  };

  const restartAnalyzer = () => {
    analyzer.restart();
    setAnalyzerStatus(analyzer.status);
    if (lastResult.current && wordState.status !== "ready") tokenize(lastResult.current);
  };

  /**
   * タブの切り替え。単語かフレーズのタブを開くと解析 Worker を起動する。切り替えたタブは保存する（spec 18.2）。
   * 単語とフレーズのタブを切り替えるときは、共起語の一覧を出していたら元の一覧に戻してから切り替える
   */
  const openTab = (id: Tab) => {
    setTab(id);
    void saveLastTab(id);
    if (!isListTab(id)) return;
    startAnalyzer();
    if (id === listMode) return;
    if (cooccur) closeCooccur(false);
    setListMode(id);
  };

  /** タブの切り替え（← → Home End。WAI-ARIA のタブのパターン） */
  const onTabKeyDown = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([id]) => id === tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = TABS[next]![0];
    openTab(id);
    document.getElementById(`tab-${id}`)?.focus();
  };

  /** 共起語の一覧を開く。ハイライトしている語（表示中のタブの行）が対象 */
  const openCooccur = () => {
    const p = pickRef.current;
    if (!p || p.mode !== "words" || p.mode !== listMode || p.partner) return;
    setCooccur({ mode: p.mode, key: p.key, label: p.label });
  };

  /**
   * 「用語に登録」: ハイライトしているフレーズ・複合語の行の、最も多い本文の文字列を、用語辞書の末尾に 1 行足す。
   * 戻り値はハイライトの行に 2 秒出す説明
   */
  const registerTerm = async (): Promise<string> => {
    const p = pickRef.current;
    if (!p) return "";
    const form = registerForm(p);
    if (hasForm(termDict, form)) return `「${form}」はすでに登録されています`;
    const next = appendTerm(termText, form);
    if (parseDictionary(next).overLimit) return "用語辞書がいっぱいのため、登録できません";
    await saveTermText(next);
    setTermText(next);
    return `「${form}」を用語辞書に登録しました`;
  };
  const canRegister = pick !== null && !pick.partner && (pick.mode === "phrases" || (pick.mode === "words" && pick.key.startsWith("複合語\t")));

  /**
   * 「用語に登録」で足す表記: 行の最も多い本文の文字列（表記の内訳を選んでいるときも行のもの）。
   * フレーズの行の見出しは末尾の動詞を見出し語にしていることがあり、辞書は本文の文字列で照合するので、見出しは使わない
   */
  function registerForm(p: PickState): string {
    const row = wordResult?.rows.find((r) => r.keyId === p.keyId);
    return row?.breakdown?.[0]?.surface ?? p.label ?? p.key;
  }

  /** 共起語の一覧を閉じて元の一覧に戻り、対象の語のハイライトに戻す。focus なら対象の語の行に移る */
  const closeCooccur = (focus: boolean) => {
    const c = cooccur;
    setCooccur(null);
    if (!c || !table) return;
    const keyId = findKeyId(c.mode, c.key);
    if (keyId < 0) {
      clearPick();
      return;
    }
    showOccurrences({ mode: c.mode, key: c.key, label: c.label, keyId }, table, 0, focus);
    focusPickedRow.current = focus;
  };

  // 「一覧に戻る」の後、対象の語の行のボタンに移る（「一覧に戻る」ボタンが消えるので、キーボードの位置を失わないように）
  useEffect(() => {
    if (!focusPickedRow.current) return;
    focusPickedRow.current = false;
    document.querySelector<HTMLElement>('#tabpanel button.word[aria-current="true"]')?.focus();
  });

  // 設定・用語辞書の画面を開閉すると、押したボタンが消えてキーボードの位置を失うので、新しい画面の見出しか入力欄、
  // 閉じたときは開いたボタンに移る
  useEffect(() => {
    const selector = focusAfterSwitch.current;
    if (!selector) return;
    focusAfterSwitch.current = null;
    document.querySelector<HTMLElement>(selector)?.focus();
  });
  const openSettings = (open: boolean) => {
    focusAfterSwitch.current = open ? '[data-testid="settings"] h2' : '[data-testid="open-settings"]';
    setShowSettings(open);
  };
  const openTermEditor = (open: boolean) => {
    focusAfterSwitch.current = open ? '[data-testid="term-text"]' : '[data-testid="edit-terms"]';
    setShowTermEditor(open);
  };

  // 単語・フレーズのタブの集計（タブの先頭の延べ語数・異なり語数にも使う）。フレーズは 2 回以上出たものだけ（spec 15 章）
  const wordResult = useMemo(() => {
    if (!table) return null;
    if (listMode === "phrases") return phrases ? aggregateUnits(table, phrases, { display: "sub", minCount: 2 }) : null;
    return words ? aggregateUnits(table, words, { display: "sub" }) : null;
  }, [table, listMode, phrases, words]);
  const excludesSome = !countOptions.includeFunction || !countOptions.includeNumbers;

  // 共起語の一覧。対象の語は単語のタブの行から探す（数え方・まとめ方を変えたら集計し直す）
  const cooccurResult = useMemo(() => {
    if (!table || !cooccur || !wordResult || !words || listMode !== cooccur.mode) return null;
    const keyId = findKeyId(cooccur.mode, cooccur.key);
    const row = wordResult.rows.find((r) => r.keyId === keyId);
    if (!row) return null;
    return { keyId, label: row.key, ...cooccurrences(unitItems(table, sentenceIds(table), words), keyId, wordResult.rows, cooccurOrder) };
  }, [table, cooccur, wordResult, cooccurOrder, words]);
  // 言語の絞り込みなどで対象の語が一覧から消えたら、共起語の一覧を閉じる（解析し直している間は待つ）
  useEffect(() => {
    if (cooccur && table && wordResult && !cooccurResult) {
      setCooccur(null);
      if (pickRef.current?.partner) clearPick();
    }
  }, [cooccur, table, wordResult, cooccurResult]);

  const glyphStyle = resolveGlyphStyle(settings?.glyphStyle ?? "auto", result?.page.bodyFontFamily ?? "");
  const grandTotal = result ? result.stats.total + (settings?.spaceInTotal ? result.stats.space : 0) : 0;

  if (showSettings && settings) {
    return (
      <main>
        {showTermEditor ? (
          <TermEditor
            text={termText}
            onSave={(text) => {
              setTermText(text);
              void saveTermText(text);
              openTermEditor(false);
            }}
            onClose={() => openTermEditor(false)}
          />
        ) : (
          <SettingsView
            settings={settings}
            analyzerStatus={analyzerStatus}
            onChange={changeSettings}
            onClose={() => openSettings(false)}
            termCount={termDict.terms.length}
            onEditTerms={() => openTermEditor(true)}
          />
        )}
      </main>
    );
  }

  /** 単語・フレーズのタブの中身: 解析の進み具合、延べ語数・異なり語数（spec 18.1）、一覧か共起語の一覧 */
  const wordTab = (mode: ListMode) => {
    if (analyzerStatus.state === "error")
      return (
        <p class="note" role="alert" data-testid="analyzer-status" data-state="error">
          <span class="error">{analyzerStatus.message}</span>{" "}
          <button onClick={restartAnalyzer} data-testid="analyzer-restart">
            再読み込み
          </button>
        </p>
      );
    if (wordState.status === "error")
      return (
        <p class="status error" role="alert" data-testid="word-error">
          {wordState.message}
        </p>
      );
    if (wordState.status !== "ready" || !wordResult)
      return (
        <p class="status" role="status" data-testid="tokenizing">
          {analyzerStatus.state === "ready"
            ? `単語に分けています…${wordState.status === "tokenizing" && wordState.progress !== null ? ` ${Math.floor(wordState.progress * 100)}%` : ""}`
            : "辞書を読み込んでいます…"}
        </p>
      );
    return (
      <>
        {/* 解析の時間はツールチップで見られる（性能の計測では data 属性を読む） */}
        <p
          class="summary word-summary"
          title={`解析 ${fmt(wordState.tokenizeMs)} ms（${fmt(result?.text.length ?? 0)} 文字）`}
          data-testid="word-timing"
          data-tokenize-ms={wordState.tokenizeMs}
          data-chars={result?.text.length ?? 0}
        >
          延べ語数 <strong data-testid="total-words">{fmt(wordResult.summary.ja + wordResult.summary.en)}</strong>
          <span class="sub">
            （日本語 <span data-testid="ja-words">{fmt(wordResult.summary.ja)}</span>・英語 <span data-testid="en-words">{fmt(wordResult.summary.en)}</span>）
          </span>
        </p>
        <p class="summary sub-summary">
          <span>
            {mode === "phrases" ? "異なりフレーズ数" : "異なり語数"} <strong data-testid="distinct-words">{fmt(wordResult.summary.distinct)}</strong>
            {excludesSome && (
              <span class="sub">
                （{[!countOptions.includeFunction && "機能語", !countOptions.includeNumbers && "数字"].filter(Boolean).join("・")}を除く）
              </span>
            )}
          </span>
        </p>
        {cooccur && cooccurResult && mode === "words" ? (
          <CooccurList
            pageUrl={result?.page.url ?? ""}
            mode={mode}
            target={cooccurResult.label}
            targetKey={cooccur.key}
            targetId={cooccurResult.keyId}
            result={cooccurResult}
            order={cooccurOrder}
            onOrder={setCooccurOrder}
            lang={lang}
            onLang={setLang}
            onBack={() => closeCooccur(true)}
            pick={pick}
            onPick={onPick}
            onMove={movePick}
            onClear={clearPick}
          />
        ) : (
          <WordList
            result={wordResult}
            mode={mode}
            options={countOptions}
            merging={mode === "words" && lemmaMerge !== null}
            mergedOnly={mergedOnly}
            onMergedOnly={setMergedOnly}
            phraseSize={phraseSize}
            onPhraseSize={setPhraseSize}
            query={wordQuery}
            onQuery={setWordQuery}
            onLang={setLang}
            onCooccur={mode === "words" && pick && pick.mode === mode && !pick.partner ? openCooccur : undefined}
            onRegister={canRegister ? registerTerm : undefined}
            termsOnly={termsOnly}
            onTermsOnly={setTermsOnly}
            // 「クラウド｜一覧」は単語・フレーズのタブで共有し、最後に選んだ表示を設定に保存する（spec 17 章）
            view={settings?.listView ?? DEFAULT_SETTINGS.listView}
            onView={(listView) => settings && changeSettings({ ...settings, listView })}
            palette={settings?.cloudPalette ?? DEFAULT_CLOUD_PALETTE}
            onPalette={(cloudPalette) => settings && changeSettings({ ...settings, cloudPalette })}
            pageUrl={result?.page.url ?? ""}
            // 出現の行は、その出現を始めたタブにだけ出す（spec 11.3）
            pick={pick && pick.mode === mode ? pick : null}
            onPick={onPick}
            onMove={movePick}
            onClear={clearPick}
          />
        )}
      </>
    );
  };

  return (
    <main>
      {/* 拡張機能の名前は Chrome のサイドパネルの見出しに出るので、パネルの中には書かない */}
      <header class="panel-header">
        <button class="icon-button" onClick={reanalyze} disabled={state.status === "analyzing"} data-testid="analyze">
          <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
            {ANALYZE_ICON}
          </svg>
          {state.status === "ready" ? "分析" : "このタブを分析"}
        </button>
        <div class="scope-switch" role="radiogroup" aria-label="分析する範囲">
          {/* PDF では「すべて」だけを数える。選んでいた範囲は変えずに持っておき、次の Web ページでは元の範囲で分析する（spec 3.6） */}
          {SCOPES.map(([value, label]) => {
            const pdfOnlyAll = !!result?.pdf && value !== "all";
            return (
              <label key={value} title={pdfOnlyAll ? PDF_SCOPE_TITLE : undefined} class={pdfOnlyAll ? "disabled" : undefined}>
                <input
                  type="radio"
                  name="scope"
                  checked={result?.pdf ? value === "all" : scope === value}
                  disabled={pdfOnlyAll}
                  aria-description={pdfOnlyAll ? PDF_SCOPE_TITLE : undefined}
                  onChange={() => changeScope(value)}
                  data-testid={`scope-${value}`}
                />
                <span data-label={label}>{label}</span>
              </label>
            );
          })}
        </div>
        <button class="open-settings icon-button" onClick={() => openSettings(true)} data-testid="open-settings">
          <svg class="btn-icon" viewBox="0 0 16 16" aria-hidden="true">
            {SETTINGS_ICON}
          </svg>
          設定
        </button>
      </header>

      {state.status === "analyzing" && (
        <p class="status" role="status" data-testid="analyzing">
          {state.handoff
            ? "ビューアーにファイルを渡しています…"
            : state.pdf
              ? `PDF から文字を取り出しています…${state.pdf.total > 0 ? ` ${fmt(state.pdf.done)} / ${fmt(state.pdf.total)} ページ` : ""}`
              : "分析中…"}
        </p>
      )}
      {state.status === "idle" && (
        <div class="idle" role="status" data-testid="idle">
          <p class="status">{state.message}</p>
          {state.noPermission && state.fileSetting && <p class="note">{FILE_ACCESS_HINT}</p>}
          {state.fileSetting && (
            <button onClick={openExtensionDetails} data-testid="open-extension-details">
              mojilytics の詳細を開く
            </button>
          )}
          {state.noPermission && !state.allSites && (
            <>
              <p class="note">
                アイコンをクリックしなくても、タブを切り替えたときに自動で分析させたい場合は、すべてのサイトへのアクセスを許可してください（任意）。
              </p>
              <button onClick={requestAllSites}>すべてのサイトで自動分析を許可</button>
            </>
          )}
          {state.fileAccess && (
            <>
              <p class="note">
                許可すると、Chrome で開いたパソコンの中の PDF を、この拡張機能が読めるようになります。読むのは、アイコンをクリックしたタブの PDF
                だけで、内容を外部に送ることはありません。
              </p>
              <button onClick={requestFileAccess} data-testid="request-file-access">
                パソコンの中の PDF の読み取りを許可
              </button>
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
            {/* テキストノードの数と処理時間はツールチップで見られる（性能の計測では data 属性を読む。
                data-roundtrip-ms は、分析を頼んでから結果（抽出したテキストを含む）が届くまで） */}
            <p
              class="summary page-summary"
              title={
                result.pdf
                  ? `PDF ${mb(result.pdf.bytes)} MB・読み込み ${fmt(result.pdf.fetchMs)} ms・受け渡し ${fmt(result.pdf.transferMs)} ms・取り出し ${fmt(result.pdf.extractMs)} ms・集計 ${fmt(result.elapsedMs)} ms`
                  : `テキストノード ${result.textNodes.toLocaleString("ja-JP")}・${result.elapsedMs.toLocaleString("ja-JP")} ms`
              }
              data-testid="timing"
              data-text-nodes={result.textNodes}
              data-elapsed-ms={result.elapsedMs}
              data-roundtrip-ms={roundtripMs.current ?? undefined}
              data-pdf-fetch-ms={result.pdf?.fetchMs}
              data-pdf-transfer-ms={result.pdf?.transferMs}
              data-pdf-extract-ms={result.pdf?.extractMs}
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
              {result.pdf && (
                <span class="pdf-label" data-testid="pdf-label">
                  PDF・{fmt(result.pdf.pages)} ページ
                </span>
              )}
            </p>
            {result.pdf && (
              <p class="note" data-testid="pdf-note">
                PDF では、ページの中のハイライトと出現への移動は使えません。{pdfViewer && "ビューアーで開くと使えます。"}
                {result.pdf.headerFooterLines > 0 &&
                  (result.pdf.headerFooterIncluded
                    ? `ヘッダー・フッター・ページ番号（${fmt(result.pdf.headerFooterLines)} 行）も数えています。`
                    : `ヘッダー・フッター・ページ番号（${fmt(result.pdf.headerFooterLines)} 行）は数えていません（設定で数えられます）。`)}
              </p>
            )}
            {result.pdf && pdfViewer && (
              <p class="open-viewer">
                <button
                  onClick={() => void openInViewer("pdf")}
                  disabled={openingViewer}
                  title={`${pdfViewer.name}の新しいタブで開きます`}
                  data-testid="open-in-viewer"
                >
                  ビューアーで開く
                </button>
              </p>
            )}
            {!result.pdf && markdownViewer && isLocalMarkdownUrl(result.page.url) && (
              // パソコンの中の Markdown（spec 3.7）。Chrome は文字のまま表示するので、ビューアーで整形し、相対パスの画像も表示する
              <p class="open-viewer">
                <button
                  onClick={() => void openInViewer("markdown")}
                  disabled={openingViewer}
                  title={`${markdownViewer.name}の新しいタブで、整形して開きます（相対パスの画像も表示します）`}
                  data-testid="open-in-viewer"
                >
                  ビューアーで開く
                </button>
              </p>
            )}
            {handoffNotice && (
              <p class="status error" role="alert" data-testid="handoff-notice">
                {handoffNotice}
              </p>
            )}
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
                  ? "このタブの中で別の画面に移りました（URL が変わりました）。新しい画面を分析するには「分析」を押してください。"
                  : state.changed === "selection"
                    ? "選択範囲が変わりました。新しい選択部分を数えるには「分析」を押してください。"
                    : "ページが変更されました。最新の内容を数えるには「分析」を押してください。"}
              </p>
            )}
          </section>

          <div class="tabs" role="tablist" aria-label="分析の種類" onKeyDown={onTabKeyDown}>
            {TABS.map(([id, label, description]) => (
              <button
                key={id}
                id={`tab-${id}`}
                role="tab"
                title={description}
                aria-selected={tab === id}
                aria-controls="tabpanel"
                tabIndex={tab === id ? 0 : -1}
                class={tab === id ? "active" : ""}
                onClick={() => openTab(id)}
                data-testid={`tab-${id}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`} key={resetCount}>
            {/* PDF では文字のボックスから検索しない（ページにハイライトできないため。spec 3.6） */}
            <CharPickContext.Provider value={result.pdf ? null : charPick}>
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
                  noPageHighlight={!!result.pdf}
                />
              )}
            </CharPickContext.Provider>
            {isListTab(tab) && wordTab(tab)}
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

          {!isListTab(tab) && (
            <p class="note">
              字形表示の書体: {GLYPH_FONT_FAMILY[glyphStyle]}
              {settings.glyphStyle === "auto" ? `（自動。body の font-family: ${result.page.bodyFontFamily || "なし"}）` : "（設定で指定）"}
            </p>
          )}
        </>
      )}
    </main>
  );
}
