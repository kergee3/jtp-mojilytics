// PDF のテキストの組み立て（spec 3.6。2.1.0 から）。pdf.js が返す文字の断片（位置と文字）から、
// 見た目の行で切れたテキストをつなぎ直し、ヘッダー・フッター・ページ番号を見分ける。
// pdf.js にも拡張機能の API にも依存しない純粋な関数にする（サイドパネルと、Phase 18 のファイルビューアーが使う）。
//
// 1. 断片を「かけら」にまとめる: 同じ基準線の上で続いて並ぶ断片。間が大きく空いたら（表のセル・段組み）別のかけらにする
// 2. ヘッダー・フッター: 多くのページで、上下の端の同じ位置にある同じ文字（数字だけ違うものも同じとみなす。ページ番号）
// 3. つなぎ直し: 右端まで詰まったかけらを、同じ列のすぐ下のかけらとつなぐ。表のセルの中で折り返した行もつなぐ
//    （セルを左から右へ描く PDF では、同じ列の下の行が少し後に来るので、間にある別の列のかけらは飛ばして探す）
// 4. 出力: つないだ行ごとに改行、ページの間も改行。日本語どうしは何も挟まずにつなぎ、ほかは空白を挟む

/** pdf.js のテキストの断片（TextItem）から、組み立てに使うものだけを取り出したもの */
export interface PdfTextItem {
  str: string;
  /** 基準線の左端（PDF の座標。y は上ほど大きい） */
  x: number;
  y: number;
  width: number;
  /** 文字の高さ（フォントの大きさ）。空白の断片では 0 のことがある */
  height: number;
  /** pdf.js が行の終わりに付ける印 */
  hasEOL: boolean;
  /** 縦書きのフォント */
  vertical?: boolean;
}

export interface PdfPageText {
  /** ページの範囲 [x0, y0, x1, y1]（pdf.js の page.view） */
  view: [number, number, number, number];
  items: PdfTextItem[];
}

export interface PdfTextOptions {
  /** ヘッダー・フッター・ページ番号を含める（既定では除く。spec 3.6・Q51） */
  includeHeaderFooter: boolean;
}

export interface PdfText {
  /** 組み立てたテキスト。行とページの間に改行を入れる（改行は文字として数えない。spec 3.6） */
  text: string;
  /** ページごとの、text の中の始まりの位置 */
  pageStarts: number[];
  /** ヘッダー・フッター・ページ番号と見なした行の数（含めたかどうかに関わらない） */
  headerFooterLines: number;
  /** ページごとの、ヘッダー・フッター・ページ番号と見なした行（ページの中の順。含めたかどうかに関わらない。ビューアーが本文の外に置く） */
  headerFooter: string[][];
}

/** 同じ基準線の上で続いて並ぶ断片のまとまり */
interface Piece {
  page: number;
  text: string;
  left: number;
  right: number;
  y: number;
  size: number;
  vertical: boolean;
  headerFooter: boolean;
}

/** 大きさの分からない断片の大きさ（pt） */
const DEFAULT_SIZE = 10;
/** 同じ基準線とみなす上下のずれ（文字の大きさに対する比。上付き・下付きの文字を含める） */
const SAME_LINE = 0.5;
/** これより間が空いたら別のかけらにする（文字の大きさに対する比。表のセル・段組みの間） */
const PIECE_GAP = 2;
/** これより間が空いたら空白を挟む（文字の大きさに対する比。pdf.js が空白の断片を入れないとき） */
const SPACE_GAP = 0.25;
/** ヘッダー・フッターを探す上下の端の幅（ページの高さに対する比） */
const EDGE_BAND = 0.15;
/** ヘッダー・フッターと見なすのに要るページの割合と、ページ数の下限 */
const HEADER_PAGE_SHARE = 0.4;
const HEADER_MIN_PAGES = 3;
/** 行送りが分からないときの行送り（文字の大きさに対する比） */
const DEFAULT_PITCH = 1.8;
/** ページの行送りを使うのに要る間隔の数（これより少なければ PDF 全体の行送りを使う） */
const MIN_PITCH_SAMPLES = 3;
/**
 * 同じ列とみなす左端のずれ（文字の大きさに対する比）。列の中の行の左端はほぼ揃う。
 * 広くすると、本文と、少し右にずれた表のセル（セルの余白の分）が同じ列になり、セルの中の行がつながらない
 */
