// Word の文書（.docx）の表示（docs/viewer-spec.md 4.7）。ZIP を fflate で展開し、文書の XML を DOMParser で読んで、
// 見出し・段落・段落番号・表・ルビ・リンク・画像・テキストボックス・脚注を HTML に組み立てる。ヘッダー・フッターは本文と分けて返す
// （ビューアーは <main> の外に置く）。HTML の文字列はつながず、要素を createElement で組み立てる（ファイルの中のタグは入り込まない）。
// 段落番号・箇条書きの記号は、Word と同じ書式で作って本文の文字として置く（mojilytics で数える。Word から貼り付けたときと同じ数）。
// 変更履歴はすべて反映した後の文書にし、コメント・隠し文字・フィールドのコードは入れない

import { strFromU8, unzipSync } from "fflate";
import { MD_ID_PREFIX } from "../links";
import { bulletText, DOCX_MESSAGES, formatNumber, isSymbolFont, numberLabel, symbolText } from "./docx-format";

export class DocxReadError extends Error {
  constructor(readonly kind: keyof typeof DOCX_MESSAGES) {
    super(DOCX_MESSAGES[kind]);
    this.name = "DocxReadError";
  }
}

/** ヘッダー・フッター（種類ごとに 1 つ）。label は「ヘッダー（1 ページ目）」など、html は組み立てた中身 */
export interface DocxMargin {
  label: string;
  html: string;
}

export interface DocxView {
  /** 本文と脚注（<article> の中身） */
  html: string;
  /** 「文字だけ」の表示（段落を改行で、表のセルをタブでつなぐ） */
  text: string;
  margins: DocxMargin[];
  /** 画像の blob: の URL（別のファイルを開いたら捨てる） */
  imageUrls: string[];
}

// 名前空間（Transitional と Strict の両方）
const W_NS = new Set(["http://schemas.openxmlformats.org/wordprocessingml/2006/main", "http://purl.oclc.org/ooxml/wordprocessingml/main"]);
const R_NS = ["http://schemas.openxmlformats.org/officeDocument/2006/relationships", "http://purl.oclc.org/ooxml/officeDocument/relationships"];
const M_NS = new Set(["http://schemas.openxmlformats.org/officeDocument/2006/math", "http://purl.oclc.org/ooxml/officeDocument/math"]);
const MC_NS = "http://schemas.openxmlformats.org/markup-compatibility/2006";

const isW = (el: Element, name: string) => el.localName === name && W_NS.has(el.namespaceURI ?? "");
const wChild = (el: Element | null | undefined, name: string) => (el ? ([...el.children].find((c) => isW(c, name)) ?? null) : null);
const wChildren = (el: Element, name: string) => [...el.children].filter((c) => isW(c, name));
/** w: の属性（名前空間の付いた属性。付いていないものも見る） */
function wAttr(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  for (const ns of W_NS) {
    const v = el.getAttributeNS(ns, name);
    if (v !== null) return v;
  }
  return el.getAttribute(name);
}
const wVal = (el: Element | null | undefined) => wAttr(el, "val");
function rAttr(el: Element, name: string): string | null {
  for (const ns of R_NS) {
    const v = el.getAttributeNS(ns, name);
    if (v !== null) return v;
  }
  return null;
}
/** 属性の真偽（1・true・on） */
const isTrue = (v: string | null) => ["1", "true", "on"].includes((v ?? "").toLowerCase());
/** オン・オフの設定（w:b など）。val がないか、0・false・off でなければオン */
const onOff = (el: Element | null) => (el ? !["0", "false", "off"].includes((wVal(el) ?? "").toLowerCase()) : undefined);
/** 子孫のうち、名前空間 ns の要素（ns が null なら名前空間を問わない） */
const descendants = (el: Element, local: string, ns?: Set<string>) =>
  [...el.getElementsByTagNameNS("*", local)].filter((d) => !ns || ns.has(d.namespaceURI ?? ""));

/** 互換の選択（mc:AlternateContent）。最初の mc:Choice を使い、mc:Fallback は使わない（同じ内容を二重に数えない） */
function alternate(el: Element): Element | null {
  return [...el.children].find((c) => c.localName === "Choice") ?? [...el.children].find((c) => c.localName === "Fallback") ?? null;
}
const isAlternate = (el: Element) => el.localName === "AlternateContent" && el.namespaceURI === MC_NS;

/** 表示できる画像の MIME タイプ（拡張子で決める）。EMF・WMF・TIFF はブラウザーで描けない */
const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jpe: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  avif: "image/avif",
};

/** リンクにする URL（ほかは、ほかのファイルへのリンクなので開けない） */
const OPENABLE_URL = /^(?:https?:|mailto:)/i;
/** 開けないリンクの説明（ツールチップ） */
export const DOCX_LINK_NOTE = "Word の文書の中の、ほかのファイルへのリンクは開けません";

interface Relationship {
  type: string;
  /** パッケージの中のパス（外部なら URL） */
  target: string;
  external: boolean;
}

