// PDF の字の書体の見分け（spec 3.6 の「書体」。2.2.0 から。ファイルビューアーだけが使う）。太字・斜体・下線・大きさと、
// 明朝・ゴシック・等幅の別を、断片ごと（行の一部だけのときは字ごと）に付ける。字の形（埋め込まれたフォント）は使わない。
// pdf.js にも拡張機能の API にも依存しない純粋な関数にする（src/core/pdf-text.ts が使う）。
//
// - 太字: フォントの名前（Bold・W6 など）。名前で分からない太字（文字を縁取りして太く見せたもの。Word の明朝の太字）は、
//   描いた文字の並び（strokes）と断片の字の並びを先頭から突き合わせて見つける
// - 斜体: フォントの名前（Italic・Oblique）と、斜めに傾けた字
// - 下線: 字の基準線のすぐ下の横線で、両端が字の範囲の中にあり、縦の線に接していないもの（表の罫線ではない）
// - 明朝・ゴシック・等幅: フォントの名前。分からなければ pdf.js の書体の種類（ただし等幅は名前で分かるときだけ）
// - リンク: PDF の Link の注釈の範囲に入る字（spec 3.6 の「リンク」。書体と同じく字ごとに引き継ぐ）

import type { PdfFontFamily, PdfLink, PdfPageText, PdfRule, PdfTextItem, PdfTextStyle } from "./pdf-text";

/** 太字のフォントの名前（太さの名前・ヒラギノなどの W6〜W12）。HG の UB・E（HGSoeiKakugothicUB・HGPGothicE）は大文字で見る */
const BOLD_NAME = /bold|black|heavy|semi-?bold|demi-?bold|extra-?bold|ultra-?bold|(?:^|[^a-z])W(?:[6-9]|1[0-2])(?![0-9])/i;
const BOLD_SUFFIX = /(?:UB|GothicE)$/;
/** 斜体のフォントの名前 */
const ITALIC_NAME = /italic|oblique|kursiv/i;
/** 書体の種類のフォントの名前。等幅・「Sans」・明朝・ゴシックの順に見る（Microsoft Sans Serif は Serif を含むがゴシック） */
const MONOSPACE_NAME = /courier|mono|consolas|menlo|inconsolata|lucida-?console|source-?code|fira-?code/i;
const SANS_NAME = /sans/i;
const SERIF_NAME = /mincho|minchou|hiramin|kozmin|yumin|ming|song|serif|times|century|georgia|garamond|cambria|palatino|bookman|ryumin|batang|myeongjo|baskerville|bodoni|didot|caslon|kyokasho|kaisho/i;
const GOTHIC_NAME = /gothic|goth|kaku|kozgo|shingo|midashigo|futogo|meiryo|arial|helvetica|verdana|tahoma|segoe|calibri|candara|corbel|frutiger|univers|futura|maru|jun|yugo|hiragino|osaka|dotum|gulim|malgun|biz-?ud/i;

/** 下線とみなす、字の基準線から下の線までの間（字の大きさに対する比） */
const UNDERLINE_BELOW = 0.35;
/** 下線の両端が字の範囲からはみ出してよい幅（字の大きさに対する比） */
const UNDERLINE_OVERHANG = 0.5;
/** 下線とみなす線の長さの下限（字の大きさに対する比。記号の短い線を外す） */
const UNDERLINE_MIN_LENGTH = 0.9;
/** 線が接しているとみなす隙間（pt） */
const TOUCH = 2;
/** これより罫線が多いページでは下線を探さない（表の見分けと同じ上限） */
const MAX_RULES = 5000;
/** 突き合わせで、合わない字を探す先の数 */
const LOOKAHEAD = 20;
/** 突き合わせで、合わない字がこの割合を超えたら、そのページの縁取りの太字は見ない */
const MAX_MISMATCH = 0.1;
/** リンクの範囲からはみ出してよい幅（pt） */
const LINK_SLACK = 1;
/** 字の高さのうち、リンクの範囲に入るかを見る所（基準線からの高さの比。字の中ほど） */
const LINK_PROBE = 0.35;

