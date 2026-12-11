// 漢字分類タブ（spec 5.4, 6 章）: 階層別・JIS 水準別・AJ1 異体字の表と、分類のハイライト。

import { Fragment } from "preact";
import { useMemo, useState } from "preact/hooks";
import { JIS_ROWS, jisRowOf, KANJI_TIERS, KANJI_TIER_LABELS, kanjiTierOf, percent, type JisRow, type KanjiTier, type TextStats } from "@/src/core/stats";
import { kanjiInfo, type Aj1Role } from "@/src/core/kanji-db";
import { HIGHLIGHT_CLASS_IDS, HIGHLIGHT_CLASS_LABELS, type GradedClassId, type HighlightClassId } from "@/src/core/highlight-classes";
import { CharList } from "./CharList";
import { fmt, RowToggle } from "./CharTypeView";

const JIS_LABELS: Record<JisRow, string> = {
  1: "第1水準",
  2: "第2水準",
  3: "第3水準",
  4: "第4水準",
  nonKanji: "非漢字（繰返し記号等）",
  0: "JIS X 0213 外",
};
/** 行の識別子（data-kanji-row）。E2E テストで使う */
const jisRowKey = (l: JisRow) => (l === "nonKanji" ? "jisNonKanji" : `jis${l}`);
const AJ1_LABELS: Record<Aj1Role, string> = { rep: "代表字として出現", variant: "異体字として出現", none: "異体字なし" };

type Items = [string, number][];

/** 漢字の出現回数の一覧を、各分類ごとの一覧に分ける */
function groupKanji(frequency: Items) {
  const tier = Object.fromEntries(KANJI_TIERS.map((t) => [t, [] as Items])) as Record<KanjiTier, Items>;
  const grade: Record<number, Items> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  const jis = Object.fromEntries(JIS_ROWS.map((l) => [l, [] as Items])) as Record<JisRow, Items>;
  const aj1: Record<Aj1Role, Items> = { rep: [], variant: [], none: [] };
  for (const item of frequency) {
    const info = kanjiInfo(item[0]);
    tier[kanjiTierOf(info)].push(item);
    if (info.grade > 0) grade[info.grade]!.push(item);
    jis[jisRowOf(info)].push(item);
    aj1[info.aj1].push(item);
  }
  return { tier, grade, jis, aj1 };
}

export interface HighlightState {
  selected: HighlightClassId[];
  /** 学年を選べる分類の学年（0 = 全て） */
  grades: Record<GradedClassId, number>;
  colors: Record<HighlightClassId, string>;
  result: { ranges: number; truncated: boolean; elapsedMs: number } | null;
}

interface Props {
  stats: TextStats;
  /** ページ全体の総文字数（割合の分母） */
  grandTotal: number;
  highlight: HighlightState;
  onToggleClass: (id: HighlightClassId) => void;
  onGrade: (id: GradedClassId, grade: number) => void;
  onClearHighlight: () => void;
  /** ページにハイライトできない（PDF。spec 3.6）。ハイライトの枠の代わりに説明を出す */
  noPageHighlight?: boolean;
}

