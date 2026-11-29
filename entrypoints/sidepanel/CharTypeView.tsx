import { Fragment, type ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { CHAR_TYPES, CHAR_TYPE_LABELS, type CountedCharType } from "@/src/core/char-type";
import { percent, type TextStats } from "@/src/core/stats";
import { CharList } from "./CharList";

/** 文字種の色（Okabe-Ito の配色。色覚の多様性に配慮） */
export const CHAR_TYPE_COLORS: Record<CountedCharType, string> = {
  hiragana: "#E69F00",
  katakana: "#009E73",
  kanji: "#0072B2",
  symbol: "#999999",
  digit: "#CC79A7",
  latin: "#56B4E9",
  emoji: "#F0E442",
  other: "#D55E00",
};
const SPACE_COLOR = "#dddddd";

export const fmt = (n: number) => n.toLocaleString("ja-JP");

/**
 * 表の行を開閉するボタン（行の見出しに置く）。キーボードとスクリーンリーダーで操作できるようにする。
 * 行全体のクリックでも開閉するので、ボタンのクリックは行に伝えない
 */
export function RowToggle({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: ComponentChildren }) {
  return (
    <button
      class="row-toggle"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <span class="caret" aria-hidden="true">
        {open ? "▾" : "▸"}
      </span>
      {children}
    </button>
  );
}

/**
 * 文字種の表。行をクリックすると、その文字種の文字の一覧を開く。
 * spaceInTotal が真なら、空白・制御文字も行として表示し、割合の分母に含める。
 */
export function CharTypeView({ stats, spaceInTotal }: { stats: TextStats; spaceInTotal: boolean }) {
  const [open, setOpen] = useState<CountedCharType | null>(null);
  const total = stats.total + (spaceInTotal ? stats.space : 0);
  const rows = CHAR_TYPES.map((t) => ({ type: t, count: stats.byType[t].count, unique: stats.byType[t].unique }));

  return (
    <section class="char-types">
      <div
        class="stack-bar"
        role="img"
        aria-label={`文字種の割合: ${rows
          .filter((r) => r.count > 0)
          .map((r) => `${CHAR_TYPE_LABELS[r.type]} ${percent(r.count, total).toFixed(1)}%`)
          .join("、")}`}
      >
        {rows
          .filter((r) => r.count > 0)
          .map((r) => (
            <span
              key={r.type}
              style={{ width: `${(r.count / total) * 100}%`, background: CHAR_TYPE_COLORS[r.type] }}
              title={`${CHAR_TYPE_LABELS[r.type]} ${percent(r.count, total)}%`}
            />
          ))}
        {spaceInTotal && stats.space > 0 && <span style={{ width: `${(stats.space / total) * 100}%`, background: SPACE_COLOR }} />}
      </div>

      <div class="table-scroll">
      <table class="stats-table">
        <thead>
          <tr>
            <th>文字種</th>
            <th class="num" title="重複を含めて数えた文字の数">延べ<wbr />文字数</th>
            <th class="num" title="延べ文字数の、総文字数に対する割合">割合</th>
            <th class="num" title="重複を除いた文字の数。異体字セレクタ（IVS）付きの字や、肌の色が違う絵文字は別の種類として数えます">種類数</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const p = percent(r.count, total);
            const isOpen = open === r.type;
            return (
              <Fragment key={r.type}>
                <tr
                  data-char-type={r.type}
                  class={`clickable ${isOpen ? "open" : ""}`}
                  onClick={() => setOpen(isOpen ? null : r.type)}
                  title="クリックすると文字の一覧を表示します"
                >
                  <th scope="row">
                    <RowToggle open={isOpen} onToggle={() => setOpen(isOpen ? null : r.type)}>
                      <span class="swatch" aria-hidden="true" style={{ background: CHAR_TYPE_COLORS[r.type] }} />
                      {CHAR_TYPE_LABELS[r.type]}
                    </RowToggle>
                  </th>
                  <td class="num" data-field="count">
                    {fmt(r.count)}
                  </td>
                  <td class="num pct" data-field="percent">
                    <span class="pct-bar" style={{ width: `${p}%`, background: CHAR_TYPE_COLORS[r.type] }} />
                    <span class="pct-text">{p.toFixed(1)}%</span>
                  </td>
                  <td class="num" data-field="unique">
                    {fmt(r.unique)}
                  </td>
                </tr>
                {isOpen && (
                  <tr class="detail-row">
                    <td colSpan={4}>
                      <CharList items={stats.frequency[r.type]} showCodePoints={r.type === "other" || r.type === "symbol"} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {spaceInTotal && (
            <tr data-char-type="space">
              <th scope="row">
                <span class="caret" />
                <span class="swatch" aria-hidden="true" style={{ background: SPACE_COLOR }} />
                空白・制御
              </th>
              <td class="num" data-field="count">
                {fmt(stats.space)}
              </td>
              <td class="num">{percent(stats.space, total).toFixed(1)}%</td>
              <td class="num">—</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr data-char-type="total">
            <th scope="row">合計</th>
            <td class="num" data-field="count">
              {fmt(total)}
            </td>
            <td class="num">{total > 0 ? "100.0%" : "0.0%"}</td>
            <td class="num" data-field="unique">
              {fmt(stats.unique)}
            </td>
          </tr>
        </tfoot>
      </table>
      </div>
      {!spaceInTotal && (
        <p class="note">
          空白・改行・制御文字 <span data-field="space">{fmt(stats.space)}</span> 文字は合計に含めていません（設定で変更できます）。
        </p>
      )}
    </section>
  );
}