/** フォントの名前（subset の印 ABCDEF+ を除いたもの）から、太字・斜体・書体の種類 */
export function fontStyle(name: string | undefined, fallback?: string): { bold: boolean; italic: boolean; family?: PdfFontFamily } {
  const base = (name ?? "").replace(/^[A-Z]{6}\+/, "");
  return { bold: BOLD_NAME.test(base) || BOLD_SUFFIX.test(base), italic: ITALIC_NAME.test(base), family: familyOf(base, fallback) };
}

function familyOf(name: string, fallback?: string): PdfFontFamily | undefined {
  if (MONOSPACE_NAME.test(name)) return "monospace";
  if (SANS_NAME.test(name)) return "sans-serif";
  if (SERIF_NAME.test(name)) return "serif";
  if (GOTHIC_NAME.test(name)) return "sans-serif";
  // pdf.js は字の幅の揃ったフォント（MS 明朝など）を等幅にするので、等幅は名前で分かるときだけにする
  return fallback === "serif" || fallback === "sans-serif" ? fallback : undefined;
}

/** 断片に書体を付けたもの（ページの断片を写す。元の断片は変えない） */
export function styledItems(page: PdfPageText): PdfTextItem[] {
  const interned = new Map<string, PdfTextStyle>();
  const linkIds = new Map<PdfLink, number>();
  const intern = (s: PdfTextStyle) => {
    if (s.link && !linkIds.has(s.link)) linkIds.set(s.link, linkIds.size);
    const key = `${s.size}|${+s.bold}|${+s.italic}|${+s.underline}|${s.family ?? ""}|${s.link ? linkIds.get(s.link) : ""}`;
    let found = interned.get(key);
    if (!found) interned.set(key, (found = s));
    return found;
  };
  const stroked = page.strokes?.length ? strokedUnits(page.items, page.strokes) : null;
  const underlined = page.rules?.length ? underlinedUnits(page.items, page.rules) : new Map<number, boolean[]>();
  const linked = page.links?.length ? linkedUnits(page.items, page.links) : new Map<number, (PdfLink | undefined)[]>();
  return page.items.map((it, i) => {
    const font = it.font ? page.fonts?.[it.font] : undefined;
    const f = fontStyle(font?.name, font?.family);
    // 縦書きの断片は、height が下へ伸びる長さで、字の大きさは width（pdf.js）
    const style = intern({ size: Math.round((it.vertical ? it.width : it.height) * 10) / 10, bold: f.bold, italic: f.italic || !!it.skewed, underline: false, family: f.family });
    const bold = stroked?.get(i);
    const under = underlined.get(i);
    const links = linked.get(i);
    if (!bold && !under && !links) return { ...it, style };
    const unitStyles = Array.from({ length: it.str.length }, (_, k) =>
      intern({ ...style, bold: style.bold || !!bold?.[k], underline: !!under?.[k], ...(links?.[k] && { link: links[k] }) }),
    );
    return { ...it, style, unitStyles };
  });
}

/**
 * 縁取りして太く見せた字（Tr 2・6）の、断片ごとの印（str の UTF-16 の単位ごと）。描いた文字の並びと断片の字の並びを、
 * 空白を除いて先頭から突き合わせる。合わない字は少し先まで探して合わせ直し、合わない字が多すぎれば null（見ない）
 */
function strokedUnits(items: PdfTextItem[], strokes: NonNullable<PdfPageText["strokes"]>): Map<number, boolean[]> | null {
  const drawn: { ch: string; stroked: boolean }[] = [];
  for (const s of strokes) for (const ch of s.text) if (!/\s/u.test(ch)) drawn.push({ ch, stroked: s.stroked });
  const chars: { ch: string; item: number; unit: number }[] = [];
  items.forEach((it, item) => {
    let unit = 0;
    for (const ch of it.str) {
      if (!/\s/u.test(ch)) chars.push({ ch, item, unit });
      unit += ch.length;
    }
  });
  const out = new Map<number, boolean[]>();
  let i = 0;
  let j = 0;
  let miss = 0;
  while (i < drawn.length && j < chars.length) {
    const a = drawn[i]!;
    const b = chars[j]!;
    if (a.ch === b.ch) {
      if (a.stroked) {
        let marks = out.get(b.item);
        if (!marks) out.set(b.item, (marks = Array.from({ length: items[b.item]!.str.length }, () => false)));
        for (let k = 0; k < b.ch.length; k++) marks[b.unit + k] = true;
      }
      i++;
      j++;
      continue;
    }
    miss++;
    const ahead = drawn.slice(i + 1, i + 1 + LOOKAHEAD).findIndex((d) => d.ch === b.ch);
    const behind = chars.slice(j + 1, j + 1 + LOOKAHEAD).findIndex((c) => c.ch === a.ch);
    if (ahead >= 0 && (behind < 0 || ahead <= behind)) i += ahead + 1;
    else if (behind >= 0) j += behind + 1;
    else {
      i++;
      j++;
    }
  }
  return miss > chars.length * MAX_MISMATCH ? null : out;
}

