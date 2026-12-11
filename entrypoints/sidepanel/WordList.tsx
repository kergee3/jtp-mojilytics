// 頻度一覧（spec 10 章）。単語・フレーズのタブ（spec 10 章）の行を、回数の多い順に 500 行ずつ表示する。
// 言語・文字列の絞り込みはパネル（App）が持ち、タブを切り替えても保つ。
// 単語（表記の内訳も）をクリックすると、ページ上の出現をハイライトする（spec 11 章。処理は App）。
// 単語の行を開くと、表記の内訳と、複合語・用語の中の出現（spec 13.3）を表示する。
// 「コピー」「CSV を保存」は、絞り込み後のすべての行が対象（spec 12 章）。
// 「クラウド｜一覧」で、絞り込み後の上位の行をワードクラウドで表示する（spec 17 章。WordCloud.tsx）。既定はクラウド
// ハイライトの行（◀ ▶ 解除）とコピー・CSV は、共起語の一覧（CooccurList.tsx）でも使う。

import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { filterRows, hasBreakdown, isExpandable, type CountOptions, type LangFilter, type ListMode, type Row, type Summary } from "@/src/core/word/aggregate";
import { csvFileName, csvTabLabel, exportRows, percentText, toCsv, toTsv } from "@/src/core/word/export";
import type { PhraseSize } from "@/src/core/word/phrases";
import { WordCloud } from "./WordCloud";
import type { CloudPalette } from "@/src/core/word/cloud-style";
import type { ListView } from "@/src/shared/settings";

/** コピーの結果の表示を消すまでの時間（ms） */
const TOAST_MS = 2000;

/** 一度に表示する行の数（DOM の数を抑えるため。spec 10.3） */
export const PAGE_ROWS = 500;

const LANG_FILTERS: [LangFilter, string][] = [
  ["all", "すべて"],
  ["ja", "日本語"],
  ["en", "英語"],
];

const LANG_LABEL = { ja: "日", en: "英" } as const;

/**
 * 表示のしかた（spec 17 章）。タブの中身の全体を決めるので、操作の行の左端に置き、絞り込みとの間に区切りを入れる。
 * 2 つの切り替え（表示と言語）を見分けやすいように、アイコンを付ける
 */
const VIEWS: [ListView, string, JSX.Element][] = [
  [
    "cloud",
    "クラウド",
    <path d="M4.5 12.5h7.25a3 3 0 0 0 .4-5.97 4 4 0 0 0-7.6-.9A3.5 3.5 0 0 0 4.5 12.5z" />,
  ],
  ["list", "一覧", <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />],
];

/**
 * ハイライトしている単語。surface は表記の内訳を選んだときの表記。
 * key は行を見分ける文字列（Row.keyText）で、集計し直した後に同じ行を探すのに使う。
 * label は表示する文字列（行の見出し）
 */
export interface PickTarget {
  mode: ListMode;
  key: string;
  label?: string;
  keyId: number;
  surface?: string;
  surfaceId?: number;
  /**
   * 共起語（spec 16.3）: 相手の語。対象の語（key・keyId）と相手の語の両方を含む文の中の、両方の出現をハイライトする。
   * sentences は両方を含む文の数。label は表示する文字列（行の見出し）
   */
  partner?: { key: string; label?: string; keyId: number; sentences: number };
}

export interface PickState extends PickTarget {
  /** 選んでいる出現（0 から） */
  current: number;
  total: number;
  /** Range の数の上限で、ハイライトを打ち切った */
  truncated: boolean;
  /** ページにハイライトしていない（PDF。spec 3.6）。件数だけを出し、前後への移動のボタンは出さない */
  pageless?: boolean;
}

export interface PickHandlers {
  pick: PickState | null;
  onPick: (target: PickTarget) => void;
  onMove: (delta: number) => void;
  onClear: () => void;
}