/** ZIP のパスの「.」「..」をたどる */
function normalizePath(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** docx の入れ物（ZIP の中のファイル）。パスの大文字と小文字は区別しない */
class Package {
  private readonly byLower = new Map<string, string>();
  constructor(private readonly files: Record<string, Uint8Array>) {
    for (const name of Object.keys(files)) this.byLower.set(name.toLowerCase(), name);
  }

  get(path: string): Uint8Array | undefined {
    const name = this.byLower.get(path.toLowerCase());
    return name === undefined ? undefined : this.files[name];
  }

  xml(path: string): Document | null {
    const bytes = this.get(path);
    if (!bytes) return null;
    const doc = new DOMParser().parseFromString(strFromU8(bytes).replace(/^﻿/, ""), "application/xml");
    return doc.getElementsByTagName("parsererror").length ? null : doc;
  }

  /** 部品（part）の関係（_rels/<名前>.rels）。id → 関係 */
  rels(part: string): Map<string, Relationship> {
    const map = new Map<string, Relationship>();
    const doc = this.xml(`${dirOf(part)}_rels/${part.slice(part.lastIndexOf("/") + 1)}.rels`);
    if (!doc) return map;
    for (const rel of doc.getElementsByTagNameNS("*", "Relationship")) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target") ?? "";
      if (!id) continue;
      const external = rel.getAttribute("TargetMode") === "External";
      let path = target;
      if (!external) {
        try {
          path = decodeURIComponent(target);
        } catch {
          // 壊れた % はそのまま
        }
        path = normalizePath(path.startsWith("/") ? path : dirOf(part) + path);
      }
      map.set(id, { type: rel.getAttribute("Type") ?? "", target: path, external });
    }
    return map;
  }
}

function unzip(bytes: Uint8Array, filter?: (name: string) => boolean): Package {
  try {
    return new Package(unzipSync(bytes, filter ? { filter: (f) => filter(f.name) } : undefined));
  } catch {
    throw new DocxReadError("broken");
  }
}

/** Word の文書の本体の MIME タイプ（[Content_Types].xml の中。マクロ付き・テンプレートも） */
const WORD_MAIN_TYPE = /application\/vnd\.(?:openxmlformats-officedocument\.wordprocessingml|ms-word)\.[a-z.]*main\+xml/i;

/** 名前で分からない ZIP が Word の文書か（[Content_Types].xml だけを展開して見る） */
export function isDocxPackage(bytes: Uint8Array): boolean {
  try {
    const types = unzip(bytes, (name) => name === "[Content_Types].xml").get("[Content_Types].xml");
    return !!types && WORD_MAIN_TYPE.test(strFromU8(types));
  } catch {
    return false;
  }
}

/** 文字の書式（表示に使うものだけ） */
interface RunProps {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  vert?: "sup" | "sub" | "none";
  vanish?: boolean;
  font?: string;
}

function readRunProps(rPr: Element | null): RunProps {
  const p: RunProps = {};
  if (!rPr) return p;
  const set = <K extends keyof RunProps>(key: K, value: RunProps[K] | undefined) => {
    if (value !== undefined) p[key] = value;
  };
  set("b", onOff(wChild(rPr, "b")));
  set("i", onOff(wChild(rPr, "i")));
  const u = wChild(rPr, "u");
  if (u) p.u = (wVal(u) ?? "single") !== "none";
  const strike = onOff(wChild(rPr, "strike"));
  const dstrike = onOff(wChild(rPr, "dstrike"));
  if (strike !== undefined || dstrike !== undefined) p.s = !!(strike || dstrike);
  const vert = wVal(wChild(rPr, "vertAlign"));
  if (vert) p.vert = vert === "superscript" ? "sup" : vert === "subscript" ? "sub" : "none";
  set("vanish", onOff(wChild(rPr, "vanish")));
  const fonts = wChild(rPr, "rFonts");
  const font = wAttr(fonts, "ascii") ?? wAttr(fonts, "hAnsi");
  if (font) p.font = font;
  return p;
}

/** 段落の番号の設定 */
interface NumPr {
  numId?: string;
  ilvl?: number;
}

function readNumPr(pPr: Element | null): NumPr {
  const numPr = wChild(pPr, "numPr");
  if (!numPr) return {};
  const numId = wVal(wChild(numPr, "numId"));
  const ilvl = wVal(wChild(numPr, "ilvl"));
  return { ...(numId !== null && { numId }), ...(ilvl !== null && { ilvl: Number(ilvl) || 0 }) };
}

interface Style {
  name: string;
  type: string;
  basedOn?: string;
  run: RunProps;
  numPr: NumPr;
  outline?: number;
}

interface Level {
  start: number;
  format: string;
  text: string;
  legal: boolean;
  /** 番号の後ろ（tab・space・nothing） */
  suffix: string;
  font?: string;
}

interface Num {
  abstractId: string;
  /** 段階ごとの開始番号の上書き（w:startOverride） */
  starts: Map<number, number>;
  /** 段階ごとの定義の上書き（w:lvlOverride/w:lvl） */
  levels: Map<number, Level>;
}

function readLevel(lvl: Element): Level {
  let numFmt = wChild(lvl, "numFmt");
  // 新しい書式（custom など）は mc:AlternateContent の中にあり、mc:Fallback に古い書式がある
  if (!numFmt) {
    const alt = [...lvl.children].find(isAlternate);
    const fallback = alt && [...alt.children].find((c) => c.localName === "Fallback");
    numFmt = fallback ? wChild(fallback, "numFmt") : null;
  }
  return {
    start: Number(wVal(wChild(lvl, "start")) ?? 1) || 0,
    format: wVal(numFmt) ?? "decimal",
    text: wVal(wChild(lvl, "lvlText")) ?? "",
    legal: onOff(wChild(lvl, "isLgl")) ?? false,
    suffix: wVal(wChild(lvl, "suff")) ?? "tab",
    font: readRunProps(wChild(lvl, "rPr")).font,
  };
}