/** 下線の引かれた字の、断片ごとの印（str の UTF-16 の単位ごと）。字の位置は、字の幅を等しいとみなして決める */
function underlinedUnits(items: PdfTextItem[], rules: PdfRule[]): Map<number, boolean[]> {
  const out = new Map<number, boolean[]>();
  if (rules.length > MAX_RULES) return out;
  const verticals = rules.filter((r) => !r.horizontal);
  const candidates = items
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => !it.vertical && !it.rotated && it.height > 0 && it.str.trim());
  for (const r of rules) {
    if (!r.horizontal) continue;
    const near = candidates.filter(
      ({ it }) => r.at <= it.y && r.at >= it.y - it.height * UNDERLINE_BELOW && r.from < it.x + it.width && r.to > it.x,
    );
    if (!near.length) continue;
    const size = Math.max(...near.map(({ it }) => it.height));
    const left = Math.min(...near.map(({ it }) => it.x));
    const right = Math.max(...near.map(({ it }) => it.x + it.width));
    if (r.to - r.from < size * UNDERLINE_MIN_LENGTH) continue;
    if (r.from < left - size * UNDERLINE_OVERHANG || r.to > right + size * UNDERLINE_OVERHANG) continue;
    if (verticals.some((v) => v.from <= r.at + TOUCH && v.to >= r.at - TOUCH && v.at >= r.from - TOUCH && v.at <= r.to + TOUCH)) continue;
    for (const { it, i } of near) {
      const chars = [...it.str];
      const step = it.width / chars.length;
      let marks = out.get(i);
      let unit = 0;
      chars.forEach((ch, k) => {
        const cx = it.x + step * (k + 0.5);
        if (cx >= r.from && cx <= r.to) {
          if (!marks) out.set(i, (marks = Array.from({ length: it.str.length }, () => false)));
          for (let u = 0; u < ch.length; u++) marks[unit + u] = true;
        }
        unit += ch.length;
      });
    }
  }
  return out;
}

/**
 * リンクの範囲に入る字の、断片ごとのリンク（str の UTF-16 の単位ごと）。字の位置は、字の幅を等しいとみなして決め、
 * 字の中ほどの点が範囲に入れば、そのリンクの字にする（範囲が重なっていれば、先の注釈）
 */
function linkedUnits(items: PdfTextItem[], links: NonNullable<PdfPageText["links"]>): Map<number, (PdfLink | undefined)[]> {
  const out = new Map<number, (PdfLink | undefined)[]>();
  items.forEach((it, i) => {
    if (it.vertical || it.rotated || !it.str.trim()) return;
    const top = it.y + Math.max(it.height, 1);
    const near = links.filter(
      ({ box }) => box[0] - LINK_SLACK < it.x + it.width && box[2] + LINK_SLACK > it.x && box[1] - LINK_SLACK < top && box[3] + LINK_SLACK > it.y,
    );
    if (!near.length) return;
    const chars = [...it.str];
    const step = it.width / chars.length;
    const cy = it.y + it.height * LINK_PROBE;
    const marks: (PdfLink | undefined)[] = Array.from({ length: it.str.length }, () => undefined);
    let unit = 0;
    let any = false;
    chars.forEach((ch, k) => {
      const cx = it.x + step * (k + 0.5);
      const hit = near.find(
        ({ box }) => cx >= box[0] - LINK_SLACK && cx <= box[2] + LINK_SLACK && cy >= box[1] - LINK_SLACK && cy <= box[3] + LINK_SLACK,
      );
      if (hit) {
        any = true;
        for (let u = 0; u < ch.length; u++) marks[unit + u] = hit.link;
      }
      unit += ch.length;
    });
    if (any) out.set(i, marks);
  });
  return out;
}