/** ハイライトしている出現の説明（「政策」の出現、「政策」と「推進」（同じ文 5）の出現） */
function pickLabel(pick: PickState): string {
  if (pick.partner)
    return `「${pick.label ?? pick.key}」と「${pick.partner.label ?? pick.partner.key}」（同じ文 ${pick.partner.sentences.toLocaleString("ja-JP")}）`;
  const sub = pick.surface === undefined ? "" : `（${pick.mode === "phrases" ? "フレーズ" : "単語"} ${pick.label ?? pick.key}）`;
  return `「${pick.surface ?? pick.label ?? pick.key}」${sub}`;
}

/**
 * ハイライトの行（spec 11 章）。onCooccur を渡すと「共起語」ボタンを（spec 16.2）、
 * onRegister を渡すと「用語に登録」ボタンを出す（spec 14.1。戻り値は結果の説明）
 */
export function PickBar({
  pick,
  onMove,
  onClear,
  onCooccur,
  onRegister,
}: Omit<PickHandlers, "onPick"> & { pick: PickState; onCooccur?: () => void; onRegister?: () => Promise<string> }) {
  const [registered, setRegistered] = useState<string | null>(null);
  useEffect(() => {
    if (!registered) return;
    const timer = setTimeout(() => setRegistered(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [registered]);
  return (
    <div class="pick-bar" data-testid="pick-bar">
      <span role="status" data-testid="pick-status">
        {pickLabel(pick)}の出現
        {pick.total === 0
          ? "（見つかりません）"
          : pick.pageless
            ? ` ${pick.total.toLocaleString("ja-JP")} 件`
            : `（${(pick.current + 1).toLocaleString("ja-JP")} / ${pick.total.toLocaleString("ja-JP")} 件）`}
      </span>
      {/* ボタンは折り返すときもひとまとまりにする（◀ と ▶ が別の行に分かれないように） */}
      <span class="pick-buttons">
        {!pick.pageless && (
          <>
            <button onClick={() => onMove(-1)} disabled={pick.total === 0} aria-label="前の出現" title="前の出現（←）" data-testid="pick-prev">
              ◀
            </button>
            <button onClick={() => onMove(1)} disabled={pick.total === 0} aria-label="次の出現" title="次の出現（→）" data-testid="pick-next">
              ▶
            </button>
          </>
        )}
        <button onClick={onClear} title={pick.pageless ? "選択を外します（Esc）" : "ハイライトを消します（Esc）"} data-testid="pick-clear">
          解除
        </button>
        {onCooccur && (
          <button onClick={onCooccur} title={`「${pick.label ?? pick.key}」と同じ文に出る語の一覧を出します`} data-testid="open-cooccur">
            共起語
          </button>
        )}
        {onRegister && (
          <button
            onClick={async () => setRegistered(await onRegister())}
            title={`「${pick.label ?? pick.key}」を用語辞書に登録し、単語のタブで 1 語として数えます`}
            data-testid="register-term"
          >
            用語に登録
          </button>
        )}
      </span>
      {registered && (
        <span class="note" role="status" data-testid="register-status">
          {registered}
        </span>
      )}
      {pick.truncated && <span class="note">出現が多いため、一部だけをハイライトしています。</span>}
    </div>
  );
}

/**
 * 「コピー」「CSV を保存」のボタンと、結果の表示（spec 12 章）。count は対象の行の数、table は書き出す表（1 行目は列の見出し）。
 * downloads 権限は使わず、<a download> で保存する
 */
export function useExport(count: number, table: () => string[][], fileName: () => string) {
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const fmtRows = (n: number) => `${n.toLocaleString("ja-JP")} 行`;

  /** タブ区切りでクリップボードにコピーする（ボタンのクリックの中で呼ぶ） */
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(table()));
      setToast({ text: `${fmtRows(count)}をコピーしました`, error: false });
    } catch {
      setToast({ text: "コピーできませんでした", error: true });
    }
  };

  /** CSV（BOM 付き UTF-8）を保存する */
  const saveCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(table())], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setToast({ text: `${fmtRows(count)}を CSV に保存しました`, error: false });
  };

  return {
    buttons: (
      <div class="export-buttons">
        <button onClick={copy} disabled={count === 0} title="絞り込み後のすべての行を、タブ区切りでコピーします" data-testid="copy">
          コピー
        </button>
        <button onClick={saveCsv} disabled={count === 0} title="絞り込み後のすべての行を、CSV ファイルに保存します" data-testid="save-csv">
          CSV を保存
        </button>
      </div>
    ),
    toast: (
      <p class={`list-toast${toast?.error ? " error" : ""}`} role={toast?.error ? "alert" : "status"} data-testid="toast">
        {toast?.text}
      </p>
    ),
  };
}