/** 段落を組み立てる間の状態 */
interface InlineContext {
  /** 文字を入れる先（リンク・ルビの中に入ると積む） */
  stack: Element[];
  /** 段落の後ろに置くもの（テキストボックス） */
  after: Element[];
  /** 段落の書式（文字の書式の元） */
  paraRun: RunProps;
  /** 改ページ。before は段落の文字より前にあった */
  pageBreak?: "before" | "after";
  /** 同じ書式の文字をまとめる（前の書式と入れ物） */
  last?: { key: string; outer: Element; inner: Element };
  /** 組み立てている脚注（w:footnoteRef の番号に使う） */
  note?: { kind: NoteKind; id: string; label: string };
}

type NoteKind = "footnote" | "endnote";

/** フィールド（目次・ページ番号・ハイパーリンクなど）。instr の間はコードなので表示しない */
interface Field {
  mode: "instr" | "result";
  instr: string;
  link?: Element;
}

const HEADING = /^heading ([1-9])$/i;

class Converter {
  private readonly styles = new Map<string, Style>();
  private defaultParaStyle?: string;
  private docDefaults: RunProps = {};
  private readonly nums = new Map<string, Num>();
  private readonly abstracts = new Map<string, { levels: Map<number, Level>; styleLink?: string }>();
  /** 段落番号の今の番号（番号の組ごと。段階ごとの番号） */
  private readonly counters = new Map<string, number[]>();
  private readonly fields: Field[] = [];
  /** 今組み立てている部品の関係（画像・リンク） */
  private rels = new Map<string, Relationship>();
  private readonly imageUrls = new Map<string, string>();
  private readonly usedIds = new Set<string>();
  private readonly noteFormats: Record<NoteKind, string> = { footnote: "decimal", endnote: "lowerRoman" };
  /** 本文から参照した脚注（参照した順） */
  private readonly notes: Record<NoteKind, { id: string; label: string }[]> = { footnote: [], endnote: [] };

  constructor(private readonly pkg: Package) {}

  convert(): DocxView {
    const root = this.pkg.rels("");
    const main = [...root.values()].find((r) => r.type.endsWith("/officeDocument") && !r.external)?.target ?? "word/document.xml";
    const doc = this.pkg.xml(main);
    const body = doc && descendants(doc.documentElement, "body", W_NS)[0];
    if (!body) throw new DocxReadError("broken");
    const rels = this.pkg.rels(main);
    const partOf = (suffix: string) => [...rels.values()].find((r) => r.type.endsWith(suffix) && !r.external)?.target;
    this.readStyles(partOf("/styles"));
    this.readNumbering(partOf("/numbering"));
    const settings = this.readSettings(partOf("/settings"));

    const article = document.createElement("div");
    this.rels = rels;
    this.blocks(body, article);
    // 脚注・文末脚注は本文の最後に置く（mojilytics の「本文」でも数える。viewer-spec 4.7）
    this.appendNotes(article, "footnote", partOf("/footnotes"), "脚注");
    this.appendNotes(article, "endnote", partOf("/endnotes"), "文末脚注");
    const margins = this.margins(body, rels, settings.evenAndOdd);
    return { html: article.innerHTML, text: plainText(article), margins, imageUrls: [...this.imageUrls.values()] };
  }

  // ---- スタイル・段落番号・設定 ----

  private readStyles(path: string | undefined) {
    const doc = path ? this.pkg.xml(path) : null;
    if (!doc) return;
    const defaults = descendants(doc.documentElement, "rPrDefault", W_NS)[0];
    this.docDefaults = readRunProps(wChild(defaults, "rPr"));
    for (const s of descendants(doc.documentElement, "style", W_NS)) {
      const id = wAttr(s, "styleId");
      if (!id) continue;
      const type = wAttr(s, "type") ?? "paragraph";
      const pPr = wChild(s, "pPr");
      const outline = wVal(wChild(pPr, "outlineLvl"));
      this.styles.set(id, {
        name: wVal(wChild(s, "name")) ?? "",
        type,
        ...(wVal(wChild(s, "basedOn")) && { basedOn: wVal(wChild(s, "basedOn"))! }),
        run: readRunProps(wChild(s, "rPr")),
        numPr: readNumPr(pPr),
        ...(outline !== null && { outline: Number(outline) }),
      });
      if (type === "paragraph" && isTrue(wAttr(s, "default"))) this.defaultParaStyle ??= id;
    }
  }

  /** スタイルを basedOn をたどって並べる（元から順に。循環を防ぐ） */
  private styleChain(id: string | undefined): Style[] {
    const chain: Style[] = [];
    const seen = new Set<string>();
    while (id && !seen.has(id) && chain.length < 20) {
      seen.add(id);
      const style = this.styles.get(id);
      if (!style) break;
      chain.unshift(style);
      id = style.basedOn;
    }
    return chain;
  }

  private readNumbering(path: string | undefined) {
    const doc = path ? this.pkg.xml(path) : null;
    if (!doc) return;
    for (const a of descendants(doc.documentElement, "abstractNum", W_NS)) {
      const id = wAttr(a, "abstractNumId");
      if (id === null) continue;
      const levels = new Map<number, Level>();
      for (const lvl of wChildren(a, "lvl")) levels.set(Number(wAttr(lvl, "ilvl") ?? 0), readLevel(lvl));
      const styleLink = wVal(wChild(a, "numStyleLink"));
      this.abstracts.set(id, { levels, ...(styleLink && { styleLink }) });
    }
    for (const n of descendants(doc.documentElement, "num", W_NS)) {
      const id = wAttr(n, "numId");
      const abstractId = wVal(wChild(n, "abstractNumId"));
      if (id === null || abstractId === null) continue;
      const starts = new Map<number, number>();
      const levels = new Map<number, Level>();
      for (const o of wChildren(n, "lvlOverride")) {
        const ilvl = Number(wAttr(o, "ilvl") ?? 0);
        const start = wVal(wChild(o, "startOverride"));
        if (start !== null) starts.set(ilvl, Number(start) || 0);
        const lvl = wChild(o, "lvl");
        if (lvl) levels.set(ilvl, readLevel(lvl));
      }
      this.nums.set(id, { abstractId, starts, levels });
    }
  }

