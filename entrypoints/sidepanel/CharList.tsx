// 文字と出現回数の一覧（出現回数の多い順）。文字種・漢字分類の行をクリックしたときに表示する。
// 文字のボックスをクリックすると、その文字をページ内で検索してハイライトし、最初の出現へスクロールする（spec 4.3・7.3）。
// ドラッグで文字を選んでコピーすることもできる（選んでいるときはクリックとみなさない）。
// 検索中は一覧の上に「検索中の字・何件目か・前後へ移るボタン・解除ボタン」を表示する。← → と Esc でも操作できる（App で処理）。

import { createContext } from "preact";
import { useContext, useState } from "preact/hooks";

const INITIAL_LIMIT = 200;

/** 文字のボックスのクリック（App が提供する）。picked は今検索している文字 */
export interface CharPick {
  picked: string | null;
  /** 選んでいるヒットの番号（0 始まり）とヒット数。検索の結果が届く前は null */
  position: { current: number; total: number } | null;
  onPick: (g: string) => void;
  /** 前後の出現へ移る（delta = -1 / 1） */
  onMove: (delta: number) => void;
  /** 検索を解除する（ボックスの選択を外し、ハイライトを消す） */
  onClear: () => void;
}
export const CharPickContext = createContext<CharPick | null>(null);

/** 文字のコードポイント表記（例: "U+845B U+E0100"） */
export function codePoints(g: string): string {
  return [...g].map((c) => "U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")).join(" ");
}

export function CharList({ items, showCodePoints = false }: { items: [string, number][]; showCodePoints?: boolean }) {
  const [all, setAll] = useState(false);
  const pick = useContext(CharPickContext);
  if (items.length === 0) return <p class="note char-list-empty">該当する文字はありません。</p>;
  const shown = all ? items : items.slice(0, INITIAL_LIMIT);
  return (
    <div class="char-list" data-testid="char-list">
      {pick?.picked && (
        <div class="pick-bar" data-testid="pick-bar">
          <span role="status">
            「{pick.picked}」を検索中
            {pick.position && (pick.position.total === 0 ? "（見つかりません）" : `（${(pick.position.current + 1).toLocaleString("ja-JP")} / ${pick.position.total.toLocaleString("ja-JP")} 件）`)}
          </span>
          <button onClick={() => pick.onMove(-1)} disabled={!pick.position?.total} aria-label="前の出現" title="前の出現（←）" data-testid="pick-prev">
            ◀
          </button>
          <button onClick={() => pick.onMove(1)} disabled={!pick.position?.total} aria-label="次の出現" title="次の出現（→）" data-testid="pick-next">
            ▶
          </button>
          <button onClick={pick.onClear} title="検索を解除し、ハイライトを消します（Esc）" data-testid="pick-clear">
            解除
          </button>
        </div>
      )}
      <ul>
        {shown.map(([g, n]) => {
          const picked = pick?.picked === g;
          return (
            <li key={g}>
              <span
                class="pick"
                role={pick ? "button" : undefined}
                tabIndex={pick ? 0 : undefined}
                aria-current={picked ? "true" : undefined}
                data-char={g}
                title={`${codePoints(g)}（${n.toLocaleString("ja-JP")} 回）${pick ? (picked ? "。クリックすると次の出現へ移動します" : "。クリックするとページ内で検索します") : ""}`}
                onClick={(e) => {
                  // ダブルクリック（単語の選択）や、ドラッグで文字を選んだときは検索しない（コピーできるようにする）
                  if (!pick || e.detail > 1 || !(getSelection()?.isCollapsed ?? true)) return;
                  pick.onPick(g);
                }}
                onKeyDown={(e) => {
                  if (!pick || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault();
                  pick.onPick(g);
                }}
              >
                {/* コピーしたときに「国 115」のように半角スペースで区切られるよう、要素の間に空白を入れる（表計算ソフトに貼り付けやすくする） */}
                <span class="char">{g}</span>{" "}
                {showCodePoints && <><span class="cp">{codePoints(g)}</span>{" "}</>}
                <span class="n">{n.toLocaleString("ja-JP")}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {!all && items.length > INITIAL_LIMIT && (
        <button class="link" onClick={() => setAll(true)}>
          すべて表示（{items.length.toLocaleString("ja-JP")} 種類）
        </button>
      )}
    </div>
  );
}