/** 言語の絞り込み（spec 10.2）。パネル（App）が持ち、タブ・共起語の一覧で共有する */
export function LangSwitch({ lang, onLang }: { lang: LangFilter; onLang: (lang: LangFilter) => void }) {
  return (
    <div class="lang-switch" role="radiogroup" aria-label="言語の絞り込み">
      {LANG_FILTERS.map(([value, label]) => (
        <label key={value}>
          <input type="radio" name="lang" checked={lang === value} onChange={() => onLang(value)} data-testid={`lang-${value}`} />
          <span data-label={label}>{label}</span>
        </label>
      ))}
    </div>
  );
}

/** ドラッグで文字を選んでいるとき・ダブルクリックのときは、ハイライトしない（一覧の文字をコピーできるように） */
export function isPlainClick(e: MouseEvent): boolean {
  return e.detail <= 1 && (getSelection()?.isCollapsed ?? true);
}

interface Props extends PickHandlers {
  /** 分析したページの URL（CSV のファイル名に使う） */
  pageUrl: string;
  /** 表示中のタブの集計 */
  result: { rows: Row[]; summary: Summary };
  mode: ListMode;
  options: CountOptions;
  /** 表示中のタブで、表記ゆれをまとめる（spec 13.4）設定が有効か（単語のタブだけ） */
  merging: boolean;
  /** 「ゆれのある行だけ」（spec 13.4） */
  mergedOnly: boolean;
  onMergedOnly: (v: boolean) => void;
  /** 単語のタブの「複合語を 1 語にする」（spec 13.1。設定に保存する） */
  autoCompounds: boolean;
  onAutoCompounds: (v: boolean) => void;
  /** フレーズの語数と「1 回のものも表示」（spec 15 章） */
  phraseSize: PhraseSize;
  onPhraseSize: (n: PhraseSize) => void;
  phraseAll: boolean;
  onPhraseAll: (v: boolean) => void;
  query: string;
  onQuery: (q: string) => void;
  onLang: (lang: LangFilter) => void;
  /** ハイライトの行の「共起語」（spec 16.2）。共起語を出せないとき（フレーズのタブ、別のタブの語）は渡さない */
  onCooccur?: () => void;
  /** ハイライトの行の「用語に登録」（spec 14.1）。フレーズと複合語の行をハイライトしているときだけ渡す */
  onRegister?: () => Promise<string>;
  /** 単語のタブの「複合語・用語だけ」（spec 13.1） */
  termsOnly: boolean;
  onTermsOnly: (v: boolean) => void;
  /** 「クラウド｜一覧」（spec 17 章。設定に保存する） */
  view: ListView;
  onView: (v: ListView) => void;
  /** ワードクラウドの配色（設定に保存する） */
  palette: CloudPalette;
  onPalette: (p: CloudPalette) => void;
}

/** 一覧の単語の列の見出し */
const WORD_HEADINGS: Record<ListMode, string> = { words: "単語", phrases: "フレーズ" };

/** 複合語・用語の中の出現（spec 13.3）として表示する件数 */
const INSIDE_SHOWN = 5;

/** 「複合語を 1 語にする」の説明（ツールチップと読み上げ。ラベルの title はチェックボックスの説明として読み上げられないので、aria-description にも入れる） */
const AUTO_COMPOUNDS_NOTE = "地球温暖化 を 地球・温暖・化 に分けずに、1 語として数えます";

