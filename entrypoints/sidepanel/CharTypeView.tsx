import { CHAR_TYPES, CHAR_TYPE_LABELS, type CountedCharType } from "@/src/core/char-type";
import { percent, type TextStats } from "@/src/core/stats";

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

const fmt = (n: number) => n.toLocaleString("ja-JP");

export function CharTypeView({ stats }: { stats: TextStats }) {
  const { total } = stats;
  return (
    <section class="char-types">
      <div class="stack-bar" role="img" aria-label="文字種の割合">
        {CHAR_TYPES.filter((t) => stats.byType[t].count > 0).map((t) => (
          <span
            key={t}
            style={{ width: `${(stats.byType[t].count / total) * 100}%`, background: CHAR_TYPE_COLORS[t] }}
            title={`${CHAR_TYPE_LABELS[t]} ${percent(stats.byType[t].count, total)}%`}
          />
        ))}
      </div>

      <table class="stats-table">
        <thead>
          <tr>
            <th>文字種</th>
            <th class="num">文字数</th>
            <th class="num">割合</th>
            <th class="num" title="重複を除いた文字の種類数">異なり</th>
          </tr>
        </thead>
        <tbody>
          {CHAR_TYPES.map((t) => {
            const c = stats.byType[t];
            const p = percent(c.count, total);
            return (
              <tr key={t} data-char-type={t}>
                <th scope="row">
                  <span class="swatch" style={{ background: CHAR_TYPE_COLORS[t] }} />
                  {CHAR_TYPE_LABELS[t]}
                </th>
                <td class="num" data-field="count">
                  {fmt(c.count)}
                </td>
                <td class="num pct" data-field="percent">
                  <span class="pct-bar" style={{ width: `${p}%`, background: CHAR_TYPE_COLORS[t] }} />
                  <span class="pct-text">{p.toFixed(1)}%</span>
                </td>
                <td class="num" data-field="unique">
                  {fmt(c.unique)}
                </td>
              </tr>
            );
          })}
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
      <p class="note">
        空白・改行・制御文字 <span data-field="space">{fmt(stats.space)}</span> 文字は合計に含めていません。
      </p>
    </section>
  );
}