  private readSettings(path: string | undefined): { evenAndOdd: boolean } {
    const doc = path ? this.pkg.xml(path) : null;
    if (!doc) return { evenAndOdd: false };
    const root = doc.documentElement;
    for (const kind of ["footnote", "endnote"] as const) {
      const fmt = wVal(wChild(wChild(root, `${kind}Pr`), "numFmt"));
      if (fmt) this.noteFormats[kind] = fmt;
    }
    return { evenAndOdd: onOff(wChild(root, "evenAndOddHeaders")) ?? false };
  }

  /** 番号の組の段階の定義（numStyleLink はスタイルの番号の組をたどる） */
  private levelsOf(abstractId: string, depth = 0): Map<number, Level> {
    const a = this.abstracts.get(abstractId);
    if (!a) return new Map();
    if (a.styleLink && depth < 5) {
      const numId = this.styleChain(a.styleLink).reduce<string | undefined>((id, s) => s.numPr.numId ?? id, undefined);
      const linked = numId && this.nums.get(numId);
      if (linked && linked.abstractId !== abstractId) return this.levelsOf(linked.abstractId, depth + 1);
    }
    return a.levels;
  }

  /**
   * 段落番号の文字列（番号の後ろの空白を含む）。番号を進める。番号は同じ番号の組（abstractNum）を使う段落で続く
   * （Word と同じ。開始番号を上書きした num は別に数える）
   */
  private listLabel(numId: string, ilvl: number): string | null {
    const num = this.nums.get(numId);
    if (!num) return null;
    const levels = this.levelsOf(num.abstractId);
    const levelOf = (i: number) => num.levels.get(i) ?? levels.get(i);
    const level = levelOf(ilvl);
    if (!level) return null;
    const startOf = (i: number) => num.starts.get(i) ?? levelOf(i)?.start ?? 1;
    const key = num.starts.size ? `n${numId}` : `a${num.abstractId}`;
    const counters = this.counters.get(key) ?? [];
    counters[ilvl] = counters[ilvl] === undefined ? startOf(ilvl) : counters[ilvl]! + 1;
    counters.length = ilvl + 1;
    this.counters.set(key, counters);
    if (level.format === "none" && !/%[1-9]/.test(level.text)) return level.text ? level.text + this.suffix(level) : null;
    const label =
      level.format === "bullet"
        ? bulletText(level.text, level.font)
        : symbolText(
            numberLabel(
              level.text,
              counters.map((c, i) => c ?? startOf(i)),
              counters.map((_, i) => levelOf(i)?.format ?? "decimal"),
              level.legal,
            ),
            isSymbolFont(level.font) ? level.font : undefined,
          );
    return label ? label + this.suffix(level) : null;
  }

  private suffix = (level: Level) => (level.suffix === "nothing" ? "" : level.suffix === "space" ? " " : "　");

  // ---- 段落の書式 ----

  private paraInfo(pPr: Element | null) {
    const styleId = wVal(wChild(pPr, "pStyle")) ?? this.defaultParaStyle;
    const chain = this.styleChain(styleId);
    const run: RunProps = { ...this.docDefaults };
    let numPr: NumPr = {};
    let outline: number | undefined;
    for (const s of chain) {
      Object.assign(run, s.run);
      numPr = { ...numPr, ...s.numPr };
      if (s.outline !== undefined) outline = s.outline;
    }
    const direct = readNumPr(pPr);
    numPr = { ...numPr, ...direct };
    const directOutline = wVal(wChild(pPr, "outlineLvl"));
    if (directOutline !== null) outline = Number(directOutline);
    // 見出し: スタイルの名前（heading 1〜9・Title。日本語の Word でも名前は英語）か、アウトラインのレベル
    let heading: number | undefined;
    const named = chain.at(-1)?.name ?? "";
    const m = HEADING.exec(named);
    if (m) heading = Math.min(Number(m[1]), 6);
    else if (named.toLowerCase() === "title") heading = 1;
    else if (outline !== undefined && outline >= 0 && outline < 9) heading = Math.min(outline + 1, 6);
    return { run, numPr, heading };
  }

  private runProps(r: Element, paraRun: RunProps): RunProps {
    const rPr = wChild(r, "rPr");
    const props: RunProps = { ...paraRun };
    const charStyle = wVal(wChild(rPr, "rStyle"));
    for (const s of this.styleChain(charStyle ?? undefined)) Object.assign(props, s.run);
    return Object.assign(props, readRunProps(rPr));
  }

  // ---- ブロック ----

  /** ブロックの要素（段落・表）を組み立てて out に足す */
  blocks(container: Element, out: Element) {
    for (const child of container.children) {
      if (isW(child, "p")) this.paragraph(child, out);
      else if (isW(child, "tbl")) this.table(child, out);
      else if (isW(child, "sdt")) {
        const content = wChild(child, "sdtContent");
        if (content) this.blocks(content, out);
      } else if (isW(child, "customXml") || isW(child, "ins") || isW(child, "moveTo") || isW(child, "smartTag")) this.blocks(child, out);
      else if (isW(child, "bookmarkStart")) this.bookmark(child, out);
      else if (isAlternate(child)) {
        const chosen = alternate(child);
        if (chosen) this.blocks(chosen, out);
      }
    }
  }