/** まとめた行の説明（読み上げとツールチップ。spec 13.4） */
function mergedNote(merged: string[]): string {
  return `表記ゆれをまとめた行（${merged.join("・")}）`;
}

/** 複合語か辞書の用語の行 */
const isUnitRow = (r: Row) => r.pos === "用語" || r.pos === "複合語";

export function WordList(props: Props) {
  const { result, mode, options, merging, mergedOnly, onMergedOnly, autoCompounds, onAutoCompounds, phraseSize, onPhraseSize, phraseAll, onPhraseAll } = props;
  const { query, onQuery, onLang, onCooccur, onRegister, termsOnly, onTermsOnly, view, onView, palette, onPalette, pageUrl, pick, onPick, onMove, onClear } = props;
  const cloud = view === "cloud";
  const phrases = mode === "phrases";
  const words = mode === "words";
  const onlyMerged = merging && mergedOnly;
  // 「複合語・用語だけ」は、複合語か辞書の用語の行があるときだけ出す（spec 13.1）
  const hasUnitRows = useMemo(() => words && result.rows.some(isUnitRow), [words, result]);
  const onlyTerms = hasUnitRows && termsOnly;
  const rows = useMemo(() => {
    const filtered = filterRows(result.rows, query, onlyMerged);
    return onlyTerms ? filtered.filter(isUnitRow) : filtered;
  }, [result, query, onlyMerged, onlyTerms]);
  const [shown, setShown] = useState(PAGE_ROWS);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());

  // 集計し直したら、表示する行の数と開いた行を戻す
  useEffect(() => {
    setShown(PAGE_ROWS);
    setExpanded(new Set());
  }, [result, query, onlyMerged, onlyTerms]);

  const exporter = useExport(
    rows.length,
    () => exportRows(rows, mode, result.summary.total, merging),
    () => csvFileName(pageUrl, csvTabLabel(mode, phraseSize), new Date()),
  );

  const toggle = (keyId: number) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(keyId)) next.delete(keyId);
      else next.add(keyId);
      return next;
    });

  return (
    <div class="word-list">
      <div class="list-controls">
        <div class="lang-switch view-switch" role="radiogroup" aria-label="表示のしかた">
          {VIEWS.map(([value, label, icon]) => (
            <label key={value}>
              <input type="radio" name="list-view" checked={view === value} onChange={() => onView(value)} data-testid={`view-${value}`} />
              <span>
                <svg class="view-icon" viewBox="0 0 16 16" aria-hidden="true">
                  {icon}
                </svg>
                <span class="view-label" data-label={label}>
                  {label}
                </span>
              </span>
            </label>
          ))}
        </div>
        <span class="controls-sep" aria-hidden="true" />
        <LangSwitch lang={options.lang} onLang={onLang} />
        <input
          type="search"
          class="filter"
          placeholder="絞り込み"
          aria-label="一覧の絞り込み"
          value={query}
          onInput={(e) => onQuery((e.target as HTMLInputElement).value)}
          data-testid="filter"
        />
        {phrases && (
          <>
            <div class="lang-switch phrase-size" role="radiogroup" aria-label="フレーズの語数">
              {([2, 3] as const).map((n) => (
                <label key={n}>
                  <input type="radio" name="phrase-size" checked={phraseSize === n} onChange={() => onPhraseSize(n)} data-testid={`phrase-${n}`} />
                  <span data-label={`${n} 語`}>{n} 語</span>
                </label>
              ))}
            </div>
            <label class="merged-only">
              <input type="checkbox" checked={phraseAll} onChange={(e) => onPhraseAll(e.currentTarget.checked)} data-testid="phrase-all" />
              <span>1 回のものも表示</span>
            </label>
          </>
        )}
        {words && (
          <>
            <label class="merged-only" title={AUTO_COMPOUNDS_NOTE}>
              <input
                type="checkbox"
                checked={autoCompounds}
                onChange={(e) => onAutoCompounds(e.currentTarget.checked)}
                aria-description={AUTO_COMPOUNDS_NOTE}
                data-testid="auto-compounds"
              />
              <span>複合語を 1 語にする</span>
            </label>
            {hasUnitRows && (
              <label class="merged-only">
                <input type="checkbox" checked={termsOnly} onChange={(e) => onTermsOnly(e.currentTarget.checked)} data-testid="terms-only" />
                <span>複合語・用語だけ</span>
              </label>
            )}
          </>
        )}
        {merging && (
          <label class="merged-only">
            <input type="checkbox" checked={mergedOnly} onChange={(e) => onMergedOnly(e.currentTarget.checked)} data-testid="merged-only" />
            <span>ゆれのある行だけ</span>
          </label>
        )}
        {exporter.buttons}
      </div>
      {exporter.toast}

      {pick && <PickBar pick={pick} onMove={onMove} onClear={onClear} onCooccur={onCooccur} onRegister={onRegister} />}

      {rows.length === 0 ? (
        <p class="note" role="status" data-testid="no-rows">
          {result.rows.length > 0
            ? `絞り込みに一致する${phrases ? "フレーズ" : "単語"}がありません。`
            : phrases
              ? phraseAll
                ? "続けて出るフレーズがありません。"
                : "2 回以上出るフレーズがありません。「1 回のものも表示」で、1 回だけのものも表示します。"
              : "数える単語がありません。"}
        </p>
      ) : cloud ? (
        <WordCloud
          rows={rows}
          mode={mode}
          phraseSize={phraseSize}
          pageUrl={pageUrl}
          palette={palette}
          onPalette={onPalette}
          pick={pick}
          onPick={onPick}
          onMove={onMove}
          onClear={onClear}
        />
      ) : (
        <div class="table-scroll">
          <table class="words-table">
            <thead>
              <tr>
                <th class="num">順位</th>
                <th>{WORD_HEADINGS[mode]}</th>
                {!phrases && <th>品詞</th>}
                <th>言語</th>
                <th class="num">回数</th>
                <th class="num">割合</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => {
                const expandable = isExpandable(r);
                const open = expandable && expanded.has(r.keyId);
                // 行は keyText（種類と名前、見出し語の並び）で見分け、行の見出しを表示する
                const target = { mode, key: r.keyText ?? r.key, label: r.key, keyId: r.keyId };
                return [
                  <tr key={r.keyId} data-key={r.key} data-count={r.count}>
                    <td class="num rank">{r.rank}</td>
                    <th scope="row" class="word-cell">
                      {/* 開いても同じ表記しか出ない行は開けなくし、単語の位置をそろえるため見えない場所取りを置く */}
                      {r.breakdown && !expandable && (
                        <button class="expand expand-placeholder" tabIndex={-1} aria-hidden="true" disabled data-testid="expand-placeholder">
                          ▸
                        </button>
                      )}
                      {expandable && (
                        <button
                          class="expand"
                          aria-expanded={open}
                          aria-label={`${r.key} の内訳`}
                          onClick={() => toggle(r.keyId)}
                          data-testid="expand"
                        >
                          {open ? "▾" : "▸"}
                        </button>
                      )}
                      {/* まとめた行の「ゆれ」の印は CSS の生成内容（::after）で付け、一覧を選んでコピーしたときに単語とつながらないようにする */}
                      <button
                        class={`word pick${r.merged ? " merged" : ""}`}
                        lang={r.lang}
                        aria-current={pick && !pick.partner && pick.mode === mode && pick.keyId === r.keyId && pick.surfaceId === undefined ? "true" : undefined}
                        aria-description={r.merged && mergedNote(r.merged)}
                        title={`${r.key}（${r.count.toLocaleString("ja-JP")} 回）${r.merged ? `。${mergedNote(r.merged)}` : ""}。クリックするとページ内の出現をハイライトします`}
                        onClick={(e) => isPlainClick(e) && onPick(target)}
                        data-testid="word"
                      >
                        {r.key}
                      </button>
                    </th>
                    {!phrases && <td class="pos">{r.pos}</td>}
                    {/* 言語は独立した列にする（一覧を選んで表計算ソフトに貼り付けたとき、単語と別のセルになるように） */}
                    <td class="lang" title={r.lang === "ja" ? "日本語" : "英語"} data-field="lang">
                      <span class={`lang-badge ${r.lang}`}>{LANG_LABEL[r.lang]}</span>
                    </td>
                    <td class="num count" data-field="count">
                      {r.count.toLocaleString("ja-JP")}
                    </td>
                    <td class="num pct">{percentText(r.count, result.summary.total)}</td>
                  </tr>,
                  open && (
                    <tr key={`${r.keyId}-breakdown`} class="breakdown-row">
                      <td />
                      <td colSpan={phrases ? 4 : 5}>
                        {hasBreakdown(r) && (
                          <ul class="breakdown" aria-label={`${r.key} の表記の内訳`} data-testid="breakdown">
                            {r.breakdown!.map((b) => (
                              <li key={b.surfaceId} data-surface={b.surface} data-count={b.count}>
                                <button
                                  class="word pick"
                                  lang={r.lang}
                                  aria-current={pick && pick.mode === mode && pick.keyId === r.keyId && pick.surfaceId === b.surfaceId ? "true" : undefined}
                                  title={`${b.surface}（${b.count.toLocaleString("ja-JP")} 回）。クリックするとこの表記の出現をハイライトします`}
                                  onClick={(e) => isPlainClick(e) && onPick({ ...target, surface: b.surface, surfaceId: b.surfaceId })}
                                  data-testid="surface"
                                >
                                  {b.surface}
                                </button>{" "}
                                <span class="count">{b.count.toLocaleString("ja-JP")}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {r.inside && <InsideList row={r} mode={mode} pick={pick} onPick={onPick} />}
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
      {!cloud && rows.length > shown && (
        <button class="more" onClick={() => setShown((n) => n + PAGE_ROWS)} data-testid="more">
          さらに {Math.min(PAGE_ROWS, rows.length - shown).toLocaleString("ja-JP")} 行表示（残り {(rows.length - shown).toLocaleString("ja-JP")} 行）
        </button>
      )}
    </div>
  );
}

/**
 * 複合語・用語の中の出現（spec 13.3）: 「複合語・用語の中に 79 回: 気候変動 51 · 気候変化 17 · …」。
 * 回数の多い 5 件まで出し、各項目を押すと、その複合語・用語の行と同じハイライトをする
 */
function InsideList({ row, mode, pick, onPick }: { row: Row; mode: ListMode; pick: PickState | null; onPick: (t: PickTarget) => void }) {
  const items = row.inside!;
  const rest = items.length - INSIDE_SHOWN;
  return (
    <p class="inside" data-testid="inside" data-count={row.insideCount}>
      <span class="inside-label">複合語・用語の中に {row.insideCount!.toLocaleString("ja-JP")} 回:</span>{" "}
      {items.slice(0, INSIDE_SHOWN).map((x, i) => [
        i > 0 && <span class="sep"> · </span>,
        <span key={x.keyId} class="inside-item" data-key={x.key} data-count={x.count}>
          <button
            class="word pick"
            lang={row.lang}
            aria-current={pick && !pick.partner && pick.mode === mode && pick.keyId === x.keyId && pick.surfaceId === undefined ? "true" : undefined}
            title={`「${x.key}」の中に ${x.count.toLocaleString("ja-JP")} 回。クリックすると「${x.key}」の出現をハイライトします`}
            onClick={(e) => isPlainClick(e) && onPick({ mode, key: x.keyText, label: x.key, keyId: x.keyId })}
            data-testid="inside-item"
          >
            {x.key}
          </button>{" "}
          <span class="count">{x.count.toLocaleString("ja-JP")}</span>
        </span>,
      ])}
      {rest > 0 && <span class="count"> · ほか {rest.toLocaleString("ja-JP")} 件</span>}
    </p>
  );
}