export function KanjiView({ stats, grandTotal, highlight, onToggleClass, onGrade, onClearHighlight, noPageHighlight = false }: Props) {
  const groups = useMemo(() => groupKanji(stats.frequency.kanji), [stats]);
  const [open, setOpen] = useState<string | null>(null);
  const [gradesOpen, setGradesOpen] = useState(false);
  const k = stats.kanji;

  const row = (
    key: string,
    label: preact.ComponentChildren,
    count: number,
    unique: number,
    items: Items,
    cls = "",
    /** 見出しの開閉ボタンの後ろに置くもの（ボタンの中に別のボタンは置けないため） */
    extra?: preact.ComponentChildren,
  ) => {
    const isOpen = open === key;
    return (
      <Fragment key={key}>
        <tr data-kanji-row={key} class={`clickable ${cls} ${isOpen ? "open" : ""}`} onClick={() => setOpen(isOpen ? null : key)}>
          <th scope="row">
            <RowToggle open={isOpen} onToggle={() => setOpen(isOpen ? null : key)}>
              {label}
            </RowToggle>
            {extra}
          </th>
          <td class="num" data-field="count">
            {fmt(count)}
          </td>
          <td class="num">{percent(count, k.total).toFixed(1)}%</td>
          <td class="num">{percent(count, grandTotal).toFixed(1)}%</td>
          <td class="num" data-field="unique">
            {fmt(unique)}
          </td>
        </tr>
        {isOpen && (
          <tr class="detail-row">
            <td colSpan={5}>
              <CharList items={items} />
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  const head = (title: string) => (
    <thead>
      <tr>
        <th>{title}</th>
        <th class="num" title="重複を含めて数えた文字の数">延べ<wbr />文字数</th>
        <th class="num" title="漢字の延べ文字数に対する割合">漢字中</th>
        <th class="num" title="ページの総文字数に対する割合">全体</th>
        <th class="num" title="重複を除いた文字の数。異体字セレクタ（IVS）付きの字や、肌の色が違う絵文字は別の種類として数えます">種類数</th>
      </tr>
    </thead>
  );

  return (
    <section class="kanji">
      <p class="summary">
        漢字 <strong data-testid="kanji-total">{fmt(k.total)}</strong> 文字
        <span class="sub">（種類数 {fmt(k.unique)}・全体の {percent(k.total, grandTotal).toFixed(1)}%）</span>
      </p>

      {noPageHighlight ? (
        <p class="note" data-testid="no-page-highlight">
          PDF では、ページ上のハイライトは使えません。
        </p>
      ) : (
        <HighlightControls highlight={highlight} onToggleClass={onToggleClass} onGrade={onGrade} onClear={onClearHighlight} />
      )}

      <Section title="階層別">
      <div class="table-scroll">
      <table class="stats-table">
        {head("分類")}
        <tbody>
          {KANJI_TIERS.map((t) => (
            <Fragment key={t}>
              {row(
                t,
                KANJI_TIER_LABELS[t],
                k.tier[t].count,
                k.tier[t].unique,
                groups.tier[t],
                "",
                t === "edu" && (
                  <button
                    class="link small"
                    aria-expanded={gradesOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setGradesOpen(!gradesOpen);
                    }}
                  >
                    {gradesOpen ? "学年を隠す" : "学年別"}
                  </button>
                ),
              )}
              {t === "edu" &&
                gradesOpen &&
                ([1, 2, 3, 4, 5, 6] as const).map((g) =>
                  row(`grade${g}`, `${g}年`, k.grade[g].count, k.grade[g].unique, groups.grade[g]!, "sub-row"),
                )}
            </Fragment>
          ))}
        </tbody>
      </table>
      </div>
      </Section>

      <Section title="JIS X 0213 水準別">
      <div class="table-scroll">
      <table class="stats-table">
        {head("水準")}
        <tbody>{JIS_ROWS.map((l) => row(jisRowKey(l), JIS_LABELS[l], k.jis[l].count, k.jis[l].unique, groups.jis[l]))}</tbody>
      </table>
      </div>
      </Section>

      <Section title="Adobe-Japan1 異体字">
      <div class="table-scroll">
      <table class="stats-table">
        {head("出現のしかた")}
        <tbody>
          {(["rep", "variant", "none"] as const).map((r) => row(`aj1-${r}`, AJ1_LABELS[r], k.aj1[r].count, k.aj1[r].unique, groups.aj1[r]))}
        </tbody>
      </table>
      </div>
      </Section>
      <p class="note">行をクリックすると、その分類の漢字を出現回数の多い順に表示します。</p>
    </section>
  );
}

/** 見出しをクリックすると折りたためる節。既定は開いた状態 */
function Section({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <details class="kanji-section" open>
      <summary>
        <span class="caret" aria-hidden="true" />
        <h2>{title}</h2>
      </summary>
      {children}
    </details>
  );
}

/**
 * 学年の選択肢。教育漢字は「その学年の字」、教育外は「その学年までに習わない字」。
 * 教育外の「6年まで」は「全て」と同じなので出さない
 */
const GRADE_SELECTS: Record<GradedClassId, { label: string; title: string; options: [number, string][] }> = {
  edu: {
    label: "教育漢字の学年",
    title: "その学年で習う教育漢字",
    options: [[0, "全て"], ...[1, 2, 3, 4, 5, 6].map((g): [number, string] => [g, `${g}年`])],
  },
  nonEdu: {
    label: "教育外の学年",
    title: "その学年までに習わない漢字（「全て」は教育漢字でない漢字すべて）",
    options: [[0, "全て"], ...[1, 2, 3, 4, 5].map((g): [number, string] => [g, `${g}年まで`])],
  },
};

function HighlightControls({
  highlight,
  onToggleClass,
  onGrade,
  onClear,
}: {
  highlight: HighlightState;
  onToggleClass: (id: HighlightClassId) => void;
  onGrade: (id: GradedClassId, grade: number) => void;
  onClear: () => void;
}) {
  const { selected, grades, colors, result } = highlight;
  return (
    <fieldset class="highlight-controls">
      <legend>ページ上でハイライト</legend>
      <ul>
        {HIGHLIGHT_CLASS_IDS.map((id) => (
          <li key={id}>
            <label>
              <input type="checkbox" data-highlight-class={id} checked={selected.includes(id)} onChange={() => onToggleClass(id)} />
              <span class="swatch" aria-hidden="true" style={{ background: colors[id] }} />
              {HIGHLIGHT_CLASS_LABELS[id]}
            </label>
            {(id === "edu" || id === "nonEdu") && (
              <select
                value={grades[id]}
                onChange={(e) => onGrade(id, Number(e.currentTarget.value))}
                aria-label={GRADE_SELECTS[id].label}
                title={GRADE_SELECTS[id].title}
              >
                {GRADE_SELECTS[id].options.map(([g, text]) => (
                  <option key={g} value={g}>
                    {text}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
      <div class="highlight-status">
        <button onClick={onClear} disabled={selected.length === 0}>
          ハイライト解除
        </button>
        {result && selected.length > 0 && (
          <span class="note" role="status" data-testid="highlight-result" data-elapsed-ms={result.elapsedMs}>
            {fmt(result.ranges)} 箇所をハイライト
            {result.truncated && "（多すぎるため一部だけ表示しています）"}
          </span>
        )}
      </div>
      {selected.length > 1 && <p class="note">分類が重なる文字は、範囲の狭い分類の色で表示します。</p>}
    </fieldset>
  );
}
