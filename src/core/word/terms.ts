// 単語のタブ（spec 13 章・13.1。もとの用語別）。用語辞書の読み込み、本文との照合、複合語の自動まとめ、本文を用語の単位に区切る処理。
//
// 1 つの語は、次の順で最初に当てはまる 1 つの単位に入る（spec 13.1）
//   1. 用語辞書に一致した部分（文字列で照合する。辞書を変えても解析し直さない）
//   2. 自動でまとめた複合語（区切りなく続く、複合語に入れられる語の並び。ページに 2 回以上出るものだけ）
//   3. それ以外の語（見出し語。見出し語別と同じ）

import { countsKind, type CountOptions, type KeyMerge } from "./aggregate";
import { POS_ID } from "./pos";
import { BRK, type TokenTable } from "./token-table";
import { matchesLangFilter, type UnitList } from "./units";

// ---------------------------------------------------------------------------
// 用語辞書（spec 14.1）

/** 用語辞書の上限 */
export const TERM_LIMITS = { lines: 2000, bytes: 200_000 } as const;

export interface TermEntry {
  /** 代表の表記（行の最初の表記。重複で無視した表記は除く） */
  name: string;
  /** 照合する表記（代表を含む。本文のままの形） */
  forms: string[];
  /** 行の番号（1 から） */
  line: number;
}

export interface TermDictionary {
  terms: TermEntry[];
  /** 表記の数（重複を除く） */
  formCount: number;
  /** 重複などの知らせ（保存はできる） */
  issues: { line: number; message: string }[];
  /** 上限を超えたときの説明（保存できない） */
  overLimit: string | null;
}

/** 照合のための形: 全角英数字を半角に、英字を小文字に、空白の並びを空白 1 つにする */
export function normalizeForm(form: string): string {
  return foldChars(form).trim().split(/\s+/).join(" ");
}

/** 全角英数字を半角に、英字（A〜Z）を小文字にする（長さは変わらない） */
function foldChars(s: string): string {
  return s.replace(/[Ａ-Ｚａ-ｚ０-９A-Z]/g, (c) => {
    let code = c.charCodeAt(0);
    if (code >= 0xff10) code -= 0xfee0;
    return String.fromCharCode(code >= 0x41 && code <= 0x5a ? code + 0x20 : code);
  });
}

/** 用語辞書のテキストを読む。1 行に 1 用語で、表記を , か ， で区切る。# で始まる行と空行は読み飛ばす */
export function parseDictionary(text: string): TermDictionary {
  const lines = text.split(/\r\n|\r|\n/);
  const terms: TermEntry[] = [];
  const issues: TermDictionary["issues"] = [];
  /** 照合のための形 → 最初に出た行 */
  const seen = new Map<string, number>();
  let formCount = 0;
  const bytes = new TextEncoder().encode(text).length;
  const lineCount = text.endsWith("\n") ? lines.length - 1 : lines.length;
  const overLimit =
    lineCount > TERM_LIMITS.lines
      ? `行が多すぎます（${lineCount.toLocaleString("ja-JP")} 行。${TERM_LIMITS.lines.toLocaleString("ja-JP")} 行まで）`
      : bytes > TERM_LIMITS.bytes
        ? `大きすぎます（${Math.ceil(bytes / 1000).toLocaleString("ja-JP")} KB。${TERM_LIMITS.bytes / 1000} KB まで）`
        : null;

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("＃")) return;
    const forms: string[] = [];
    for (const part of line.split(/[,，]/)) {
      const form = part.trim().replace(/\s+/g, " ");
      if (!form) continue;
      const key = normalizeForm(form);
      const at = seen.get(key);
      if (at !== undefined) {
        issues.push({ line: i + 1, message: at === i + 1 ? `「${form}」が同じ行に 2 回あります` : `「${form}」は ${at} 行目にもあります` });
        continue;
      }
      seen.set(key, i + 1);
      forms.push(form);
    }
    if (forms.length === 0) return;
    formCount += forms.length;
    terms.push({ name: forms[0]!, forms, line: i + 1 });
  });
  return { terms, formCount, issues, overLimit };
}

/** 辞書に同じ表記（照合のための形で比べる）があるか */
export function hasForm(dict: TermDictionary, form: string): boolean {
  const key = normalizeForm(form);
  return dict.terms.some((t) => t.forms.some((f) => normalizeForm(f) === key));
}

/** 辞書のテキストの末尾に 1 行足す */
export function appendTerm(text: string, form: string): string {
  return text === "" || text.endsWith("\n") ? `${text}${form}\n` : `${text}\n${form}\n`;
}

