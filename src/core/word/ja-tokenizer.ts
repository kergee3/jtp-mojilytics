// 日本語の区間の解析（spec 9.3）。kuromoji.js（@patdx/kuromoji）のラッパー。
//
// kuromoji.js に渡す前に、次の置き換えをして、位置の対応表で元の位置に戻す（spec 9.3.1）。
// - 異体字セレクタ（IVS・VS）は取り除く。取り除いたセレクタは直前の文字を含む単語の範囲に入れる（表記は IVS 付きのまま、見出し語はセレクタなし）
// - 異体字は代表の字にする（髙→高、𠮷→吉、國→国）。IPADIC の辞書は JIS X 0208 の字で書かれているので、その外の字を含む語は辞書に当たらない。
//   対応表は mojilytics の「日本の異体字」の対応表（src/data/ja-variants.json）で、代表の字はまとまりの中の JIS X 0208 の字
// - 半角カタカナは全角にする（ｶﾞ → ガ。濁点・半濁点は前の字と合わせて 1 字）
// - BMP の外の字（サロゲートペア）は 1 字の代わりの文字にする。kuromoji.js は BMP の外の字が 2 つ以上続くと、
//   その後ろの文字を解析結果から落とす（「🇯🇵の国旗」→ 🇯🇵 ＋ 旗。Phase 2 で確認）。
//   漢字（𠂉 など、対応表で置き換わらないもの）は U+3400「㐀」（辞書にない漢字で、名詞の未知語になる）、それ以外（絵文字など）は U+3013「〓」（記号）にする
// 表記は元の文字列から取る。見出し語は置き換えた後の形から作る（辞書にある語は basic_form、未知語と代わりの文字を含む語は置き換えた後の表記）。
// 単語の位置は word_position に頼らず、surface_form を順に照合して求める。照合できなければ indexOf で先を探す。

import type { TokenizerBuilder } from "@patdx/kuromoji";
import { jaPos, KIND } from "./pos";
import { JA_STOPWORDS } from "./stopwords";
import type { JoinRole, RawToken } from "./token-table";
import { stripVs, VARIANTS, vsLengthAt } from "./variants";

export type JaTokenizer = Awaited<ReturnType<TokenizerBuilder["build"]>>;

/**
 * 置き換えが要るかもしれない文字: 異体字セレクタ VS1〜16、サロゲートペア（VS17〜256・BMP の外の異体字を含む）、
 * 半角カタカナ、BMP の異体字。置き換えのない区間（ほとんどの区間）は、この 1 回の検索だけで済ませる
 */
const NEEDS_MAP = new RegExp(
  `[\uFE00-\uFE0F\uD800-\uDFFF\uFF61-\uFF9F${[...VARIANTS.keys()].filter((c) => c.length === 1).join("")}]`,
);
const HAN = /\p{Script=Han}/u;
const HAN_PLACEHOLDER = "㐀";
const OTHER_PLACEHOLDER = "〓";
/** 半角カタカナ・半角の句読点（U+FF61〜FF9F） */
const HALFWIDTH_KANA_FIRST = 0xff61;
const HALFWIDTH_KANA_LAST = 0xff9f;
/** 半角の濁点・半濁点 */
const HALFWIDTH_VOICED = 0xff9e;
const HALFWIDTH_SEMI_VOICED = 0xff9f;

/** 半角カタカナ 1 字を全角にする（濁点・半濁点はそれだけなら ゛ ゜） */
function fullWidthKana(c: number): string {
  if (c === HALFWIDTH_VOICED) return "゛";
  if (c === HALFWIDTH_SEMI_VOICED) return "゜";
  return String.fromCharCode(c).normalize("NFKC");
}

/** 置き換えた後の形（kuromoji.js に渡す文字列）と、その各字の元の位置 */
export interface Prepared {
  /** kuromoji.js に渡す文字列。どの字も BMP の 1 字 */
  input: string;
  /** input の k 番目の字が、src のどこからどこまでに対応するか */
  srcStart: Int32Array;
  srcEnd: Int32Array;
  /** input の k 番目の字が代わりの文字（㐀・〓）か */
  placeholder: Uint8Array;
  /** input の k 番目の字の、置き換えた後の形（代わりの文字なら、元の字。見出し語に使う） */
  norm: string[];
}

/**
 * kuromoji.js に渡す文字列と、その位置 → src 上の位置の対応表を作る（spec 9.3.1）。置き換えがなければ null
 */