const SAME_COLUMN = 0.3;
/** つなぐ相手を探すときに飛ばすかけらの数の上限（同じ行の別の列） */
const LOOKAHEAD = 30;

/** 日本語の文字（漢字・かな・全角の記号）。日本語どうしは何も挟まずにつなぐ（ビューアーの Markdown の改行の扱いでも使う） */
export const JA =/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿・ー＀-￯]/u;
/**
 * 日本語の字の間の半角空白。字間を空けて組んだ行（均等割り付け・字送りを広げた行）では、pdf.js が字の間に空白を入れる
 * （「教 育 デ ータ」）。日本語の文章の字の間に半角空白があることはまれなので除く（spec 3.6）。全角空白は残す
 */
const JA_SPACES = new RegExp(`(?<=${JA.source}) +(?=${JA.source})`, "gu");
/**
 * 部首の文字（康熙部首・CJK 部首補助）。フォントの文字の対応表で、漢字と部首が同じ字形を指していると、
 * PDF を作るソフト（Chrome の印刷など）が漢字を部首の文字として書き出すことがある（「日」→「⽇」U+2F47、「長」→「⻑」U+2ED1）。
 * 本文に部首の文字が出ることはまれなので、見た目の同じ漢字に戻す（spec 3.6）。康熙部首は互換分解（NFKC）で戻る。
 * CJK 部首補助は NFKC で戻らない字が多いので、下の表を使う。ほかの文字は NFKC をかけない（全角の英数字を残す）
 */
const RADICALS = /[\u2E80-\u2EFF\u2F00-\u2FDF]/gu;
/**
 * CJK 部首補助（U+2E80–U+2EFF）と、見た目の同じ漢字の表（同じ位置の字が対応する）。
 * Unicode 18.0.0 の EquivalentUnifiedIdeograph.txt から作った（Unicode License v3。THIRD_PARTY_NOTICES.md）。表にない字はそのまま
 */
const SUPPLEMENT_RADICALS = [..."⺁⺂⺃⺄⺅⺆⺇⺈⺉⺊⺋⺌⺍⺎⺏⺐⺑⺒⺓⺔⺕⺖⺗⺘⺙⺛⺜⺝⺞⺟⺠⺡⺢⺣⺤⺥⺦⺧⺨⺩⺪⺫⺬⺭⺮⺯⺰⺱⺲⺳⺴⺵⺶⺷⺸⺹⺺⺻⺼⺽⺾⺿⻀⻁⻂⻃⻄⻅⻆⻇⻈⻉⻊⻋⻌⻍⻎⻏⻐⻑⻒⻓⻔⻕⻖⻗⻘⻙⻚⻛⻜⻝⻞⻟⻠⻡⻢⻣⻤⻥⻦⻧⻨⻩⻪⻫⻬⻭⻮⻯⻰⻱⻲⻳"];
const SUPPLEMENT_IDEOGRAPHS = [..."厂乛乚乙亻冂𠘨刀刂卜㔾小小兀尣尢𡯂巳幺彑𫜹忄心扌攵旡日月歺母民氵氺灬爫爫丬牛犭王𤴔目示礻𥫗糹纟罓罒㓁冗𦉫羊𦍌𦍋耂肀聿肉𦥑艹艹艹虎衤覀西见角𧢲讠贝𧾷车辶辶辶邑钅長镸长门𨸏阝雨青韦页风飞食𩙿飠饣𩠐马骨鬼鱼鸟卤麦黄黾斉齐歯齿竜龙龜亀龟"];
const SUPPLEMENT = new Map(SUPPLEMENT_RADICALS.map((r, i) => [r, SUPPLEMENT_IDEOGRAPHS[i]!]));
/** 部首の文字を、見た目の同じ漢字にする */
const unifyRadical = (c: string) => SUPPLEMENT.get(c) ?? c.normalize("NFKC");
/** 英語などの文字・数字（行末にあると、つなぐときの右端の余裕を大きくする） */
const LATIN = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Nd}]/u;
/** 箇条書き・番号で始まる行（前の行とつながない）。私用領域の文字は、記号のフォント（Wingdings など）の箇条書きの印 */
const LIST_MARKER =
  /^(?:[・•●○◆◇■□▪▶►◎※＊*\-–—-]|[0-9０-９]+(?:[-－‐.．][0-9０-９]+)*[.)．）](?![0-9０-９])|[（(][0-9０-９a-zA-Zａ-ｚＡ-Ｚ一二三四五六七八九十][0-9０-９a-zA-Zａ-ｚＡ-Ｚ一二三四五六七八九十\-－‐]{0,4}[)）]|[①-⑳❶-❿]|第[0-9０-９一二三四五六七八九十百]+[章節条項部])/u;