// ---------------------------------------------------------------------------
// 照合（spec 14.2）

export interface TermMatch {
  /** dict.terms の番号 */
  term: number;
  /** テキスト上の範囲 [start, end) */
  start: number;
  end: number;
  /** 一致の中の最初と最後の語の番号 */
  first: number;
  last: number;
  /** 本文の文字列（空白の並びは空白 1 つにする） */
  text: string;
}

/** 照合する空白（改行を除く） */
function isSpace(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0b || c === 0x0c || c === 0xa0 || c === 0x3000 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x202f || c === 0x205f || c === 0xfeff;
}

/** 表記の木。空白は「1 字以上の空白」の枝（space）にする */
interface TrieNode {
  next: Map<number, TrieNode>;
  space: TrieNode | null;
  /** この節で終わる表記の用語の番号（-1: なし） */
  term: number;
}

const newNode = (): TrieNode => ({ next: new Map(), space: null, term: -1 });

function buildTrie(dict: TermDictionary): TrieNode {
  const root = newNode();
  dict.terms.forEach((t, ti) => {
    for (const form of t.forms) {
      const f = normalizeForm(form);
      let node = root;
      for (let i = 0; i < f.length; i++) {
        const c = f.charCodeAt(i);
        if (c === 0x20) node = node.space ??= newNode();
        else {
          let n = node.next.get(c);
          if (!n) node.next.set(c, (n = newNode()));
          node = n;
        }
      }
      if (node.term < 0) node.term = ti;
    }
  });
  return root;
}

/**
 * 用語辞書の表記を本文で探す。左から順に、長い一致を優先し、重ならないように取る。
 * 一致の両端が語の途中にあるもの（AI と AIM）と、語を 1 つも含まないものは数えない
 */
