// 共起語の一覧（spec 16.2）。一覧の場所に、対象の語と同じ文に出る語を出す。
// 言語の絞り込みはパネル（App）と共有し、文字列の絞り込みはこの一覧だけで持つ（開くたびに空に戻す）。
// 行の語をクリックすると、両方の語を含む文の中の、両方の出現をハイライトする（spec 16.3。処理は App）。

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { LangFilter, ListMode } from "@/src/core/word/aggregate";
import { diceText, type CooccurOrder, type CooccurResult } from "@/src/core/word/cooccur";
import { csvCooccurLabel, csvFileName, exportCooccur } from "@/src/core/word/export";
import { isPlainClick, LangSwitch, PickBar, useExport, type PickHandlers } from "./WordList";

const ORDERS: [CooccurOrder, string, string][] = [
  ["count", "回数順", "共起回数（両方の語を含む文の数）の多い順"],
  ["dice", "関連度順", "関連度（ダイス係数）の高い順。共起回数が 1 の語は出しません"],
];

const LANG_LABEL = { ja: "日", en: "英" } as const;

/**
 * 一度に表示する行の数。共起語は上位を見ることが多く、開くたびに描くので、一覧（500 行）より少なくして
 * 開くまでの時間を抑える（500 行では日本語版 Wikipedia「日本」で約 95 ms、100 行で目標の 50 ms 以内）
 */
const COOCCUR_PAGE_ROWS = 100;

interface Props extends PickHandlers {
  pageUrl: string;
  /** 表示中のタブ（共起語は単語のタブだけ） */
  mode: Exclude<ListMode, "phrases">;
  /** 対象の語（一覧の行の見出し） */
  target: string;
  /** 対象の語の行を見分ける文字列（PickTarget.key） */
  targetKey: string;
  targetId: number;
  result: CooccurResult;
  order: CooccurOrder;
  onOrder: (order: CooccurOrder) => void;
  lang: LangFilter;
  onLang: (lang: LangFilter) => void;
  /** 「一覧に戻る」 */
  onBack: () => void;
}

export function CooccurList(props: Props) {
  const { pageUrl, mode, target, targetKey, targetId, result, order, onOrder, lang, onLang, onBack, pick, onPick, onMove, onClear } = props;
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? result.rows.filter((c) => c.row.key.toLowerCase().includes(q)) : result.rows;
  }, [result, query]);
  const [shown, setShown] = useState(COOCCUR_PAGE_ROWS);
  useEffect(() => setShown(COOCCUR_PAGE_ROWS), [result, query]);

  // 開いたときは見出しに移る（「共起語」ボタンが消えるので、キーボードの位置を失わないように）
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [targetId]);

  const exporter = useExport(
    rows.length,
    () => exportCooccur(rows, target),
    () => csvFileName(pageUrl, csvCooccurLabel(target), new Date()),
  );

  return (
    <div class="word-list cooccur" data-testid="cooccur">
      <div class="cooccur-head">
        <h2 tabIndex={-1} ref={heading} data-testid="cooccur-heading">
          「{target}」と同じ文に出る語
          <span class="sub">
            （「{target}」を含む文 {result.targetSentences.toLocaleString("ja-JP")}）
          </span>
        </h2>
        <button onClick={onBack} data-testid="cooccur-back">
          一覧に戻る
        </button>
      </div>
      <div class="list-controls">
        <LangSwitch lang={lang} onLang={onLang} />
        <input
          type="search"
          class="filter"
          placeholder="絞り込み"
          aria-label="共起語の絞り込み"
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          data-testid="cooccur-filter"
        />
        <div class="lang-switch" role="radiogroup" aria-label="共起語の並び順">
          {ORDERS.map(([value, label, description]) => (
            <label key={value} title={description}>
              <input type="radio" name="cooccur-order" checked={order === value} onChange={() => onOrder(value)} data-testid={`order-${value}`} />
              <span data-label={label}>{label}</span>
            </label>
          ))}
        </div>
        {exporter.buttons}
      </div>
      {exporter.toast}

      {pick && <PickBar pick={pick} onMove={onMove} onClear={onClear} />}

      {rows.length === 0 ? (
        <p class="note" role="status" data-testid="no-rows">
          {result.rows.length > 0
            ? "絞り込みに一致する語がありません。"
            : order === "dice"
              ? "2 回以上同じ文に出る語がありません。「回数順」で、1 回だけの語も表示します。"
              : "同じ文に出る語がありません。"}
        </p>
      ) : (
        <div class="table-scroll">
          <table class="words-table">
            <thead>
              <tr>
                <th class="num">順位</th>
                <th>単語</th>
                <th>品詞</th>
                <th>言語</th>
                <th class="num" title="両方の語を含む文の数">
                  共起回数
                </th>
                <th class="num" title="ダイス係数: 2 × 共起回数 ÷（それぞれの語を含む文の数の和）。いつも一緒に出る語ほど 1 に近い">
                  関連度
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((c) => {
                const r = c.row;
                return (
                  <tr key={r.keyId} data-key={r.key} data-count={c.co} data-dice={diceText(c.dice)}>
                    <td class="num rank">{c.rank}</td>
                    <th scope="row" class="word-cell">
                      <button
                        class="word pick"
                        lang={r.lang}
                        aria-current={pick?.partner && pick.keyId === targetId && pick.partner.keyId === r.keyId ? "true" : undefined}
                        title={`${r.key}（同じ文 ${c.co.toLocaleString("ja-JP")}・「${r.key}」を含む文 ${c.sentences.toLocaleString("ja-JP")}）。クリックすると、両方を含む文の中の、両方の語の出現をハイライトします`}
                        onClick={(e) =>
                          isPlainClick(e) &&
                          onPick({
                            mode,
                            key: targetKey,
                            label: targetKey === target ? undefined : target,
                            keyId: targetId,
                            partner: { key: r.keyText ?? r.key, label: r.keyText === undefined ? undefined : r.key, keyId: r.keyId, sentences: c.co },
                          })
                        }
                        data-testid="word"
                      >
                        {r.key}
                      </button>
                    </th>
                    <td class="pos">{r.pos}</td>
                    <td class="lang" title={r.lang === "ja" ? "日本語" : "英語"} data-field="lang">
                      <span class={`lang-badge ${r.lang}`}>{LANG_LABEL[r.lang]}</span>
                    </td>
                    <td class="num count" data-field="count">
                      {c.co.toLocaleString("ja-JP")}
                    </td>
                    <td class="num pct" data-field="dice">
                      {diceText(c.dice)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > shown && (
        <button class="more" onClick={() => setShown((n) => n + COOCCUR_PAGE_ROWS)} data-testid="more">
          さらに {Math.min(COOCCUR_PAGE_ROWS, rows.length - shown).toLocaleString("ja-JP")} 行表示（残り {(rows.length - shown).toLocaleString("ja-JP")} 行）
        </button>
      )}
    </div>
  );
}
