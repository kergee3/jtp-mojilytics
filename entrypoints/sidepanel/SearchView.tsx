// 検索タブ（spec 7 章）: 検索語とオプション、ヒット数と移動、ヒット一覧（前後の文字付き）。
// 選んだヒットに AJ1 異体字グループの文字があれば、その候補を表示する（spec 8.2）。

import { useEffect, useMemo, useRef } from "preact/hooks";
import type { SearchOptions } from "@/src/core/search";
import type { GlyphStyle } from "@/src/core/font-style";
import { graphemes } from "@/src/core/segment";
import { charTypeOf } from "@/src/core/char-type";
import { variantSetOf, type VariantSet } from "@/src/core/variants";
import { VariantCards } from "@/src/ui/VariantCards";
import { MAX_LISTED_HITS, type ContentToPanel } from "@/src/shared/messages";
import { fmt } from "./CharTypeView";

export type SearchResult = Extract<ContentToPanel, { type: "searchResult" }>;

const JP_VARIANTS_TITLE = "新字体・旧字体（国/國）、人名用漢字の異体字、互換漢字、人名・地名の異体字（高/髙、崎/﨑 など）も同じ字とみなします（設定で変更できます）";

const OPTION_LABELS: [Exclude<keyof SearchOptions, "jpVariants">, string][] = [
  ["variants", "異体字を同一視"],
  ["kana", "ひらがな/カタカナ同一視"],
  ["width", "全角/半角同一視"],
  ["caseSensitive", "大文字/小文字を区別"],
  ["regex", "正規表現"],
];

/** 文字列の中の AJ1 異体字グループの文字の候補（同じ基底字は 1 つにまとめる） */
function variantSetsIn(text: string, frequency: [string, number][]): VariantSet[] {
  const sets = new Map<string, VariantSet>();
  for (const { segment: g } of graphemes(text)) {
    if (charTypeOf(g) !== "kanji") continue;
    const set = variantSetOf(g, frequency);
    if (set && !sets.has(set.base)) sets.set(set.base, set);
  }
  return [...sets.values()];
}

interface Props {
  query: string;
  options: SearchOptions;
  result: SearchResult | null;
  /** 選んでいるヒットの番号（ヒットがなければ -1） */
  current: number;
  onQuery: (q: string) => void;
  onOptions: (o: SearchOptions) => void;
  onFocus: (index: number) => void;
  /** ページの漢字の出現回数（候補ごとの出現回数に使う） */
  frequency: [string, number][];
  glyphStyle: GlyphStyle;
  /** 設定で「日本の異体字も同一視」がオンか（「異体字を同一視」のラベルに範囲を示す） */
  jpVariants: boolean;
  /** 文字の一覧のボックスから検索した（オプションを使わず、その字だけに完全一致で検索している） */
  exact: boolean;
}

export function SearchView({ query, options, result, current, onQuery, onOptions, onFocus, frequency, glyphStyle, jpVariants, exact }: Props) {
  const total = result && result.query === query ? result.total : 0;
  const hits = result && result.query === query ? result.hits : [];
  /** 異体字グループの文字を含むヒット */
  const hasVariants = useMemo(() => hits.map((h) => variantSetsIn(h.match, []).length > 0), [hits]);
  const currentMatch = hits[current]?.match ?? "";
  const currentSets = useMemo(() => variantSetsIn(currentMatch, frequency), [currentMatch, frequency]);
  const listRef = useRef<HTMLOListElement>(null);
  const move = (delta: number) => {
    if (total === 0) return;
    onFocus((current + delta + total) % total);
  };

  // 選んだヒットが一覧の見える位置に来るようにする
  useEffect(() => {
    listRef.current?.querySelector(`li[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  return (
    <section class="search">
      <input
        type="search"
        class="search-input"
        placeholder="ページ内を検索"
        value={query}
        aria-label="ページ内を検索"
        autoFocus
        data-testid="search-input"
        onInput={(e) => onQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) {
            e.preventDefault();
            move(1);
          } else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) {
            e.preventDefault();
            move(-1);
          }
        }}
      />
      <div class="search-options" role="group" aria-label="検索のオプション">
        {OPTION_LABELS.map(([key, label]) => (
          <label key={key} title={key === "variants" && jpVariants ? JP_VARIANTS_TITLE : undefined}>
            <input type="checkbox" checked={options[key]} onChange={(e) => onOptions({ ...options, [key]: e.currentTarget.checked })} />
            {key === "variants" && jpVariants ? `${label}（日本の異体字も）` : label}
          </label>
        ))}
      </div>

      {exact && query && (
        <p class="note exact-note" data-testid="exact-note">
          文字の一覧で選んだ「{query}」だけに完全一致で検索しています（上のオプションは使いません）。検索語かオプションを変えると、通常の検索に戻ります。
        </p>
      )}

      {result?.error && (
        <p class="status error" role="alert">
          正規表現が正しくありません: {result.error}
        </p>
      )}

      {query && result && !result.error && (
        <div class="search-nav">
          <span data-testid="search-count" data-query={result.query} data-elapsed-ms={result.elapsedMs} role="status">
            {total === 0 ? "見つかりません" : `${fmt(current + 1)} / ${fmt(total)} 件`}
            {result.truncated && "（上限に達したため、以降は検索していません）"}
          </span>
          <button onClick={() => move(-1)} disabled={total === 0} aria-label="前のヒット" title="前（↑ / Shift+Enter）">
            ▲
          </button>
          <button onClick={() => move(1)} disabled={total === 0} aria-label="次のヒット" title="次（↓ / Enter）">
            ▼
          </button>
        </div>
      )}

      {currentSets.length > 0 && (
        <div class="variant-panel" data-testid="variant-panel">
          {currentSets.map((set) => (
            <VariantCards key={set.base} set={set} style={glyphStyle} />
          ))}
        </div>
      )}

      {hits.length > 0 && (
        <ol
          class="hit-list"
          ref={listRef}
          data-testid="hit-list"
          role="listbox"
          aria-label="ヒット一覧"
          tabIndex={0}
          aria-activedescendant={current >= 0 && current < hits.length ? `hit-${current}` : undefined}
          onKeyDown={(e) => {
            // 一覧にフォーカスがあるときは ↑ ↓ Home End で選ぶ（WAI-ARIA のリストボックスのパターン）
            const last = hits.length - 1;
            const next =
              e.key === "ArrowDown" ? Math.min(current + 1, last) : e.key === "ArrowUp" ? Math.max(current - 1, 0) : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
            if (next < 0) return;
            e.preventDefault();
            if (next !== current) onFocus(next);
          }}
        >
          {hits.map((h, i) => (
            <li
              key={i}
              id={`hit-${i}`}
              data-index={i}
              role="option"
              aria-selected={i === current}
              class={i === current ? "current" : ""}
              onClick={() => onFocus(i)}
            >
              {hasVariants[i] && <span class="has-variants">異体字</span>}
              {h.jpVariant && <span class="jp-variant">異体字で一致</span>}
              <span class="ctx">{h.before}</span>
              <mark>{h.match}</mark>
              <span class="ctx">{h.after}</span>
            </li>
          ))}
        </ol>
      )}
      {result && result.total > MAX_LISTED_HITS && (
        <p class="note">一覧には先頭の {fmt(MAX_LISTED_HITS)} 件だけを表示しています（ハイライトはすべてのヒットに付けています）。</p>
      )}
      <p class="note">検索欄で ↓ / Enter を押すと次へ、↑ / Shift+Enter で前へ移動します。一覧にフォーカスがあるときは ↑ ↓ で選べます。</p>
    </section>
  );
}
