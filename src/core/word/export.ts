// 一覧のコピー（TSV）と CSV 保存（spec 12 章）。
// 対象は表示中のタブの、絞り込み（言語・文字列）後のすべての行（「さらに表示」で出していない行を含む）。

import type { ListMode, Row } from "./aggregate";
import { diceText, type CooccurRow } from "./cooccur";
import { termKind } from "./terms";

const LANG_NAMES = { ja: "日本語", en: "英語" } as const;

/** 割合（一覧の表示と同じ形） */
export function percentText(count: number, total: number): string {
  return total > 0 ? `${((count / total) * 100).toFixed(1)}%` : "";
}

/**
 * 表（1 行目は列の見出し）。total は割合の分母（一覧の延べ数）。
 * merged は「表記ゆれをまとめる」（spec 13.4）が有効か。有効なら、単語のタブに「まとめた見出し語」の列を加える
 */
export function exportRows(rows: Row[], mode: ListMode, total: number, merged = false): string[][] {
  const breakdown = (r: Row) => (r.breakdown ?? []).map((b) => `${b.surface}:${b.count}`).join(" ");
  if (mode === "phrases") {
    // フレーズ（spec 15 章）: 品詞の列はなく、見出し語の並びを加える
    return [
      ["順位", "フレーズ", "見出し語の並び", "言語", "回数", "割合", "表記の内訳"],
      ...rows.map((r) => [String(r.rank), r.key, r.keyText ?? "", LANG_NAMES[r.lang], String(r.count), percentText(r.count, total), breakdown(r)]),
    ];
  }
  // 単語（spec 13.1）: 種類（辞書・複合語・単語）と、複合語・用語の中の出現（spec 13.3）の列を加える
  return [
    ["順位", "単語", "種類", "品詞", "言語", "回数", "割合", "表記の内訳", "複合語・用語の中の回数", "複合語・用語の中の内訳", ...(merged ? ["まとめた見出し語"] : [])],
    ...rows.map((r) => [
      String(r.rank),
      r.key,
      termKind(r.pos),
      r.pos,
      LANG_NAMES[r.lang],
      String(r.count),
      percentText(r.count, total),
      breakdown(r),
      String(r.insideCount ?? 0),
      (r.inside ?? []).map((x) => `${x.key}:${x.count}`).join(" "),
      ...(merged ? [(r.merged ?? []).join(" ")] : []),
    ]),
  ];
}

/** 共起語の表（spec 12 章）。target は対象の語 */
export function exportCooccur(rows: CooccurRow[], target: string): string[][] {
  return [
    ["順位", "語", "品詞", "言語", "共起回数", "関連度", "対象の語"],
    ...rows.map((c) => [String(c.rank), c.row.key, c.row.pos, LANG_NAMES[c.row.lang], String(c.co), diceText(c.dice), target]),
  ];
}

/**
 * 表計算ソフトで式として扱われないようにする。先頭が = + - @ の値（とタブ・改行で始まる値）は、先頭に ' を付ける。
 * 数字だけの列（順位・回数）にはかからない
 */
function guardFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** タブ区切り。値の中のタブ・改行は空白にする（表計算ソフトにそのまま貼り付けられる） */
export function toTsv(table: string[][]): string {
  return table.map((row) => row.map((v) => guardFormula(v).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n");
}

/** CSV（RFC 4180。改行は CRLF）。先頭に BOM を付ける（Excel で文字化けしないように） */
export function toCsv(table: string[][]): string {
  const cell = (v: string) => {
    const g = guardFormula(v);
    return /[",\r\n]/.test(g) ? `"${g.replaceAll('"', '""')}"` : g;
  };
  return "﻿" + table.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** CSV のファイル名の、タブを表す部分（単語、フレーズ3語） */
export function csvTabLabel(mode: ListMode, phraseSize = 3): string {
  return mode === "words" ? "単語" : `フレーズ${phraseSize}語`;
}

/** 共起語の CSV のファイル名の、タブを表す部分（共起語-<対象の語>）。ファイル名に使えない文字は _ にし、長い語は 40 文字で切る */
export function csvCooccurLabel(target: string): string {
  return `共起語-${[...target.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_")].slice(0, 40).join("")}`;
}

/**
 * CSV のファイル名: mojilytics-<ホスト名>-<単語|フレーズ2語|フレーズ3語|共起語-<対象の語>>-<YYYYMMDD-HHmm>.csv。
 * label は csvTabLabel・csvCooccurLabel の値。ext を渡すと拡張子を変える（ワードクラウドの画像は png。spec 17 章）
 */
export function csvFileName(pageUrl: string, label: string, date: Date, ext = "csv"): string {
  let host = "page";
  try {
    const u = new URL(pageUrl);
    host = u.hostname || u.protocol.replace(/:$/, "") || host;
  } catch {
    /* URL でなければ page */
  }
  host = host.replace(/[^\w.-]+/g, "_");
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
  return `mojilytics-${host}-${label}-${stamp}.${ext}`;
}