/** PDF のページごとの断片から、テキストを組み立てる */
export function buildPdfText(pages: PdfPageText[], options: PdfTextOptions): PdfText {
  const pieces = pages.map((p, i) => piecesOf(p, i));
  const headerFooterLines = markHeaderFooter(pages, pieces);
  const body = pieces.map((ps) => ps.filter((p) => !p.vertical && !p.headerFooter));
  // 行送りはページごとに求める（スライドの PDF はページによって違う）。見本の少ないページは PDF 全体の値を使う
  const docPitch = linePitch(body).pitch;
  const parts: string[] = [];
  const pageStarts: number[] = [];
  const headerFooter: string[][] = [];
  let length = 0;
  pieces.forEach((ps, i) => {
    if (i > 0) {
      parts.push("\n");
      length += 1;
    }
    pageStarts.push(length);
    const own = linePitch([body[i]!]);
    const next = continuations(ps, body[i]!, own.samples >= MIN_PITCH_SAMPLES ? own.pitch : docPitch);
    const continued = new Set(next.values());
    const lines: string[] = [];
    headerFooter.push(ps.filter((p) => p.headerFooter).map((p) => p.text));
    for (const p of ps) {
      if (continued.has(p) || (p.headerFooter && !options.includeHeaderFooter)) continue;
      let line = p.text;
      for (let cur = p, b = next.get(p); b; cur = b, b = next.get(b)) line += separator(cur.text, b.text) + b.text;
      lines.push(line);
    }
    const page = lines.join("\n");
    parts.push(page);
    length += page.length;
  });
  return { text: parts.join(""), pageStarts, headerFooterLines, headerFooter };
}

/** 断片を、同じ基準線の上で続いて並ぶかけらにまとめる。縦書きは pdf.js の行末の印で区切る */
function piecesOf(page: PdfPageText, index: number): Piece[] {
  const pieces: Piece[] = [];
  let cur: Piece | null = null;
  /** 空白の断片を挟んだ */
  let space = false;
  const flush = () => {
    if (cur) {
      cur.text = cur.text
        .replace(RADICALS, unifyRadical)
        .replace(/^[ \t]+|[ \t]+$/g, "")
        .replace(JA_SPACES, "");
      if (cur.text) pieces.push(cur);
    }
    cur = null;
    space = false;
  };
  for (const it of page.items) {
    if (it.vertical) {
      if (cur && !cur.vertical) flush();
      cur ??= { page: index, text: "", left: it.x, right: it.x, y: it.y, size: it.height || DEFAULT_SIZE, vertical: true, headerFooter: false };
      cur.text += it.str;
      if (it.hasEOL) flush();
      continue;
    }
    if (!it.str.trim()) {
      if (cur) space ||= it.str.length > 0;
      if (it.hasEOL) flush();
      continue;
    }
    const size: number = it.height > 0 ? it.height : ((cur as Piece | null)?.size ?? DEFAULT_SIZE);
    if (cur && !cur.vertical && continuesPiece(cur, it, size)) {
      const c: Piece = cur;
      const gap = it.x - c.right;
      if ((space || gap > SPACE_GAP * size) && !c.text.endsWith(" ") && !it.str.startsWith(" ") && needsSpace(c.text, it.str)) c.text += " ";
      c.text += it.str;
      c.right = Math.max(c.right, it.x + it.width);
      c.size = Math.max(c.size, size);
      space = false;
    } else {
      flush();
      cur = { page: index, text: it.str, left: it.x, right: it.x + it.width, y: it.y, size, vertical: false, headerFooter: false };
    }
    if (it.hasEOL) flush();
  }
  flush();
  return pieces;
}