  private paragraph(p: Element, out: Element) {
    const pPr = wChild(p, "pPr");
    const info = this.paraInfo(pPr);
    const el = document.createElement(info.heading ? `h${info.heading}` : "p");
    const ctx: InlineContext = { stack: [el], after: [], paraRun: info.run, ...(this.currentNote && { note: this.currentNote }) };
    // 段落番号・箇条書きの記号は本文の文字として置く（viewer-spec 4.7）。隠し文字の段落には付けない
    const { numId, ilvl = 0 } = info.numPr;
    const hidden = info.run.vanish && !this.hasVisibleText(p, info.run);
    if (numId && numId !== "0" && !hidden) {
      const label = this.listLabel(numId, ilvl);
      if (label) {
        const span = document.createElement("span");
        span.className = "docx-num";
        span.textContent = label;
        el.append(span);
      }
      el.classList.add("docx-list");
      if (ilvl > 0) el.dataset.level = String(Math.min(ilvl, 8));
    }
    const before = onOff(wChild(pPr, "pageBreakBefore"));
    this.inline(p, ctx);
    if (before || ctx.pageBreak === "before") out.append(pageBreak());
    if (hasContent(el)) out.append(el);
    out.append(...ctx.after);
    if (ctx.pageBreak === "after") out.append(pageBreak());
  }

  /** 段落に表示する文字があるか（段落の書式が隠し文字でも、文字の書式で表示に戻すことがある） */
  private hasVisibleText(p: Element, paraRun: RunProps): boolean {
    return descendants(p, "r", W_NS).some((r) => !this.runProps(r, paraRun).vanish && descendants(r, "t", W_NS).some((t) => t.textContent));
  }

  private table(tbl: Element, out: Element) {
    const table = document.createElement("table");
    table.className = "docx-table";
    const tbody = document.createElement("tbody");
    table.append(tbody);
    /** 縦に結合しているセル（列の位置 → 結合の始まりのセル） */
    const merges = new Map<number, HTMLTableCellElement>();
    for (const tr of flatten(tbl, "tr")) {
      const row = document.createElement("tr");
      let col = Number(wVal(wChild(wChild(tr, "trPr"), "gridBefore")) ?? 0) || 0;
      for (const tc of flatten(tr, "tc")) {
        const tcPr = wChild(tc, "tcPr");
        const span = Math.max(1, Number(wVal(wChild(tcPr, "gridSpan")) ?? 1) || 1);
        const vMerge = wChild(tcPr, "vMerge");
        const restart = vMerge && wVal(vMerge) === "restart";
        if (vMerge && !restart && merges.has(col)) {
          merges.get(col)!.rowSpan += 1;
          col += span;
          continue;
        }
        const td = document.createElement("td");
        if (span > 1) td.colSpan = span;
        this.blocks(tc, td);
        row.append(td);
        if (restart) merges.set(col, td);
        else merges.delete(col);
        col += span;
      }
      tbody.append(row);
    }
    out.append(table);
  }

  /** ブックマーク（目次などのページの中へのリンクの行き先）。id は Markdown と同じく接頭辞を付ける（links.ts） */
  private bookmark(el: Element, out: Element) {
    const name = wAttr(el, "name");
    if (!name || name === "_GoBack") return;
    const id = MD_ID_PREFIX + name;
    if (this.usedIds.has(id)) return;
    this.usedIds.add(id);
    const anchor = document.createElement("span");
    anchor.id = id;
    out.append(anchor);
  }

  // ---- 段落の中 ----

  private top = (ctx: InlineContext) => ctx.stack.at(-1)!;

  private inline(container: Element, ctx: InlineContext) {
    for (const child of container.children) {
      if (isW(child, "r")) this.run(child, ctx);
      else if (isW(child, "hyperlink")) this.hyperlink(child, ctx);
      else if (isW(child, "fldSimple")) {
        const link = this.fieldLink(wAttr(child, "instr") ?? "");
        if (link) this.withContainer(ctx, link, () => this.inline(child, ctx));
        else this.inline(child, ctx);
      } else if (isW(child, "sdt")) {
        const content = wChild(child, "sdtContent");
        if (content) this.inline(content, ctx);
      } else if (["ins", "moveTo", "smartTag", "customXml", "dir", "bdo"].some((n) => isW(child, n))) this.inline(child, ctx);
      else if (isW(child, "bookmarkStart")) this.bookmark(child, this.top(ctx));
      else if (M_NS.has(child.namespaceURI ?? "") && (child.localName === "oMath" || child.localName === "oMathPara")) this.math(child, ctx);
      else if (isAlternate(child)) {
        const chosen = alternate(child);
        if (chosen) this.inline(chosen, ctx);
      }
    }
  }

  /** 要素（リンク・ルビ）を今の入れ物に足し、その中に組み立てる */
  private withContainer(ctx: InlineContext, el: Element, build: () => void) {
    this.top(ctx).append(el);
    ctx.stack.push(el);
    ctx.last = undefined;
    try {
      build();
    } finally {
      ctx.stack.splice(ctx.stack.lastIndexOf(el), 1);
      ctx.last = undefined;
    }
  }

  private hyperlink(el: Element, ctx: InlineContext) {
    const id = rAttr(el, "id");
    const anchor = wAttr(el, "anchor");
    const rel = id ? this.rels.get(id) : undefined;
    this.withContainer(ctx, this.linkElement(rel?.external ? rel.target : undefined, anchor ?? undefined), () => this.inline(el, ctx));
  }