export function matchTerms(table: TokenTable, text: string, dict: TermDictionary): TermMatch[] {
  const out: TermMatch[] = [];
  if (dict.terms.length === 0) return out;
  const root = buildTrie(dict);
  const norm = foldChars(text);
  const n = norm.length;
  // 語の途中の位置（語の先頭と末尾は含めない）
  const inside = new Uint8Array(n + 1);
  for (let i = 0; i < table.start.length; i++) for (let p = table.start[i]! + 1; p < table.end[i]!; p++) inside[p] = 1;

  let tok = 0; // 位置 p 以降に始まる最初の語
  let p = 0;
  while (p < n) {
    if (inside[p] || !root.next.has(norm.charCodeAt(p))) {
      p++;
      continue;
    }
    let node: TrieNode | null = root;
    let q = p;
    let bestEnd = -1;
    let bestTerm = -1;
    while (node) {
      if (node.term >= 0 && q > p && !inside[q]) {
        bestEnd = q;
        bestTerm = node.term;
      }
      if (q >= n) break;
      const c = norm.charCodeAt(q);
      if (isSpace(c)) {
        if (!node.space) break;
        node = node.space;
        while (q < n && isSpace(norm.charCodeAt(q))) q++;
      } else {
        node = node.next.get(c) ?? null;
        q++;
      }
    }
    if (bestEnd < 0) {
      p++;
      continue;
    }
    while (tok < table.start.length && table.start[tok]! < p) tok++;
    let last = tok - 1;
    while (last + 1 < table.start.length && table.end[last + 1]! <= bestEnd) last++;
    if (last < tok) {
      p++; // 語を含まない（記号だけの一致）
      continue;
    }
    out.push({ term: bestTerm, start: p, end: bestEnd, first: tok, last, text: text.slice(p, bestEnd).replace(/\s+/g, " ") });
    p = bestEnd;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 複合語の自動まとめ（spec 13.2）と、用語の単位への区切り（spec 13.1）

/** 複合語の語数 */
export const COMPOUND_MIN = 2;
export const COMPOUND_MAX = 6;
/** 複合語にする、同じ見出し語の並びの回数 */
export const COMPOUND_MIN_COUNT = 2;

/** 役割（spec 9.10）。0: 入れない 1: 先頭だけ 2: どこでも 3: 先頭以外 */
const ROLE = { none: 0, prefix: 1, any: 2, suffix: 3 } as const;

export interface TermOptions {
  /** 複合語を自動でまとめる（設定。spec 13.2） */
  autoCompounds: boolean;
  /** 表記ゆれの対応表（見出し語の番号 → まとめた先。spelling.ts） */
  lemmaMerge?: KeyMerge;
}

/**
 * 語 i から始まる複合語の候補の末尾（含まない）。候補がなければ -1。
 * 「先頭だけ」の語が 0 個以上、続いて「どこでも」か「先頭以外」の語が 1 個以上で、「どこでも」の語を含み、最初の語は「先頭以外」でない。
 * 最も長い並びを取り、7 語以上なら候補にしない。covered は用語辞書に一致した語
 */
function compoundEnd(table: TokenTable, i: number, covered: Uint8Array): number {
  const n = table.start.length;
  const role = (j: number) => (covered[j] ? ROLE.none : table.join[j]!);
  /** 語 j が前の語と続いているか。区切り 0 でも、日本語の語どうしの間に空白があれば区切る（「改訂新版 世界大百科事典」） */
  const joined = (j: number) =>
    j === i || (table.brk[j] === BRK.joined && !(table.start[j] !== table.end[j - 1] && table.lang[j] === 0 && table.lang[j - 1] === 0));
  let j = i;
  while (j < n && role(j) === ROLE.prefix && joined(j)) j++;
  if (j === i && role(i) !== ROLE.any) return -1;
  let hasAny = false;
  const bodyStart = j;
  while (j < n && (role(j) === ROLE.any || role(j) === ROLE.suffix) && joined(j)) {
    if (role(j) === ROLE.any) hasAny = true;
    j++;
  }
  if (j === bodyStart || !hasAny) return -1;
  const len = j - i;
  return len >= COMPOUND_MIN && len <= COMPOUND_MAX ? j : -(j + 2); // 長すぎる並びは、並び全体を飛ばす
}

/**
 * 本文を用語の単位に区切る。matches は matchTerms の結果（用語辞書がなければ空）。
 * 単位のキー（keyNames）は、種類と名前の文字列（辞書を変えて数え直しても同じ行を探せるように）
 */
export function buildTerms(table: TokenTable, dict: TermDictionary, matches: TermMatch[], opts: CountOptions, termOpts: TermOptions): UnitList {
  const count = table.start.length;
  const merge = termOpts.lemmaMerge ?? null;
  const lemmaOf = (i: number) => (merge ? merge[table.lemma[i]!]! : table.lemma[i]!);
  const covered = new Uint8Array(count);
  for (const m of matches) covered.fill(1, m.first, m.last + 1);

  // 複合語の候補（語の番号の範囲）と、見出し語の並びごとの回数
  const compoundAt = new Int32Array(count).fill(-1);
  if (termOpts.autoCompounds) {
    const freq = new Map<string, number>();
    const cand: [number, number, string][] = [];
    for (let i = 0; i < count; ) {
      const e = compoundEnd(table, i, covered);
      if (e === -1) {
        i++;
        continue;
      }
      if (e < -1) {
        i = -e - 2;
        continue;
      }
      const parts: number[] = [];
      for (let j = i; j < e; j++) parts.push(lemmaOf(j));
      const key = parts.join(",");
      freq.set(key, (freq.get(key) ?? 0) + 1);
      cand.push([i, e, key]);
      i = e;
    }
    for (const [s, e, key] of cand) if (freq.get(key)! >= COMPOUND_MIN_COUNT) compoundAt[s] = e;
  }

  const keyIds = new Map<string, number>();
  const keyNames: string[] = [];
  const displayNames: (string | undefined)[] = [];
  const subIds = new Map<string, number>();
  const subNames: string[] = [];
  const keyOf = (key: string, display: () => string | undefined) => {
    let id = keyIds.get(key);
    if (id === undefined) {
      id = keyNames.length;
      keyIds.set(key, id);
      keyNames.push(key);
      displayNames.push(display());
    }
    return id;
  };
  const subOf = (text: string) => {
    let id = subIds.get(text);
    if (id === undefined) {
      id = subNames.length;
      subIds.set(text, id);
      subNames.push(text);
    }
    return id;
  };
  /** 単語の行: まとめた先の番号 → まとめた見出し語ごとの回数（行の名前は最も多いもの。見出し語別と同じ） */
  const wordMembers = new Map<number, Map<number, number>>();

  const first: number[] = [];
  const last: number[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const keys: number[] = [];
  const subs: number[] = [];
  const pos: number[] = [];
  const langs: number[] = [];
  const summary = { total: 0, ja: 0, en: 0 };
  const langOf = (s: number, e: number) => {
    for (let j = s; j <= e; j++) if (table.lang[j] === 0) return 0;
    return 1;
  };
  const push = (f: number, l: number, start: number, end: number, key: number, sub: number, p: number, lang: number) => {
    if (!matchesLangFilter(lang, opts.lang)) return;
    first.push(f);
    last.push(l);
    starts.push(start);
    ends.push(end);
    keys.push(key);
    subs.push(sub);
    pos.push(p);
    langs.push(lang);
  };

  let mi = 0;
  for (let i = 0; i < count; ) {
    // ヘッダーの延べ語数は単語の数（ほかのタブと同じ）
    const m = matches[mi];
    if (m && m.first === i) {
      const t = dict.terms[m.term]!;
      push(m.first, m.last, m.start, m.end, keyOf(`辞書\t${t.name}`, () => t.name), subOf(m.text), POS_ID["用語"], langOf(m.first, m.last));
      mi++;
      i = m.last + 1;
      continue;
    }
    const e = compoundAt[i]!;
    if (e > 0) {
      const names: string[] = [];
      let text = table.surfaces[table.surface[i]!]!;
      names.push(table.lemmas[lemmaOf(i)]!);
      for (let j = i + 1; j < e; j++) {
        names.push(table.lemmas[lemmaOf(j)]!);
        text += (table.start[j] === table.end[j - 1] ? "" : " ") + table.surfaces[table.surface[j]!]!;
      }
      push(i, e - 1, table.start[i]!, table.end[e - 1]!, keyOf(`複合語\t${names.join(" ")}`, () => undefined), subOf(text), POS_ID["複合語"], langOf(i, e - 1));
      i = e;
      continue;
    }
    if (countsKind(table, i, opts)) {
      const root = lemmaOf(i);
      const k = keyOf(`単語\t${table.lemmas[root]}`, () => table.lemmas[root]);
      if (matchesLangFilter(table.lang[i]!, opts.lang)) {
        let mm = wordMembers.get(k);
        if (!mm) wordMembers.set(k, (mm = new Map()));
        mm.set(table.lemma[i]!, (mm.get(table.lemma[i]!) ?? 0) + 1);
      }
      push(i, i, table.start[i]!, table.end[i]!, k, subOf(table.surfaces[table.surface[i]!]!), table.pos[i]!, table.lang[i]!);
    }
    i++;
  }
  for (let i = 0; i < count; i++) {
    if (!countsKind(table, i, opts)) continue;
    if (table.lang[i] === 0) summary.ja++;
    else summary.en++;
  }
  // 表記ゆれをまとめた単語の行の名前は、まとめた見出し語のうち最も多いもの（同じならページで先に出たもの）。
  // 2 つ以上をまとめた行には、まとめた見出し語を付ける（「ゆれ」の印。spec 13.1）
  const merged: (string[] | undefined)[] = [];
  if (merge) {
    for (const [k, mm] of wordMembers) {
      const byCount = [...mm].sort((a, b) => b[1] - a[1]);
      displayNames[k] = table.lemmas[byCount[0]![0]]!;
      if (mm.size > 1) merged[k] = byCount.map(([id]) => table.lemmas[id]!);
    }
  }

  // 複合語・用語の中の出現（spec 13.3）: 1 語の行の語と、ほかの複合語の見出し語の並びが、複合語・辞書の用語の中に出た回数
  const inside = new Map<number, Map<number, number>>();
  const addInside = (k: number | undefined, container: number) => {
    if (k === undefined || k === container) return;
    let m = inside.get(k);
    if (!m) inside.set(k, (m = new Map()));
    m.set(container, (m.get(container) ?? 0) + 1);
  };
  for (let u = 0; u < first.length; u++) {
    const p = pos[u];
    if (p !== POS_ID["複合語"] && p !== POS_ID["用語"]) continue;
    const container = keys[u]!;
    const names: string[] = [];
    for (let j = first[u]!; j <= last[u]!; j++) {
      const name = table.lemmas[lemmaOf(j)]!;
      names.push(name);
      addInside(keyIds.get(`単語\t${name}`), container);
    }
    // 入れ子の複合語（地球温暖化 の中の 温暖化）
    for (let a = 0; a < names.length; a++)
      for (let b = a + COMPOUND_MIN; b <= Math.min(names.length, a + COMPOUND_MAX); b++)
        addInside(keyIds.get(`複合語\t${names.slice(a, b).join(" ")}`), container);
  }

  summary.total = first.length;
  return {
    first: Int32Array.from(first),
    last: Int32Array.from(last),
    start: Int32Array.from(starts),
    end: Int32Array.from(ends),
    key: Int32Array.from(keys),
    keyNames,
    displayNames,
    sub: Int32Array.from(subs),
    subNames,
    pos: Uint8Array.from(pos),
    lang: Uint8Array.from(langs),
    summary,
    merged,
    inside,
  };
}

/** 単語のタブの行の種類（コピー・CSV の列。spec 13.1） */
export function termKind(pos: string): "辞書" | "複合語" | "単語" {
  return pos === "用語" ? "辞書" : pos === "複合語" ? "複合語" : "単語";
}