/**
 * 断片 it が、かけら cur の続きか。同じ基準線の上で、間が大きく空いていないもの。
 * 約物を詰めて組んだ行（「保護」、「透明性」）では、次の断片が前の断片に重なるので、字 1 つ分までの重なりは続きとみなす
 */
function continuesPiece(cur: Piece, it: PdfTextItem, size: number): boolean {
  const s = Math.max(size, cur.size);
  return Math.abs(it.y - cur.y) <= SAME_LINE * s && it.x >= cur.right - s && it.x - cur.right <= PIECE_GAP * s;
}

/** 前のかけらの終わり a と次の b の間に空白を挟むか。日本語どうしは挟まない */
function needsSpace(a: string, b: string): boolean {
  const last = lastChar(a);
  const first = firstChar(b);
  return !(JA.test(last) && JA.test(first));
}

/** つないだ行の間に挟む文字。日本語どうしは何も挟まない。英単語の途中のハイフンで切れた行は、ハイフンを残して何も挟まない */
function separator(a: string, b: string): string {
  if (/\p{Script=Latin}-$/u.test(a) && /^\p{Ll}/u.test(b)) return "";
  return needsSpace(a, b) ? " " : "";
}

const lastChar = (s: string) => [...s.slice(-2)].pop() ?? "";
const firstChar = (s: string) => String.fromCodePoint(s.codePointAt(0) ?? 32);

/**
 * ヘッダー・フッター・ページ番号に印を付け、その数を返す。上下の端（ページの高さの 15%）の、端から 2 つまでの行が候補。
 * 同じ文字（空白を除き、数字の並びを # にしたもの）が、同じ高さ（文字の大きさの半分まで）に 40% 以上のページで出ればそれとみなす。
 * 3 ページ未満の PDF では見分けない
 */
function markHeaderFooter(pages: PdfPageText[], pieces: Piece[][]): number {
  if (pages.length < HEADER_MIN_PAGES) return 0;
  const groups = new Map<string, Piece[]>();
  pages.forEach((page, i) => {
    const [, y0, , y1] = page.view;
    const band = (y1 - y0) * EDGE_BAND;
    const flat = pieces[i]!.filter((p) => !p.vertical);
    const baselines = [...new Set(flat.map((p) => Math.round(p.y)))].sort((a, b) => b - a);
    const top = new Set(baselines.slice(0, 2));
    const bottom = new Set(baselines.slice(-2));
    for (const p of flat) {
      const side = p.y >= y1 - band && top.has(Math.round(p.y)) ? "top" : p.y <= y0 + band && bottom.has(Math.round(p.y)) ? "bottom" : null;
      if (!side) continue;
      const key = `${side}\t${p.text.replace(/\s+/g, "").replace(/\p{Nd}+/gu, "#")}`;
      const list = groups.get(key);
      if (list) list.push(p);
      else groups.set(key, [p]);
    }
  });
  const minPages = Math.max(2, Math.ceil(pages.length * HEADER_PAGE_SHARE));
  let count = 0;
  for (const list of groups.values()) {
    list.sort((a, b) => a.y - b.y);
    // 高さの近いものを集めた窓のうち、ページの数がいちばん多いもの
    let best: Piece[] = [];
    let bestPages = 0;
    for (let i = 0; i < list.length; i++) {
      const tolerance = list[i]!.size * 0.5;
      const window = list.filter((p) => p.y >= list[i]!.y && p.y <= list[i]!.y + tolerance);
      const n = new Set(window.map((p) => p.page)).size;
      if (n > bestPages) {
        best = window;
        bestPages = n;
      }
    }
    if (bestPages < minPages) continue;
    for (const p of best) p.headerFooter = true;
    count += best.length;
  }
  return count;
}

