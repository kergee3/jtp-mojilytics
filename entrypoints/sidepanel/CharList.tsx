// 文字と出現回数の一覧（出現回数の多い順）。文字種・漢字分類の行をクリックしたときに表示する。

import { useState } from "preact/hooks";

const INITIAL_LIMIT = 200;

/** 文字のコードポイント表記（例: "U+845B U+E0100"） */
export function codePoints(g: string): string {
  return [...g].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ");
}

export function CharList({ items, showCodePoints = false }: { items: [string, number][]; showCodePoints?: boolean }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <p class="note char-list-empty">該当する文字はありません。</p>;
  const shown = all ? items : items.slice(0, INITIAL_LIMIT);
  return (
    <div class="char-list" data-testid="char-list">
      <ul>
        {shown.map(([g, n]) => (
          <li key={g} title={`${codePoints(g)}（${n.toLocaleString("ja-JP")} 回）`}>
            <span class="char">{g}</span>
            {showCodePoints && <span class="cp">{codePoints(g)}</span>}
            <span class="n">{n.toLocaleString("ja-JP")}</span>
          </li>
        ))}
      </ul>
      {!all && items.length > INITIAL_LIMIT && (
        <button class="link" onClick={() => setAll(true)}>
          すべて表示（{items.length.toLocaleString("ja-JP")} 種類）
        </button>
      )}
    </div>
  );
}
