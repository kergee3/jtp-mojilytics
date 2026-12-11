// PDF のテキストの検索（spec 3.6・7 章）。PDF はページの中にハイライトできないので、Content Script ではなくパネルで検索し、
// 件数と前後の文脈の一覧だけを出す。照合は Web ページと同じ src/core/search.ts で行う。

import { contextOf, normalizeText, search, SearchError, type Normalized, type SearchOptions } from "@/src/core/search";
import { MAX_LISTED_HITS } from "@/src/shared/messages";
import type { SearchResult } from "./SearchView";

export class PdfSearch {
  /** 正規化したテキストのキャッシュ（正規化に関わるオプションが同じなら使い回す） */
  private normalized: { key: string; value: Normalized } | null = null;

  constructor(readonly text: string) {}

  run(query: string, options: SearchOptions, seq: number): SearchResult {
    const t0 = performance.now();
    const empty: SearchResult = { type: "searchResult", seq, query, total: 0, truncated: false, hits: [] };
    if (!query) return empty;
    const key = `${options.variants}/${options.jpVariants}/${options.kana}/${options.width}`;
    if (this.normalized?.key !== key) this.normalized = { key, value: normalizeText(this.text, options) };
    let result: ReturnType<typeof search>;
    try {
      result = search(this.text, this.normalized.value, query, options);
    } catch (e) {
      if (e instanceof SearchError) return { ...empty, error: e.message };
      throw e;
    }
    // 行の間の改行（文字として数えない）にかかる端は内側に寄せ、改行だけの一致は数えない（Web ページのブロックの境界と同じ。spec 3.3）
    const hits = result.hits.flatMap((h) => {
      let { start, end } = h;
      while (start < end && this.text[start] === "\n") start++;
      while (end > start && this.text[end - 1] === "\n") end--;
      return start < end ? [{ ...h, start, end }] : [];
    });
    return {
      type: "searchResult",
      seq,
      query,
      total: hits.length,
      truncated: result.truncated,
      hits: hits.slice(0, MAX_LISTED_HITS).map((h) => ({ ...contextOf(this.text, h), ...(h.jpVariant ? { jpVariant: true } : {}) })),
      elapsedMs: Math.round(performance.now() - t0),
    };
  }
}