/**
 * 本文の行送り（文字の大きさに対する比）と、求めるのに使った間隔の数。同じ大きさで縦に続くかけらの間隔の最頻値。
 * 表の行の間（セルの余白を含む）は、本文の行送りより広いので、つなぐ相手かどうかの判定に使う
 */
function linePitch(body: Piece[][]): { pitch: number; samples: number } {
  const counts = new Map<number, number>();
  for (const ps of body) {
    for (let i = 1; i < ps.length; i++) {
      const a = ps[i - 1]!;
      const b = ps[i]!;
      const size = Math.max(a.size, b.size);
      if (Math.abs(a.size - b.size) > size * 0.15 || !overlaps(a, b)) continue;
      const dy = a.y - b.y;
      if (dy <= size * 0.5 || dy > size * 3) continue;
      const ratio = Math.round((dy / size) * 20) / 20;
      counts.set(ratio, (counts.get(ratio) ?? 0) + 1);
    }
  }
  let best = DEFAULT_PITCH;
  let bestCount = 0;
  let samples = 0;
  for (const [ratio, n] of counts) {
    samples += n;
    if (n > bestCount || (n === bestCount && ratio < best)) {
      best = ratio;
      bestCount = n;
    }
  }
  return { pitch: best, samples };
}

const overlaps = (a: Piece, b: Piece) => b.left < a.right && b.right > a.left;

/**
 * 各かけらに続くかけら（つなぐ相手）。右端まで詰まったかけらを、同じ列のすぐ下のかけらとつなぐ。
 * 同じ行の別の列のかけら（横に重ならないもの）は飛ばして探す
 */
function continuations(all: Piece[], body: Piece[], pitch: number): Map<Piece, Piece> {
  const next = new Map<Piece, Piece>();
  const taken = new Set<Piece>();
  const maxPitch = Math.max(pitch * 1.15, pitch + 0.1);
  const colRight = columnRights(body);
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    if (a.vertical || a.headerFooter) continue;
    let b: Piece | undefined;
    for (let j = i + 1; j < all.length && j <= i + LOOKAHEAD; j++) {
      const p = all[j]!;
      if (p.vertical) break;
      if (p.headerFooter || taken.has(p)) continue;
      if (overlaps(a, p)) {
        b = p;
        break;
      }
    }
    if (!b) continue;
    const size = a.size;
    const dy = a.y - b.y;
    if (Math.abs(b.size - size) > size * 0.2 || dy < size * 0.5 || dy > size * maxPitch) continue;
    if (b.left < a.left - size * 4 || b.left > a.left + size * 2 || LIST_MARKER.test(b.text)) continue;
    const right = Math.max(colRight.get(a) ?? a.right, colRight.get(b) ?? b.right);
    const slack = LATIN.test(lastChar(a.text)) ? size * 6 : size * 1.5;
    if (a.right < right - slack) continue;
    next.set(a, b);
    taken.add(b);
  }
  return next;
}

/** かけらごとの列の右端: 左端と大きさの近いかけら（同じ列の行）の右端の最大 */
function columnRights(body: Piece[]): Map<Piece, number> {
  const result = new Map<Piece, number>();
  for (const a of body) {
    let right = a.right;
    for (const p of body) {
      if (Math.abs(p.left - a.left) <= a.size * SAME_COLUMN && Math.abs(p.size - a.size) <= a.size * 0.2) right = Math.max(right, p.right);
    }
    result.set(a, right);
  }
  return result;
}

/** URL の最後の部分（ファイル名）。PDF に題名がないときのページの説明に使う */
export function fileNameOf(url: string): string {
  try {
    const name = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
    return decodeURIComponent(name);
  } catch {
    return "";
  }
}