export function prepare(src: string): Prepared | null {
  if (!NEEDS_MAP.test(src)) return null;
  const n = src.length;
  const srcStart = new Int32Array(n);
  const srcEnd = new Int32Array(n);
  const placeholder = new Uint8Array(n);
  const norm: string[] = [];
  const parts: string[] = [];
  let changed = false;
  let k = 0;
  for (let i = 0; i < n; ) {
    const vs = vsLengthAt(src, i);
    if (vs) {
      i += vs;
      changed = true;
      continue;
    }
    const cp = src.codePointAt(i)!;
    let len = cp > 0xffff ? 2 : 1;
    let ch = len === 1 ? src[i]! : String.fromCodePoint(cp);
    let out: string;
    if (cp >= HALFWIDTH_KANA_FIRST && cp <= HALFWIDTH_KANA_LAST) {
      ch = fullWidthKana(cp);
      const next = src.charCodeAt(i + 1);
      if (next === HALFWIDTH_VOICED || next === HALFWIDTH_SEMI_VOICED) {
        const combined = (ch + (next === HALFWIDTH_VOICED ? "\u3099" : "\u309A")).normalize("NFC");
        if (combined.length === 1) {
          ch = combined;
          len = 2;
        }
      }
      out = ch;
    } else {
      ch = VARIANTS.get(ch) ?? ch;
      out = ch.length === 1 ? ch : HAN.test(ch) ? HAN_PLACEHOLDER : OTHER_PLACEHOLDER;
    }
    if (out !== src.slice(i, i + len)) changed = true;
    parts.push(out);
    norm.push(ch);
    placeholder[k] = out !== ch ? 1 : 0;
    srcStart[k] = i;
    srcEnd[k] = i + len;
    k++;
    i += len;
  }
  return changed ? { input: parts.join(""), srcStart, srcEnd, placeholder, norm } : null;
}

/** 名詞の細分類のうち、複合語のどこにでも置けるもの（spec 9.10） */
const JOIN_NOUNS = new Set(["一般", "固有名詞", "サ変接続", "形容動詞語幹"]);
/** 名詞・接尾の細分類のうち、複合語の先頭以外に置けるもの（化・性・的・者・区）。人名（さん）・助数詞（個）・副詞可能（中）は入れない */
const JOIN_SUFFIXES = new Set(["一般", "サ変接続", "形容動詞語幹", "地域"]);

/** 複合語での役割（spec 9.10）。rescued は、BMP の外の漢字が「記号」から名詞に直された語 */
function joinRole(pos: string, d1: string, d2: string, rescued: boolean): JoinRole {
  if (rescued) return 2;
  if (pos === "接頭詞") return d1 === "名詞接続" ? 1 : 0;
  if (pos !== "名詞") return 0;
  if (JOIN_NOUNS.has(d1)) return 2;
  return d1 === "接尾" && JOIN_SUFFIXES.has(d2) ? 3 : 0;
}

/** text[start, end) を解析し、記号以外の単語を out に加える */
export function tokenizeJa(tokenizer: JaTokenizer, text: string, start: number, end: number, out: RawToken[]): void {
  const src = text.slice(start, end);
  const mapped = prepare(src);
  const input = mapped?.input ?? src;

  let p = 0;
  for (const t of tokenizer.tokenize(input)) {
    const sf = t.surface_form;
    const i = input.startsWith(sf, p) ? p : input.indexOf(sf, p);
    if (i < 0 || sf.length === 0) continue;
    const j = i + sf.length;
    p = j;
    let a = i;
    let b = j;
    /** 置き換えた後の表記（代わりの文字は元の字に戻す）と、代わりの文字を含むか */
    let normalized = sf;
    let hasPlaceholder = false;
    if (mapped) {
      a = mapped.srcStart[i]!;
      b = mapped.srcEnd[j - 1]!;
      for (let vs = vsLengthAt(src, b); vs; vs = vsLengthAt(src, b)) b += vs;
      normalized = mapped.norm.slice(i, j).join("");
      for (let k = i; k < j; k++) if (mapped.placeholder[k]) hasPlaceholder = true;
    }
    const surface = src.slice(a, b);
    const plain = mapped ? stripVs(surface) : sf;
    // 品詞と記号の判定は元の字で行う（代わりの文字「〓」は記号、「㐀」は漢字として判定される）
    const info = jaPos(t.pos, t.pos_detail_1, plain);
    if (info.kind === "symbol") continue;
    // 未知語（basic_form が *）と、代わりの文字を含む語は、置き換えた後の表記を見出し語にする
    const lemma = t.basic_form && t.basic_form !== "*" && !hasPlaceholder ? t.basic_form : normalized;
    out.push({
      start: start + a,
      end: start + b,
      surface,
      lemma,
      label: info.label,
      kind: info.kind === KIND.content && JA_STOPWORDS.has(lemma) ? KIND.function : info.kind,
      lang: 0,
      join: joinRole(t.pos, t.pos_detail_1, t.pos_detail_2, t.pos === "記号"),
    });
  }
}

/** ひらがな・カタカナ・長音符だけの文字列 */
const KANA_ONLY = /^[ぁ-ゖゝゞァ-ヺー-ヾ]+$/;

/**
 * 見出し語の読み（カタカナ。spec 9.11）。かなだけの見出し語はそのままカタカナにし、それ以外は kuromoji.js で解析して
 * 各語の reading をつなげる。読みの分からない語（未知語）を含むときは ""
 */
export function readingOf(tokenizer: JaTokenizer, lemma: string): string {
  if (KANA_ONLY.test(lemma)) return lemma.replace(/[ぁ-ゖゝゞ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  // BMP の外の字は kuromoji.js が正しく扱えない（spec 9.3）
  if (/[\uD800-\uDFFF]/.test(lemma)) return "";
  let reading = "";
  for (const t of tokenizer.tokenize(lemma)) {
    if (!t.reading || t.reading === "*") return "";
    reading += t.reading;
  }
  return reading;
}