  /** リンクの要素。Web のページは新しいタブ、ブックマークはページの中の移動、ほかのファイルはリンクにしない */
  private linkElement(url: string | undefined, anchor: string | undefined): Element {
    const a = document.createElement("a");
    if (url && OPENABLE_URL.test(url.trim())) {
      a.href = url.trim() + (anchor ? `#${anchor}` : "");
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    } else if (!url && anchor) {
      a.setAttribute("href", `#${anchor}`);
    } else {
      const span = document.createElement("span");
      span.className = "link-unavailable";
      span.title = DOCX_LINK_NOTE;
      return span;
    }
    return a;
  }

  /** HYPERLINK のフィールドのリンク（ほかのフィールドなら null） */
  private fieldLink(instr: string): Element | null {
    const m = /^\s*HYPERLINK\b(.*)$/i.exec(instr);
    if (!m) return null;
    const args = m[1]!;
    const anchor = /\\l\s+"([^"]*)"/i.exec(args)?.[1];
    const url = /^\s*"([^"]*)"/.exec(args)?.[1] ?? /^\s*([^\s\\"]+)/.exec(args)?.[1];
    return this.linkElement(url, anchor);
  }

  private run(r: Element, ctx: InlineContext) {
    const props = this.runProps(r, ctx.paraRun);
    for (const child of r.children) {
      if (isW(child, "fldChar")) {
        this.fieldChar(child, ctx);
        continue;
      }
      if (isW(child, "instrText")) {
        const field = this.fields.at(-1);
        if (field?.mode === "instr") field.instr += child.textContent ?? "";
        continue;
      }
      // フィールドのコード（目次・ページ番号などの命令）と隠し文字は表示しない
      if (this.fields.some((f) => f.mode === "instr") || props.vanish) continue;
      this.runContent(child, props, ctx);
    }
  }

  private runContent(child: Element, props: RunProps, ctx: InlineContext) {
    if (isAlternate(child)) {
      const chosen = alternate(child);
      if (chosen) for (const c of chosen.children) this.runContent(c, props, ctx);
      return;
    }
    if (!W_NS.has(child.namespaceURI ?? "")) return;
    switch (child.localName) {
      case "t":
        this.text(child.textContent ?? "", props, ctx);
        break;
      case "tab":
      case "ptab": {
        const tab = document.createElement("span");
        tab.className = "docx-tab";
        tab.textContent = "\t";
        this.textTarget(props, ctx).append(tab);
        break;
      }
      case "br":
      case "cr":
        if (wAttr(child, "type") === "page") ctx.pageBreak = hasContent(ctx.stack[0]!) ? "after" : "before";
        else if (wAttr(child, "type") !== "column") this.top(ctx).append(document.createElement("br"));
        ctx.last = undefined;
        break;
      case "noBreakHyphen":
        this.text("-", props, ctx);
        break;
      case "sym": {
        const code = parseInt(wAttr(child, "char") ?? "", 16);
        if (Number.isFinite(code)) this.text(symbolText(String.fromCharCode(code), wAttr(child, "font") ?? undefined), props, ctx);
        break;
      }
      case "drawing":
        this.drawing(child, ctx);
        break;
      case "pict":
      case "object":
        this.vml(child, ctx);
        break;
      case "footnoteReference":
      case "endnoteReference":
        this.noteReference(child.localName === "footnoteReference" ? "footnote" : "endnote", child, props, ctx);
        break;
      case "footnoteRef":
      case "endnoteRef":
        // 独自の記号の注は、記号の文字が注の中にある
        if (ctx.note?.label) {
          const a = document.createElement("a");
          a.setAttribute("href", `#${ctx.note.kind}-ref-${ctx.note.id}`);
          a.textContent = ctx.note.label;
          const sup = document.createElement("sup");
          sup.append(a);
          this.top(ctx).append(sup);
          ctx.last = undefined;
        }
        break;
      case "ruby":
        this.ruby(child, ctx);
        break;
    }
  }

  /** 文字を足す（記号フォントの字は普通の字にする） */
  private text(text: string, props: RunProps, ctx: InlineContext) {
    if (!text) return;
    const shown = isSymbolFont(props.font) || /[-]/.test(text) ? symbolText(text, props.font) : text;
    this.textTarget(props, ctx).append(shown);
  }

  /** 書式（太字・斜体・下線・取り消し線・上付き・下付き）の入れ物。前の文字と同じ書式なら、同じ入れ物に足す */
  private textTarget(props: RunProps, ctx: InlineContext): Element {
    const tags = [
      props.b && "b",
      props.i && "i",
      props.u && "u",
      props.s && "s",
      props.vert === "sup" ? "sup" : props.vert === "sub" ? "sub" : "",
    ].filter((t): t is string => !!t);
    const container = this.top(ctx);
    if (!tags.length) {
      ctx.last = undefined;
      return container;
    }
    const key = tags.join(" ");
    if (ctx.last?.key === key && container.lastChild === ctx.last.outer) return ctx.last.inner;
    const outer = document.createElement(tags[0]!);
    let inner: Element = outer;
    for (const tag of tags.slice(1)) {
      const el = document.createElement(tag);
      inner.append(el);
      inner = el;
    }
    container.append(outer);
    ctx.last = { key, outer, inner };
    return inner;
  }

  private fieldChar(el: Element, ctx: InlineContext) {
    const type = wAttr(el, "fldCharType");
    if (type === "begin") this.fields.push({ mode: "instr", instr: "" });
    else if (type === "separate") {
      const field = this.fields.at(-1);
      if (!field || field.mode !== "instr") return;
      field.mode = "result";
      const link = this.fieldLink(field.instr);
      if (link) {
        this.top(ctx).append(link);
        ctx.stack.push(link);
        ctx.last = undefined;
        field.link = link;
      }
    } else if (type === "end") {
      const field = this.fields.pop();
      if (field?.link) {
        const i = ctx.stack.lastIndexOf(field.link);
        if (i > 0) ctx.stack.splice(i, 1);
        ctx.last = undefined;
      }
    }
  }

  private ruby(el: Element, ctx: InlineContext) {
    const base = wChild(el, "rubyBase");
    const rt = wChild(el, "rt");
    if (!base) return;
    const ruby = document.createElement("ruby");
    this.withContainer(ctx, ruby, () => {
      this.inline(base, ctx);
      if (rt) {
        const rtEl = document.createElement("rt");
        this.withContainer(ctx, rtEl, () => this.inline(rt, ctx));
      }
    });
  }

  private math(el: Element, ctx: InlineContext) {
    const text = descendants(el, "t", M_NS)
      .map((t) => t.textContent ?? "")
      .join("");
    if (!text) return;
    const span = document.createElement("span");
    span.className = "docx-math";
    span.textContent = text;
    this.top(ctx).append(span);
    ctx.last = undefined;
  }

  /** 図（DrawingML）。画像は段落の中に、テキストボックスは段落の後ろに置く。入れ子のテキストボックスの中のものは、そちらで組み立てる */
  private drawing(el: Element, ctx: InlineContext) {
    const outside = (d: Element) => {
      for (let p = d.parentElement; p && p !== el; p = p.parentElement) if (p.localName === "txbxContent") return false;
      return true;
    };
    const docPr = descendants(el, "docPr")[0];
    const alt = docPr?.getAttribute("descr") || docPr?.getAttribute("title") || "";
    for (const blip of descendants(el, "blip").filter(outside)) {
      const embed = rAttr(blip, "embed");
      this.image(embed, alt, ctx);
    }
    if (descendants(el, "chart").some(outside) || descendants(el, "relIds").some(outside)) this.placeholder("［図表］", ctx);
    for (const box of descendants(el, "txbxContent", W_NS).filter(outside)) this.textbox(box, ctx);
  }

  /** 古い形の図（VML。w:pict・w:object） */
  private vml(el: Element, ctx: InlineContext) {
    const outside = (d: Element) => {
      for (let p = d.parentElement; p && p !== el; p = p.parentElement) if (p.localName === "txbxContent") return false;
      return true;
    };
    for (const data of descendants(el, "imagedata").filter(outside)) {
      const shape = data.parentElement;
      this.image(rAttr(data, "id"), shape?.getAttribute("alt") || data.getAttributeNS("urn:schemas-microsoft-com:office:office", "title") || "", ctx);
    }
    for (const box of descendants(el, "txbxContent", W_NS).filter(outside)) this.textbox(box, ctx);
  }

  private textbox(box: Element, ctx: InlineContext) {
    const div = document.createElement("div");
    div.className = "docx-textbox";
    this.blocks(box, div);
    if (hasContent(div)) ctx.after.push(div);
  }

  private image(id: string | null, alt: string, ctx: InlineContext) {
    const rel = id ? this.rels.get(id) : undefined;
    const type = rel && !rel.external ? IMAGE_TYPES[rel.target.slice(rel.target.lastIndexOf(".") + 1).toLowerCase()] : undefined;
    const bytes = type ? this.pkg.get(rel!.target) : undefined;
    if (!type || !bytes) {
      this.placeholder(alt ? `［画像: ${alt}］` : "［画像］", ctx);
      return;
    }
    let url = this.imageUrls.get(rel!.target);
    if (!url) {
      url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
      this.imageUrls.set(rel!.target, url);
    }
    const img = document.createElement("img");
    img.src = url;
    img.alt = alt;
    this.top(ctx).append(img);
    ctx.last = undefined;
  }

  /** 表示しない図の代わり（数えない） */
  private placeholder(text: string, ctx: InlineContext) {
    const span = document.createElement("span");
    span.className = "image-skipped";
    span.setAttribute("data-mojilytics-ui", "");
    span.textContent = text;
    this.top(ctx).append(span);
    ctx.last = undefined;
  }

  // ---- 脚注 ----

  private currentNote?: { kind: NoteKind; id: string; label: string };

  private noteReference(kind: NoteKind, el: Element, props: RunProps, ctx: InlineContext) {
    const id = wAttr(el, "id");
    if (id === null) return;
    const list = this.notes[kind];
    let note = list.find((n) => n.id === id);
    if (!note) {
      // 独自の記号（customMarkFollows）は、後ろの文字が記号なので番号を付けない
      const custom = isTrue(wAttr(el, "customMarkFollows"));
      note = { id, label: custom ? "" : formatNumber(list.filter((n) => n.label).length + 1, this.noteFormats[kind]) };
      list.push(note);
    }
    // 独自の記号（customMarkFollows）の参照は、後ろの文字が記号なので、番号を置かない
    if (!note.label) return;
    const a = document.createElement("a");
    a.setAttribute("href", `#${kind}-${id}`);
    if (!this.usedIds.has(`${MD_ID_PREFIX}${kind}-ref-${id}`)) {
      a.id = `${MD_ID_PREFIX}${kind}-ref-${id}`;
      this.usedIds.add(a.id);
    }
    a.textContent = note.label;
    if (props.vert === "sup" || props.vert === undefined) {
      const sup = document.createElement("sup");
      sup.append(a);
      this.top(ctx).append(sup);
    } else this.top(ctx).append(a);
    ctx.last = undefined;
  }

  private appendNotes(article: Element, kind: NoteKind, path: string | undefined, title: string) {
    const list = this.notes[kind];
    const doc = path && list.length ? this.pkg.xml(path) : null;
    if (!doc) return;
    const byId = new Map(descendants(doc.documentElement, kind, W_NS).map((n) => [wAttr(n, "id") ?? "", n]));
    const section = document.createElement("section");
    section.className = "docx-notes";
    const h = document.createElement("h2");
    h.setAttribute("data-mojilytics-ui", "");
    h.textContent = title;
    section.append(h);
    const saved = this.rels;
    this.rels = this.pkg.rels(path!);
    for (const note of list) {
      const el = byId.get(note.id);
      if (!el) continue;
      const div = document.createElement("div");
      div.className = "docx-note";
      div.id = `${MD_ID_PREFIX}${kind}-${note.id}`;
      this.currentNote = { kind, id: note.id, label: note.label };
      this.blocks(el, div);
      this.currentNote = undefined;
      section.append(div);
    }
    this.rels = saved;
    if (section.children.length > 1) article.append(section);
  }

  // ---- ヘッダー・フッター ----

  /**
   * ヘッダー・フッター。セクションごとの設定（w:sectPr）を順に見て、種類ごと（1 ページ目・偶数ページ・ほか）に 1 つずつ組み立てる。
   * 1 ページ目のものは w:titlePg が、偶数ページのものは「奇数・偶数ページ別指定」があるときだけ使われる。同じ中身は 1 つにまとめる
   */
  private margins(body: Element, rels: Map<string, Relationship>, evenAndOdd: boolean): DocxMargin[] {
    const sections = [...descendants(body, "sectPr", W_NS)];
    const out: DocxMargin[] = [];
    const seen = new Set<string>();
    const typeLabel: Record<string, string> = { first: "（1 ページ目）", even: "（偶数ページ）", default: "" };
    for (const kind of ["header", "footer"] as const) {
      for (const sect of sections) {
        const titlePg = onOff(wChild(sect, "titlePg")) ?? false;
        for (const ref of wChildren(sect, `${kind}Reference`)) {
          const type = wAttr(ref, "type") ?? "default";
          if ((type === "first" && !titlePg) || (type === "even" && !evenAndOdd)) continue;
          const rel = rels.get(rAttr(ref, "id") ?? "");
          if (!rel || rel.external || seen.has(rel.target)) continue;
          seen.add(rel.target);
          const doc = this.pkg.xml(rel.target);
          if (!doc) continue;
          const div = document.createElement("div");
          const saved = this.rels;
          this.rels = this.pkg.rels(rel.target);
          this.blocks(doc.documentElement, div);
          this.rels = saved;
          const text = plainText(div).trim();
          if (!hasContent(div) || seen.has(`${kind}:${text}`)) continue;
          seen.add(`${kind}:${text}`);
          out.push({ label: (kind === "header" ? "ヘッダー" : "フッター") + (typeLabel[type] ?? ""), html: div.innerHTML });
        }
      }
    }
    return out;
  }
}

/** 表の行・セル（w:sdt・w:customXml の中のものも） */
function flatten(el: Element, name: string): Element[] {
  const out: Element[] = [];
  for (const child of el.children) {
    if (isW(child, name)) out.push(child);
    else if (isW(child, "sdt")) {
      const content = wChild(child, "sdtContent");
      if (content) out.push(...flatten(content, name));
    } else if (isW(child, "customXml")) out.push(...flatten(child, name));
  }
  return out;
}

/** 文字・画像・行き先（id）のどれかがあるか（空の段落は置かない） */
function hasContent(el: Element): boolean {
  return !!(el.textContent?.trim() || el.querySelector("img, [id], .image-skipped") || el.id);
}

/** 改ページの区切り（文字はない） */
function pageBreak(): Element {
  const hr = document.createElement("hr");
  hr.className = "docx-page-break";
  hr.setAttribute("data-mojilytics-ui", "");
  return hr;
}

const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "DIV", "SECTION", "TABLE", "TBODY"]);

/**
 * 「文字だけ」の表示の文字。段落は改行で、表のセルはタブでつなぐ。ビューアーの表示（data-mojilytics-ui）とルビ（rt）は入れない。
 * 文字は配列に集めてから 1 回でつなぐ（つないだ文字列の末尾を毎回見ると、大きな文書で遅くなる）
 */
export function plainText(root: Element): string {
  let parts: string[] = [];
  /** 最後に足した文字が改行か（何も足していなければ true） */
  let atLineStart = true;
  const push = (s: string) => {
    if (!s) return;
    parts.push(s);
    atLineStart = s.endsWith("\n");
  };
  const newline = () => {
    if (!atLineStart) push("\n");
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      push((node as Text).data);
      return;
    }
    if (!(node instanceof Element) || node.hasAttribute("data-mojilytics-ui") || node.tagName === "RT") return;
    if (node.tagName === "BR") {
      push("\n");
      return;
    }
    if (node.tagName === "TR") {
      newline();
      const cells = [...node.children].map((cell) => {
        const saved = parts;
        parts = [];
        cell.childNodes.forEach(walk);
        const text = parts.join("").trim().replace(/\n+/g, " ");
        parts = saved;
        return text;
      });
      push(cells.join("\t"));
      newline();
      return;
    }
    const block = BLOCK_TAGS.has(node.tagName);
    if (block) newline();
    node.childNodes.forEach(walk);
    if (block) newline();
  };
  walk(root);
  return parts.join("").replace(/\n{2,}/g, "\n").trim();
}

/** Word の文書を読み、表示する HTML にする。読めなければ DocxReadError */
export function readDocx(bytes: Uint8Array): DocxView {
  return new Converter(unzip(bytes)).convert();
}
