// PDF のテキストの組み立て（spec 3.6。2.1.0 から）。pdf.js が返す文字の断片（位置と文字）から、
// 見た目の行で切れたテキストをつなぎ直し、ヘッダー・フッター・ページ番号を見分ける。
// pdf.js にも拡張機能の API にも依存しない純粋な関数にする（サイドパネルと、Phase 18 のファイルビューアーが使う）。

import { findDrawnFigures, findFigures, findTurnedFigures, turnedBoxOf, turnPoint } from "./pdf-figure";
import { styledItems } from "./pdf-style";
import { findTables, type PdfTableLayout } from "./pdf-table";
//
// 0. 読めないフォント: 文字の対応表（ToUnicode）がなく、字の番号がそのまま文字になったフォントの断片は除く
// 1. 断片を「かけら」にまとめる: 同じ基準線の上で続いて並ぶ断片。間が大きく空いたら（表のセル・段組み）別のかけらにする
//    かけらを読む順に並べ直す（フォントごとにまとめて描く PDF では、見出しが本文の後に来る）
// 2. ヘッダー・フッター: 多くのページで、上下の端の同じ位置にある同じ文字（数字だけ違うものも同じとみなす。ページ番号）
// 3. つなぎ直し: 右端まで詰まったかけらを、同じ列のすぐ下のかけらとつなぐ。表のセルの中で折り返した行もつなぐ
//    （セルを左から右へ描く PDF では、同じ列の下の行が少し後に来るので、間にある別の列のかけらは飛ばして探す）
// 4. 出力: つないだ行ごとに改行、ページの間も改行。日本語どうしは何も挟まずにつなぎ、ほかは空白を挟む
//    ページの最後の行が右端まで詰まっていて、次のページの最初の行がその続きなら、ページの間に改行を入れない（ページをまたいだ語。spec 3.6）
// 表: 罫線で囲まれた表（src/core/pdf-table.ts）は、1 つのかけらとして読む順に入れ、セルごとに行をつなぐ。出力ではセルを 1 行ずつにする
// 図: ページに貼られた画像（src/core/pdf-figure.ts）は、ビューアーが描くように並び（blocks）にだけ入れる。テキストには何も足さない。
//     線で描いた図（工程表など）は、表と同じく 1 つのかけらにし、図の中の文字を 1 まとまりずつ行にしてテキストに入れる
// 書体: ビューアーのときだけ（options.styles）、字ごとの書体（src/core/pdf-style.ts）を、かけら・後始末・つなぎ直し・セルの行で字ごとに引き継ぎ、
//       並び（blocks）の行を書体ごとの区切り（runs）にする。テキストは書体を付けないときと同じ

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
  /** フォントの名前（pdf.js の fontName。文書の中で同じフォントを見分けるのに使う） */
  font?: string;
  /** 回した文字（横向きのページなど。表を見分けない） */
  rotated?: boolean;
  /** 字の向き（反時計回りのラジアン。回した字だけ。ビューアーのページ表示が字を置く） */
  angle?: number;
  /** 4 分の 1 回しの字の向き（反時計回りの角度。回していないページだけ。横に置いた図を見分ける） */
  turn?: 90 | 180 | 270;
  /** 斜めに傾けた字（斜体に見せたもの。書体を集めるときだけ） */
  skewed?: boolean;
  /** 書体（styledItems が付ける） */
  style?: PdfTextStyle;
  /** 字ごとの書体（str の UTF-16 の単位ごと。断片の一部だけが太字・下線のとき。あれば style より優先） */
  unitStyles?: PdfTextStyle[];
}

/** 書体の種類（明朝・ゴシック・等幅）。CSS の総称のフォント名 */
export type PdfFontFamily = "serif" | "sans-serif" | "monospace";

/**
 * リンクの行き先（spec 3.6 の「リンク」）。url は Web のページ（http・https・mailto）。page は同じ PDF のページ（0 から）で、
 * top はそのページの中の行き先の上端（PDF の座標。分からなければなし）
 */
export type PdfLink = { url: string } | { page: number; top?: number };

/** 字の書体（ビューアーが反映する。spec 3.6 の「書体」）。size は字の大きさ（pt）。link はリンクの中の字のリンク */
export interface PdfTextStyle {
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  family?: PdfFontFamily;
  link?: PdfLink;
  /**
   * 字の元の断片（位置を追跡するときだけ。buildPdfText の positions）。書体と一緒に字ごとに引き継ぎ、ビューアーのページ表示が
   * 字をページの上の元の位置に置く（docs/viewer-page-view.md 4 章）。書体の比べ方（runs のまとめ方）には使わない
   */
  src?: PdfTextItem;
}

/**
 * 行の文字の [start, end) が、元の断片 item から来たこと（位置を追跡するときだけ。docs/viewer-page-view.md 4 章）。
 * つなぐときに足した空白は、前の字の断片に入る（item.str にない字）
 */
export interface PdfPlace {
  start: number;
  end: number;
  item: PdfTextItem;
}

/** 書体の同じ字の続き */
export interface PdfRun {
  text: string;
  style: PdfTextStyle;
}

/** 書体を付けた行（text は runs の text をつないだもの）。top は行の上端（PDF の座標。ページの中のリンクの行き先を探す） */
export interface PdfStyledLine {
  text: string;
  runs: PdfRun[];
  top?: number;
  /** 字の元の位置（位置を追跡するときだけ） */
  places?: PdfPlace[];
}

/** 表の罫線になりうる縦横の線分（PDF の座標）。横線は y が at で x が from〜to、縦線は x が at で y が from〜to */
export interface PdfRule {
  horizontal: boolean;
  at: number;
  from: number;
  to: number;
}

/** PDF の座標の外枠 [x0, y0, x1, y1]（y は上ほど大きい） */
export type PdfBox = [number, number, number, number];

export interface PdfPageText {
  /** ページの範囲 [x0, y0, x1, y1]（pdf.js の page.view） */
  view: PdfBox;
  items: PdfTextItem[];
  /** 縦横の線分（表を見分けるのに使う。なければ表を探さない） */
  rules?: PdfRule[];
  /** 画像の置き場所（図を見分けるのに使う。なければ図を探さない） */
  images?: PdfBox[];
  /** 描いた形（線・塗り・グラデーション）の外枠（横に置いた図の範囲を決めるのに使う） */
  shapes?: PdfBox[];
  /** フォントの名前と pdf.js の書体の種類（fontName ごと。書体を集めるときだけ） */
  fonts?: Record<string, { name?: string; family?: string }>;
  /** 描いた文字の並びと、縁取りして太く見せたか（Tr 2・6）。縁取りのあるページだけ（書体を集めるときだけ） */
  strokes?: { text: string; stroked: boolean }[];
  /** リンクの範囲と行き先（PDF の Link の注釈。リンクを集めるときだけ） */
  links?: { box: PdfBox; link: PdfLink }[];
  /** ページの回転（/Rotate。時計回りの角度。回していなければなし） */
  rotate?: number;
}

/** 表のセル。lines はセルの中のつないだ行（空のセルは空）。runs は行ごとの書体の区切り（書体を付けたときだけ） */
export interface PdfTableCell {
  lines: string[];
  runs?: PdfRun[][];
  /** 行ごとの字の元の位置（位置を追跡するときだけ） */
  places?: PdfPlace[][];
  rowSpan: number;
  colSpan: number;
  /** 縦書きのセル（字がすべて縦書きの断片。ビューアーは縦書きで描く） */
  vertical?: true;
}

/** 表。rows は格子の行ごとの、その行から始まるセル（左から。HTML の表と同じ並べ方）。top は上端（書体を付けたときだけ） */
export interface PdfTable {
  rows: PdfTableCell[][];
  top?: number;
}

/**
 * 図。box はページの中の外枠。ページに貼られた画像の図の中の文字は画像の一部なので、テキストにはない。
 * 線で描いた図（工程表など）の中の文字は texts にあり、テキストにもある（上から順。同じ高さは左から）
 */
export interface PdfFigure {
  box: PdfBox;
  texts?: PdfFigureText[];
}

/**
 * 図の中の文字（縦に続くかけらをつないだ 1 行）。box はページの中の外枠（下端と上端は、基準線と字の大きさから見積もる）。
 * size は字の大きさ（pt）、lineHeight は 2 行以上のときの行の高さ（字の大きさに対する比）。runs は書体を付けたときだけ。
 * 回した字（横に置いた図）は turn（反時計回りの角度）と、字の向きで見た左上の角（origin。ページの座標）と幅（width）を持つ
 */
export interface PdfFigureText {
  text: string;
  box: PdfBox;
  size: number;
  lineHeight?: number;
  runs?: PdfRun[];
  turn?: 90 | 180 | 270;
  origin?: [number, number];
  width?: number;
  /** 字の元の位置（位置を追跡するときだけ） */
  places?: PdfPlace[];
}

/** ページの本文の並びの 1 つ: つないだ行（書体を付けたときは PdfStyledLine）か表か図 */
export type PdfBlock = string | PdfStyledLine | PdfTable | PdfFigure;

export interface PdfTextOptions {
  /** ヘッダー・フッター・ページ番号を含める（既定では除く。spec 3.6・Q51） */
  includeHeaderFooter: boolean;
  /** 字ごとの書体を付ける（ビューアー。並びの行を PdfStyledLine にする。テキストは変わらない） */
  styles?: boolean;
  /**
   * 字の元の位置を付ける（ビューアーのページ表示。docs/viewer-page-view.md 4 章）。styles と一緒に使う。
   * 行・セルの行・図の中の文字に places、ヘッダー・フッターに headerFooterPlaces を付ける。テキストは変わらない
   */
  positions?: boolean;
}

export interface PdfText {
  /**
   * 組み立てたテキスト。行とページの間に改行を入れる（改行は文字として数えない。spec 3.6）。
   * ページをまたいでつないだ行（continued）の所では、ページの間に何も入れない
   */
  text: string;
  /** ページごとの、text の中の始まりの位置 */
  pageStarts: number[];
  /**
   * ページごとの、最初の行が前のページの最後の行の続きか（ページをまたいで語が切れた所。spec 3.6）。テキストでは間に何も入れず、
   * ビューアーは次のページの最初の行に印を付けて、mojilytics の抽出にブロックの境界を入れさせない（viewer-spec 4.4）
   */
  continued: boolean[];
  /** ヘッダー・フッター・ページ番号と見なした行の数（含めたかどうかに関わらない） */
  headerFooterLines: number;
  /** ページごとの、ヘッダー・フッター・ページ番号と見なした行（ページの中の順。含めたかどうかに関わらない。ビューアーが本文の外に置く） */
  headerFooter: string[][];
  /**
   * ページごとの、text に入れた行と表と図の並び（ビューアーが表を表の形で描く。表のセルの行は text では 1 行ずつ）。
   * 画像の図は text にはなく、ここにだけある。線で描いた図の中の文字は、text では 1 まとまりずつ行になる
   */
  blocks: PdfBlock[][];
  /** 本文のいちばん多い字の大きさと書体の種類（字の数で数える。書体を付けたときだけ。ビューアーがこれを本文の大きさにする） */
  bodyStyle?: { size: number; family?: PdfFontFamily };
  /** ページごとの、headerFooter の行の字の元の位置（位置を追跡するときだけ） */
  headerFooterPlaces?: PdfPlace[][][];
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
  /** 表（left・right・y は外枠の左右と上端） */
  table?: PdfTable;
  /** 線で描いた図（left・right・y は外枠の左右と上端） */
  figure?: PdfFigure;
  /** 字ごとの書体（text の UTF-16 の単位ごと。書体を付けるときだけ） */
  styles?: PdfTextStyle[];
}

/** 大きさの分からない断片の大きさ（pt） */
const DEFAULT_SIZE = 10;
/** 同じ基準線とみなす上下のずれ（文字の大きさに対する比。上付き・下付きの文字を含める） */
const SAME_LINE = 0.5;
/** これより間が空いたら別のかけらにする（文字の大きさに対する比。表のセル・段組みの間） */
const PIECE_GAP = 2;
/**
 * 目次の点線（リーダー）の後の、間の上限（文字の大きさに対する比）。ページ番号は右に揃えるので、1 桁の番号は点線から離れる
 * （文部科学省の学習指導要領解説の目次では 2.3 字分）。点線の後に別の列の字が同じ高さに並ぶことはまずない
 */
const LEADER_GAP = 8;
/** 目次の点線（リーダー）で終わる字 */
const LEADER = /(?:[…‥]|\.{3,}|・{3,}|･{3,}|．{3,})$/u;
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
/** 並べ直すときに「はっきり下にある」とみなす上下の差（文字の大きさに対する比。ルビ・上付き・下付きの字のずれより大きい） */
const BELOW = 1;
/**
 * 読めないフォントの字: 制御文字・Unicode に割り当てのない字と、日本語・英語の文章に使わない文字（シリア文字・チベット文字など）の字。
 * 文字の対応表（ToUnicode）のない CID フォントでは、pdf.js が字の番号（CID）をそのまま文字にするので、こうした字がでたらめに並ぶ。
 * 私用領域の字（記号のフォントの箇条書きの印）・記号は含めない
 */
const STRAY =
  /[\p{Cc}\p{Cn}]|(?![\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Common}\p{Script=Inherited}])[\p{L}\p{M}\p{N}]/u;
/**
 * 制御文字。空白の字に、文字の対応表（ToUnicode）で制御文字を割り当てたフォントがある（文部科学省の学習指導要領解説の ZenOMNR では、
 * 空白が U+0007 になる）。そのままだと、ビューアーでは豆腐になり、パネルでは文字に数える。字の幅は保つので、空白にする（spec 3.6）
 */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/u;
const spaceControls = (it: PdfTextItem): PdfTextItem =>
  CONTROL.test(it.str) ? { ...it, str: it.str.replace(new RegExp(CONTROL.source, "gu"), " ") } : it;
/** 文字・数字（読めないフォントの字と比べる、普通の字） */
const WORD = /[\p{L}\p{M}\p{N}]/u;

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
/**
 * 目次の行: 点線（リーダー）と頁番号で終わる行（次の行とつながない）。点線で右端まで詰まっているので、そのままでは本文の折り返しに見える。
 * 頁番号は数字（「1-2」の形を含む）とローマ数字
 */
const TOC_ENTRY = /(?:[.．・…‥·‧∙⋯]\s?){4,}\s*(?:[0-9０-９]+(?:[-－‐][0-9０-９]+)?|[ivxlcIVXLC]+)$/u;
/**
 * 箇条書き・番号で始まる行（前の行とつながない）。記号のフォント（Wingdings など）の箇条書きの印は、取り出しで普通の字にしたもの
 * （❑・➢・✓ など。src/core/symbol-font.ts）と、置き換えなかった私用領域の文字
 */
const LIST_MARKER =
  /^(?:[・•●○◆◇■□▪▶►◎※＊*\-–—❑❖⬥◻➢➔⇨✓✗☑☒◉♦☞➝-]|[0-9０-９]+(?:[-－‐.．][0-9０-９]+)*[.)．）](?![0-9０-９])|[（(][0-9０-９a-zA-Zａ-ｚＡ-Ｚ一二三四五六七八九十][0-9０-９a-zA-Zａ-ｚＡ-Ｚ一二三四五六七八九十\-－‐]{0,4}[)）]|[①-⑳❶-❿]|第[0-9０-９一二三四五六七八九十百]+[章節条項部])/u;

/** PDF のページごとの断片から、テキストを組み立てる */
export function buildPdfText(pages: PdfPageText[], options: PdfTextOptions): PdfText {
  const track = !!options.styles;
  const placing = track && !!options.positions;
  if (track) pages = pages.map((p) => ({ ...p, items: styledItems(p) }));
  const unreadable = unreadableFonts(pages);
  // 読めるフォントの制御文字は空白にする（読めないフォントを見分けた後。見分けには制御文字を使う）
  pages = pages.map((p) => (p.items.some((it) => CONTROL.test(it.str)) ? { ...p, items: p.items.map(spaceControls) } : p));
  // 位置の追跡: 字の書体に元の断片を付ける（書体と同じ道筋で、かけら・後始末・つなぎ直し・セルの行に引き継がれる）
  if (placing) pages = pages.map((p) => ({ ...p, items: p.items.map(withSource) }));
  const drawn = pages.map((p, i) => piecesOf(p, i, unreadable, track));
  const headerFooterLines = markHeaderFooter(pages, drawn);
  const pieces = drawn.map(readingOrder);
  const body = pieces.map((ps) => ps.filter((p) => !p.vertical && !p.headerFooter && !isBlock(p)));
  // 行送りはページごとに求める（スライドの PDF はページによって違う）。見本の少ないページは PDF 全体の値を使う
  const docPitch = linePitch(body).pitch;
  const figures = findFigures(pages);
  const pageTexts: string[] = [];
  /** ページごとの、並びの最初と最後の行のかけら（ページをまたいでつなぐかを決める） */
  const edges: PageEdges[] = [];
  const headerFooter: string[][] = [];
  const headerFooterPlaces: PdfPlace[][][] = [];
  const blocks: PdfBlock[][] = [];
  const counts = track ? new StyleCounts() : null;
  pieces.forEach((ps, i) => {
    const own = linePitch([body[i]!]);
    const { next, tight } = continuations(ps, body[i]!, own.samples >= MIN_PITCH_SAMPLES ? own.pitch : docPitch);
    const edge: PageEdges = { right: mirroredRight(pages[i]!.view, body[i]!) };
    const continued = new Set(next.values());
    const lines: string[] = [];
    const pageBlocks: PdfBlock[] = [];
    headerFooter.push(ps.filter((p) => p.headerFooter).map((p) => p.text));
    if (placing) headerFooterPlaces.push(ps.filter((p) => p.headerFooter).map((p) => placesOf(p.styles ?? [])));
    // 図は、左右が重なり、図の上端より下に基準線（表は上端）のある最初の行・表の前に入れる。なければページの終わりに置く。
    // 線で描いた図に重なる画像の図は、線で描いた図に含める（1 つの図として描く）
    const pending = [...figures[i]!];
    for (const p of ps) {
      if (!p.figure) continue;
      const box = p.figure.box;
      for (let k = 0; k < pending.length; ) {
        const b = pending[k]!;
        if (b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]) {
          p.figure.box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
          Object.assign(p, { left: p.figure.box[0], right: p.figure.box[2], y: p.figure.box[3] });
          pending.splice(k, 1);
        } else k++;
      }
    }
    const placeFigures = (p: Piece) => {
      for (let k = 0; k < pending.length; ) {
        const box = pending[k]!;
        if (!p.vertical && p.left < box[2] && p.right > box[0] && p.y < box[3]) pageBlocks.push({ box: pending.splice(k, 1)[0]! });
        else k++;
      }
    };
    for (const p of ps) {
      if (pending.length && (isBlock(p) || (!continued.has(p) && (!p.headerFooter || options.includeHeaderFooter)))) placeFigures(p);
      if (p.figure) {
        // 線で描いた図の中の文字は 1 まとまりずつ行にする（本文の大きさを決める字の数には入れない。図の中の小さな字）
        pageBlocks.push(p.figure);
        for (const t of p.figure.texts ?? []) lines.push(t.text);
        continue;
      }
      if (p.table) {
        pageBlocks.push(track ? { ...p.table, top: p.y } : p.table);
        for (const row of p.table.rows) {
          for (const cell of row) {
            lines.push(...cell.lines);
            for (const runs of cell.runs ?? []) counts?.add(runs);
          }
        }
        continue;
      }
      if (continued.has(p) || (p.headerFooter && !options.includeHeaderFooter)) continue;
      let line = p.text;
      const styles = p.styles && [...p.styles];
      let tail = p;
      for (let cur = p, b = next.get(p); b; cur = b, b = next.get(b)) {
        const sep = tight.has(b) ? "" : separator(cur.text, b.text);
        line += sep + b.text;
        tail = b;
        if (styles) {
          // つなぎ目の空白は前の字の書体にする（リンクの切れ目の空白は、runsOf がリンクから外す）
          for (let k = 0; k < sep.length; k++) styles.push(styles.at(-1)!);
          append(styles, b.styles!);
        }
      }
      if (!pageBlocks.length) edge.first = { piece: p, text: line };
      edge.last = { piece: tail, text: line, block: pageBlocks.length };
      lines.push(line);
      if (styles) {
        const runs = runsOf(line, styles);
        if (!p.headerFooter) counts!.add(runs);
        pageBlocks.push({ text: line, runs, top: p.y + p.size, ...(placing && { places: placesOf(styles) }) });
      } else pageBlocks.push(line);
    }
    for (const box of pending) pageBlocks.push({ box });
    // 最後の行の後に表・図・ヘッダー・フッターの行が来たら、その行はページの最後ではない
    if (edge.last && edge.last.block !== pageBlocks.length - 1) edge.last = undefined;
    blocks.push(pageBlocks);
    edges.push(edge);
    pageTexts.push(lines.join("\n"));
  });
  const continued = edges.map((edge, i) => i > 0 && continuesAcrossPages(edges[i - 1]!, edge));
  const pageStarts: number[] = [];
  let text = "";
  pageTexts.forEach((page, i) => {
    if (i > 0 && !continued[i]) text += "\n";
    pageStarts.push(text.length);
    text += page;
  });
  return {
    text,
    pageStarts,
    continued,
    headerFooterLines,
    headerFooter,
    blocks,
    ...(counts && { bodyStyle: counts.body() }),
    ...(placing && { headerFooterPlaces }),
  };
}

/** 断片の字の書体に、元の断片（src）を付けた断片。同じ書体は断片の中で 1 つにする */
function withSource(it: PdfTextItem): PdfTextItem {
  const out: PdfTextItem = { ...it };
  const tagged = new Map<PdfTextStyle, PdfTextStyle>();
  const tag = (s: PdfTextStyle) => {
    let t = tagged.get(s);
    if (!t) tagged.set(s, (t = { ...s, src: out }));
    return t;
  };
  out.style = tag(it.style ?? PLAIN);
  if (it.unitStyles) out.unitStyles = it.unitStyles.map(tag);
  return out;
}

/** 字ごとの書体（src の付いたもの）から、同じ断片の字の続き。元の断片の分からない字（src のない字）は含めない */
function placesOf(styles: readonly PdfTextStyle[]): PdfPlace[] {
  const places: PdfPlace[] = [];
  for (let k = 0; k < styles.length; k++) {
    const item = styles[k]!.src;
    if (!item) continue;
    const last = places.at(-1);
    if (last && last.item === item && last.end === k) last.end = k + 1;
    else places.push({ start: k, end: k + 1, item });
  }
  return places;
}

/** 書体ごとの字の数（本文の大きさと書体の種類を決める。空白は数えない） */
class StyleCounts {
  private sizes = new Map<number, number>();
  private families = new Map<PdfFontFamily | undefined, number>();
  add(runs: PdfRun[]) {
    for (const r of runs) {
      const n = r.text.replace(/\s/gu, "").length;
      if (!n) continue;
      if (r.style.size > 0) this.sizes.set(r.style.size, (this.sizes.get(r.style.size) ?? 0) + n);
      this.families.set(r.style.family, (this.families.get(r.style.family) ?? 0) + n);
    }
  }
  body(): { size: number; family?: PdfFontFamily } {
    const most = <K,>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
    const family = most(this.families);
    return { size: most(this.sizes) ?? DEFAULT_SIZE, ...(family && { family }) };
  }
}

/**
 * 字ごとの書体を、同じ書体の続き（runs）にする。その前に、リンクの切れ目の空白（つなぎ目に入れた空白）をリンクから外し、
 * リンクのない所に書かれた URL をリンクにする（spec 3.6 の「リンク」）
 */
function runsOf(text: string, given: PdfTextStyle[]): PdfRun[] {
  const styles = linkUrls(text, unlinkEdges(text, given));
  const runs: PdfRun[] = [];
  let start = 0;
  for (let k = 1; k <= text.length; k++) {
    if (k < text.length && sameStyle(styles[k]!, styles[start]!)) continue;
    if (k > start) runs.push({ text: text.slice(start, k), style: styles[start]! });
    start = k;
  }
  return runs;
}

const sameStyle = (a: PdfTextStyle, b: PdfTextStyle) =>
  a === b ||
  (a.size === b.size && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.family === b.family && a.link === b.link);

/** リンクを外した書体 */
const unlinked = ({ link: _, ...rest }: PdfTextStyle): PdfTextStyle => rest;

/** 空白の字で、次の字と同じリンクでないもの（リンクの終わり・リンクとリンクの間の空白）をリンクから外す */
function unlinkEdges(text: string, styles: PdfTextStyle[]): PdfTextStyle[] {
  let out = styles;
  for (let k = text.length - 1; k >= 0; k--) {
    const link = out[k]?.link;
    if (!link || !/\s/u.test(text[k]!) || out[k + 1]?.link === link) continue;
    if (out === styles) out = [...styles];
    out[k] = unlinked(out[k]!);
  }
  return out;
}

/**
 * 文の中に書かれた URL（http://・https://・www. で始まるもの）。リンクの注釈がなくても、Chrome などの PDF のビューアーと同じくリンクにする。
 * 英数字と URL に使う記号の続きで、日本語の字・空白で終わる
 */
const URL_TEXT = /(?<![A-Za-z0-9@.\/-])(?:https?:\/\/|www\.)[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;
/** URL の終わりに付いた句読点（文の句読点とみなして外す） */
const URL_TRAILING = /[.,;:!?'"*]+$/;

/** リンクのない所に書かれた URL の字を、その URL のリンクにする */
function linkUrls(text: string, styles: PdfTextStyle[]): PdfTextStyle[] {
  let out = styles;
  for (const m of text.matchAll(URL_TEXT)) {
    let url = m[0].replace(URL_TRAILING, "");
    // 終わりの閉じ括弧は、URL の中に開き括弧がなければ外す（「（https://example.com）」の形）
    while (url.endsWith(")") && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1).replace(URL_TRAILING, "");
    const end = m.index + url.length;
    if (url.length < 8 || out.slice(m.index, end).some((s) => s.link)) continue;
    const href = url.startsWith("www.") ? `https://${url}` : url;
    if (!URL.canParse(href)) continue;
    const link: PdfLink = { url: href };
    if (out === styles) out = [...styles];
    for (let k = m.index; k < end; k++) out[k] = { ...out[k]!, link };
  }
  return out;
}

/** 書体の分からない字の書体（書体を付けるのに、断片に書体がないとき） */
const PLAIN: PdfTextStyle = { size: DEFAULT_SIZE, bold: false, italic: false, underline: false };

/** 断片の字ごとの書体 */
function stylesOf(it: PdfTextItem): PdfTextStyle[] {
  if (it.unitStyles) return it.unitStyles;
  const style = it.style ?? PLAIN;
  return Array.from({ length: it.str.length }, () => style);
}

/** 配列の後ろに足す（push(...) は長い配列で呼び出しのスタックがあふれる） */
function append<T>(to: T[], from: readonly T[]) {
  for (const v of from) to.push(v);
}

/**
 * 読めないフォント（文字の対応表がなく、字の番号がそのまま文字になったもの）。文書の中のそのフォントの字を合わせて見る。
 * 読めないフォントの字（STRAY）が 3 字以上で、普通の字より多く、続く字の半分以上で文字の範囲（256 字ごと）が変わるもの。
 * 本物の外国語の文章（ロシア語・アラビア語など）は同じ範囲の字が続くので、読めないフォントとみなさない
 */
function unreadableFonts(pages: PdfPageText[]): Set<string> {
  const stats = new Map<string, { stray: number; word: number; switches: number; block: number }>();
  for (const page of pages) {
    for (const it of page.items) {
      if (!it.font) continue;
      let s = stats.get(it.font);
      if (!s) stats.set(it.font, (s = { stray: 0, word: 0, switches: 0, block: -1 }));
      for (const c of it.str) {
        if (/\s/.test(c)) continue;
        if (STRAY.test(c)) {
          const block = c.codePointAt(0)! >> 8;
          if (s.stray > 0 && block !== s.block) s.switches++;
          s.stray++;
          s.block = block;
        } else if (WORD.test(c)) s.word++;
      }
    }
  }
  const fonts = new Set<string>();
  for (const [font, s] of stats) if (s.stray >= 3 && s.stray > s.word && s.switches * 2 >= s.stray - 1) fonts.add(font);
  return fonts;
}

/**
 * 断片を、同じ基準線の上で続いて並ぶかけらにまとめる。縦書きは pdf.js の行末の印で区切る。読めないフォントの断片は除く。
 * 表は、表の中の最初の断片の所に、表のかけらを 1 つ置く
 */
function piecesOf(page: PdfPageText, index: number, unreadable: Set<string>, track: boolean): Piece[] {
  const skip = (it: PdfTextItem) => !!it.font && unreadable.has(it.font);
  const { tables, inTable } = page.rules?.length
    ? findTables(page.items, page.rules, skip)
    : { tables: [] as PdfTableLayout[], inTable: new Map<PdfTextItem, PdfTableLayout>() };
  const placed = new Set<PdfTableLayout>();
  // 横に置いた図（回した字のまとまり）の中の断片（縦書きのフォントの断片は除く）
  const turnedBoxes = findTurnedFigures(page, (it) => skip(it) || inTable.has(it));
  const inTurned = new Map<PdfTextItem, number>();
  if (turnedBoxes.length) {
    for (const it of page.items) {
      if (skip(it) || it.vertical || inTable.has(it)) continue;
      const b = turnedBoxOf(it);
      const [x, y] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      const k = turnedBoxes.findIndex((t) => x > t[0] && x < t[2] && y > t[1] && y < t[3]);
      if (k >= 0) inTurned.set(it, k);
    }
  }
  const placedTurned = new Set<number>();
  const pieces: Piece[] = [];
  let cur: Piece | null = null;
  /** 空白の断片を挟んだ */
  let space = false;
  const flush = () => {
    if (cur) {
      const tidied = tidyStyled(cur.text, cur.styles);
      cur.text = tidied.text;
      cur.styles = tidied.styles;
      if (cur.text) pieces.push(cur);
    }
    cur = null;
    space = false;
  };
  for (const it of page.items) {
    if (skip(it)) {
      if (it.hasEOL) flush();
      continue;
    }
    const turned = inTurned.get(it);
    if (turned !== undefined) {
      flush();
      if (!placedTurned.has(turned)) {
        placedTurned.add(turned);
        const members = page.items.filter((m) => inTurned.get(m) === turned);
        pieces.push(turnedPiece(turnedBoxes[turned]!, members, page, index, unreadable, track));
      }
      continue;
    }
    const table = inTable.get(it);
    if (table) {
      flush();
      if (!placed.has(table)) {
        placed.add(table);
        pieces.push(tablePiece(table, index, track));
      }
      continue;
    }
    if (it.vertical) {
      if (cur && !cur.vertical) flush();
      cur ??= { page: index, text: "", left: it.x, right: it.x, y: it.y, size: it.height || DEFAULT_SIZE, vertical: true, headerFooter: false, ...(track && { styles: [] }) };
      cur.text += it.str;
      if (cur.styles) append(cur.styles, stylesOf(it));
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
      if ((space || gap > SPACE_GAP * size) && !c.text.endsWith(" ") && !it.str.startsWith(" ") && needsSpace(c.text, it.str)) {
        c.text += " ";
        c.styles?.push(c.styles.at(-1) ?? stylesOf(it)[0] ?? PLAIN);
      }
      c.text += it.str;
      if (c.styles) append(c.styles, stylesOf(it));
      c.right = Math.max(c.right, it.x + it.width);
      c.size = Math.max(c.size, size);
      space = false;
    } else {
      flush();
      cur = { page: index, text: it.str, left: it.x, right: it.x + it.width, y: it.y, size, vertical: false, headerFooter: false, ...(track && { styles: [...stylesOf(it)] }) };
    }
    if (it.hasEOL) flush();
  }
  flush();
  return page.rules?.length ? withDrawnFigures(pieces, page, tables, track) : pieces;
}

/** 線で描いた図の外枠の余白（pt。外枠の線の太さの分。描いたときに線が切れない） */
const FIGURE_MARGIN = 2;
/** 線で描いた図の中の文字のかけらの、基準線から上端までの高さ（字の大きさに対する比。下端は字の大きさの残り） */
const ASCENT = 0.88;

/** かけらの外枠（下端と上端は、基準線と字の大きさから見積もる） */
const boxOf = (p: Piece): PdfBox => [p.left, p.y - p.size * (1 - ASCENT), p.right, p.y + p.size * ASCENT];

/**
 * 線で描いた図（src/core/pdf-figure.ts の findDrawnFigures）の中のかけら（横書きで、中心が外枠の中にあるもの）を、
 * 図の 1 つのかけらにまとめる。図のかけらは、図の中の最初のかけらの所に置く。外枠は、中のかけらがはみ出せば広げる。
 * 図の中で縦に続くかけら（折り返した見出し・矢印の説明）は 1 行につなぐ（本文のつなぎ方と同じく、日本語どうしは何も挟まない）
 */
function withDrawnFigures(pieces: Piece[], page: PdfPageText, tables: PdfTableLayout[], track: boolean): Piece[] {
  const flat = pieces.filter((p) => !p.vertical && !isBlock(p));
  const center = pieceCenter;
  const drawn = findDrawnFigures(
    page.rules!,
    page.view,
    [...tables.map((t): PdfBox => [t.left, t.bottom, t.right, t.top]), ...pieces.flatMap((p) => (p.figure ? [p.figure.box] : []))],
    flat.map((p) => ({ box: boxOf(p), center: center(p), length: [...p.text].length })),
  );
  if (!drawn.length) return pieces;
  const members = new Map<Piece, number>();
  for (const p of flat) {
    const [x, y] = center(p);
    const k = drawn.findIndex(({ box: b }) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
    if (k >= 0) members.set(p, k);
  }
  const out: Piece[] = [];
  const placed = new Set<number>();
  for (const p of pieces) {
    const k = members.get(p);
    if (k === undefined) {
      out.push(p);
      continue;
    }
    if (placed.has(k)) continue;
    placed.add(k);
    const inside = pieces.filter((q) => members.get(q) === k);
    const texts = figureUnits(inside, drawn[k]!.bands, center).map((unit) => figureText(unit, track));
    const [vx0, vy0, vx1, vy1] = page.view;
    const frame = drawn[k]!.box;
    const box: PdfBox = [
      Math.max(vx0, Math.min(frame[0], ...texts.map((t) => t.box[0])) - FIGURE_MARGIN),
      Math.max(vy0, Math.min(frame[1], ...texts.map((t) => t.box[1])) - FIGURE_MARGIN),
      Math.min(vx1, Math.max(frame[2], ...texts.map((t) => t.box[2])) + FIGURE_MARGIN),
      Math.min(vy1, Math.max(frame[3], ...texts.map((t) => t.box[3])) + FIGURE_MARGIN),
    ];
    const sizes = inside.map((q) => q.size).sort((a, b) => a - b);
    out.push({
      page: p.page,
      text: "",
      left: box[0],
      right: box[2],
      y: box[3],
      size: sizes[Math.floor(sizes.length / 2)] ?? DEFAULT_SIZE,
      vertical: false,
      headerFooter: false,
      figure: { box, texts },
    });
  }
  return out;
}

/** かけらの中心（基準線から字の大きさの 1/3 上） */
const pieceCenter = (p: Piece): [number, number] => [(p.left + p.right) / 2, p.y + p.size / 3];

/** 横に置いた図の中の字の向き（回していない字を先に） */
const TURNS = [0, 90, 270, 180] as const;

/**
 * 横に置いた図（src/core/pdf-figure.ts の findTurnedFigures）の 1 つのかけら。図の中の断片を、字の向きごとに、字の向きが横になるよう
 * 回して（座標を回す）かけらにし（本文と同じ組み立て）、縦に続くかけらをつないで、字の向きで見た左から並べる。
 * 文字の外枠はページの座標に戻し、回した字には向き・字の向きで見た左上の角・幅を付ける（ビューアーが回して重ねる）
 */
function turnedPiece(frame: PdfBox, members: PdfTextItem[], page: PdfPageText, index: number, unreadable: Set<string>, track: boolean): Piece {
  const texts: PdfFigureText[] = [];
  const sizes: number[] = [];
  for (const turn of TURNS) {
    const items = members
      .filter((it) => (it.turn ?? 0) === turn)
      .map((it): PdfTextItem => {
        const [x, y] = turnPoint(it.x, it.y, (360 - turn) % 360);
        const { turn: _, ...rest } = it;
        return { ...rest, x, y, rotated: false };
      });
    if (!items.length) continue;
    const local = piecesOf({ view: page.view, items }, index, unreadable, track);
    sizes.push(...local.map((p) => p.size));
    for (const unit of figureUnits(local, [], pieceCenter)) {
      const t = figureText(unit, track);
      if (!turn) {
        texts.push(t);
        continue;
      }
      const [x0, y0, x1, y1] = t.box;
      const corners = [turnPoint(x0, y0, turn), turnPoint(x1, y0, turn), turnPoint(x0, y1, turn), turnPoint(x1, y1, turn)];
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      texts.push({
        ...t,
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        turn,
        origin: turnPoint(x0, y1, turn),
        width: x1 - x0,
      });
    }
  }
  const [vx0, vy0, vx1, vy1] = page.view;
  const box: PdfBox = [
    Math.max(vx0, Math.min(frame[0], ...texts.map((t) => t.box[0])) - FIGURE_MARGIN),
    Math.max(vy0, Math.min(frame[1], ...texts.map((t) => t.box[1])) - FIGURE_MARGIN),
    Math.min(vx1, Math.max(frame[2], ...texts.map((t) => t.box[2])) + FIGURE_MARGIN),
    Math.min(vy1, Math.max(frame[3], ...texts.map((t) => t.box[3])) + FIGURE_MARGIN),
  ];
  sizes.sort((a, b) => a - b);
  return {
    page: index,
    text: "",
    left: box[0],
    right: box[2],
    y: box[3],
    size: sizes[Math.floor(sizes.length / 2)] ?? DEFAULT_SIZE,
    vertical: false,
    headerFooter: false,
    figure: { box, texts },
  };
}

/** 図の中の縦に続くかけらを 1 行につないだもの。外枠はかけらの外枠を合わせたもの、行の高さはかけらの基準線の間の平均 */
function figureText(unit: Piece[], track: boolean): PdfFigureText {
  const first = unit[0]!;
  let text = first.text;
  const styles = track && first.styles ? [...first.styles] : undefined;
  for (let i = 1; i < unit.length; i++) {
    const b = unit[i]!;
    const sep = separator(text, b.text);
    text += sep + b.text;
    if (styles) {
      for (let k = 0; k < sep.length; k++) styles.push(styles.at(-1)!);
      append(styles, b.styles ?? []);
    }
  }
  const boxes = unit.map(boxOf);
  const size = Math.max(...unit.map((p) => p.size));
  const last = unit.at(-1)!;
  return {
    text,
    box: [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))],
    size,
    ...(unit.length > 1 && { lineHeight: (first.y - last.y) / (unit.length - 1) / size }),
    ...(styles && { runs: runsOf(text, styles) }),
    ...(styles?.some((s) => s.src) && { places: placesOf(styles) }),
  };
}

/** 線で描いた図の中で、すぐ下に続くかけらとみなす間（基準線の間。字の大きさに対する比）と、左端のずれ（字の大きさに対する比） */
const FIGURE_LINE_PITCH = 1.6;
const FIGURE_LINE_SHIFT = 1;
/** 折り返した行とみなす、右端の足りなさの上限（字の大きさに対する比。本文の日本語の行と同じ） */
const FIGURE_WRAP_SLACK = 1.5;

/**
 * 線で描いた図の中のかけらを、縦に続くまとまり（折り返した見出し・矢印の説明。箇条書きの印・番号で始まるかけらは続けない。
 * 最後の行のほかが右端まで詰まっていないまとまり（並べた語）は分ける）にして、
 * 読む順に並べる。図の行（bands の横線で分けた帯）ごとに上から。帯の中では、まとまりを左から（左端が同じなら上から）並べる。
 * 工程表では、行の見出しの後に、その行の矢印の説明が時の順に並ぶ。横線で分けない図は 1 つの帯になる
 */
function figureUnits(pieces: Piece[], bands: number[], center: (p: Piece) => [number, number]): Piece[][] {
  const bandOf = (p: Piece) => bands.filter((y) => y > center(p)[1]).length;
  const units: Piece[][] = [];
  for (const p of [...pieces].sort((a, b) => b.y - a.y)) {
    const unit = LIST_MARKER.test(p.text)
      ? undefined
      : units.find((u) => {
          const last = u.at(-1)!;
          const size = Math.max(last.size, p.size);
          return (
            bandOf(u[0]!) === bandOf(p) &&
            last.y > p.y &&
            last.y - p.y <= size * FIGURE_LINE_PITCH &&
            Math.abs(last.left - p.left) <= size * FIGURE_LINE_SHIFT
          );
        });
    if (unit) unit.push(p);
    else units.push([p]);
  }
  // 折り返した字（最後の行のほかが、どれもまとまりの右端まで詰まっている）だけをつなぐ。並べた語（「ログイン」「問題情報確認」…）は分ける
  for (let i = units.length - 1; i >= 0; i--) {
    const unit = units[i]!;
    if (unit.length < 2) continue;
    const right = Math.max(...unit.map((p) => p.right));
    const size = Math.max(...unit.map((p) => p.size));
    if (unit.slice(0, -1).some((p) => p.right < right - size * FIGURE_WRAP_SLACK)) units.splice(i, 1, ...unit.map((p) => [p]));
  }
  units.sort((a, b) => bandOf(a[0]!) - bandOf(b[0]!) || (Math.abs(a[0]!.left - b[0]!.left) <= 2 ? b[0]!.y - a[0]!.y : a[0]!.left - b[0]!.left));
  return units;
}

/** かけらの文字の後始末: 部首の文字を漢字に戻し、両端の空白と日本語の字の間の半角空白を除く */
const EDGE_SPACES = /^[ \t]+|[ \t]+$/g;
const tidy = (text: string) => text.replace(RADICALS, unifyRadical).replace(EDGE_SPACES, "").replace(JA_SPACES, "");

/**
 * 字ごとの書体を引き継ぐ後始末（styles がなければ tidy と同じ）。tidy と同じ正規表現で同じ所を置き換え、
 * 置き換えた字には元の字の書体を付ける（テキストは tidy と同じになる）
 */
function tidyStyled(text: string, styles: PdfTextStyle[] | undefined): { text: string; styles?: PdfTextStyle[] } {
  if (!styles) return { text: tidy(text) };
  let from = Array.from({ length: text.length }, (_, k) => k);
  [text, from] = replaceMapped(text, from, RADICALS, unifyRadical);
  [text, from] = replaceMapped(text, from, EDGE_SPACES, () => "");
  [text, from] = replaceMapped(text, from, JA_SPACES, () => "");
  return { text, styles: from.map((k) => styles[k]!) };
}

/** String.replace と同じ置き換えをし、置き換えた後の字ごとに元の字の位置（from を引き継ぐ）を返す */
function replaceMapped(text: string, from: number[], re: RegExp, replacer: (match: string) => string): [string, number[]] {
  let out = "";
  const map: number[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index;
    out += text.slice(last, at);
    for (let k = last; k < at; k++) map.push(from[k]!);
    const replaced = replacer(m[0]);
    out += replaced;
    for (let k = 0; k < replaced.length; k++) map.push(from[at]!);
    last = at + m[0].length;
  }
  out += text.slice(last);
  for (let k = last; k < text.length; k++) map.push(from[k]!);
  return [out, map];
}

/** 表のかけら。上端の位置で読む順に入れる。大きさは、セルの中の字の大きさの中央の値 */
function tablePiece(t: PdfTableLayout, index: number, track: boolean): Piece {
  // 縦書きの断片は、字の大きさが width（height は下へ伸びる長さ）
  const sizeOf = (it: PdfTextItem) => (it.vertical ? it.width : it.height);
  const sizes = t.cells.flatMap((c) => c.items.filter((it) => it.str.trim() && sizeOf(it) > 0).map(sizeOf)).sort((a, b) => a - b);
  const rows: PdfTableCell[][] = Array.from({ length: t.rows }, () => []);
  for (const c of t.cells) {
    const lines = cellLines(c.items, c.right, track);
    const texts = c.items.filter((it) => it.str.trim());
    rows[c.row]!.push({
      lines: lines.map((l) => l.text),
      ...(track && { runs: lines.map((l) => runsOf(l.text, l.styles!)) }),
      ...(track && lines.some((l) => l.styles!.some((s) => s.src)) && { places: lines.map((l) => placesOf(l.styles!)) }),
      rowSpan: c.rowSpan,
      colSpan: c.colSpan,
      ...(texts.length > 0 && texts.every((it) => it.vertical) && { vertical: true as const }),
    });
  }
  return {
    page: index,
    text: "",
    left: t.left,
    right: t.right,
    y: t.top,
    size: sizes[Math.floor(sizes.length / 2)] ?? DEFAULT_SIZE,
    vertical: false,
    headerFooter: false,
    table: { rows },
  };
}

/**
 * セルの中の行。基準線の近い断片を 1 行にまとめて上から並べ、右端まで詰まった行は次の行とつなぐ（本文と同じ。
 * 右端はセルの中のいちばん長い行の右端）。箇条書きの印・番号で始まる行はつながない。縦書きのセルは右の行から並べてつなぐ
 */
function cellLines(items: PdfTextItem[], cellRight: number, track: boolean): { text: string; styles?: PdfTextStyle[] }[] {
  const texts = items.filter((it) => it.str.trim());
  if (!texts.length) return [];
  if (texts.every((it) => it.vertical)) {
    // 右の行から。x の差が字の幅の半分までなら同じ行（学習指導要領解説の表の「外国語」は、字ごとに x が 0.02pt ずれる）
    const columns: PdfTextItem[][] = [];
    for (const it of [...texts].sort((a, b) => b.x - a.x)) {
      const col = columns.at(-1);
      if (col && col[0]!.x - it.x <= (Math.max(col[0]!.width, it.width) || DEFAULT_SIZE) / 2) col.push(it);
      else columns.push([it]);
    }
    const sorted = columns.flatMap((col) => col.sort((a, b) => b.y - a.y));
    const styles = track ? sorted.flatMap(stylesOf) : undefined;
    const line = tidyStyled(sorted.map((it) => it.str).join(""), styles);
    return line.text ? [line] : [];
  }
  const rows: { y: number; size: number; items: PdfTextItem[] }[] = [];
  for (const it of [...items].filter((it) => !it.vertical).sort((a, b) => b.y - a.y)) {
    const size = it.height > 0 ? it.height : DEFAULT_SIZE;
    const row = rows.at(-1);
    if (row && row.y - it.y <= SAME_LINE * Math.max(size, row.size)) {
      row.items.push(it);
      row.size = Math.max(row.size, it.str.trim() ? size : 0);
    } else rows.push({ y: it.y, size: it.str.trim() ? size : 0, items: [it] });
  }
  const lines: { text: string; styles?: PdfTextStyle[]; right: number; size: number }[] = [];
  for (const row of rows) {
    let text = "";
    const styles: PdfTextStyle[] | undefined = track ? [] : undefined;
    let right = -Infinity;
    let space = false;
    for (const it of row.items.sort((a, b) => a.x - b.x)) {
      if (!it.str.trim()) {
        space ||= text.length > 0 && it.str.length > 0;
        continue;
      }
      const size = it.height > 0 ? it.height : DEFAULT_SIZE;
      if (text && (space || it.x - right > SPACE_GAP * size) && !text.endsWith(" ") && needsSpace(text, it.str)) {
        text += " ";
        styles?.push(styles.at(-1) ?? PLAIN);
      }
      text += it.str;
      if (styles) append(styles, stylesOf(it));
      right = Math.max(right, it.x + it.width);
      space = false;
    }
    const tidied = tidyStyled(text, styles);
    if (tidied.text) lines.push({ ...tidied, right, size: row.size || DEFAULT_SIZE });
  }
  const full = Math.min(cellRight, Math.max(...lines.map((l) => l.right)));
  const out: { text: string; styles?: PdfTextStyle[] }[] = [];
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    const slack = prev && (LATIN.test(lastChar(prev.text)) ? prev.size * 6 : prev.size * 1.5);
    const last = out.at(-1);
    if (last && prev && prev.right >= full - slack! && !TOC_ENTRY.test(prev.text) && !LIST_MARKER.test(l.text)) {
      const sep = separator(last.text, l.text);
      last.text += sep + l.text;
      if (last.styles) {
        for (let k = 0; k < sep.length; k++) last.styles.push(last.styles.at(-1)!);
        append(last.styles, l.styles!);
      }
    } else out.push({ text: l.text, ...(l.styles && { styles: [...l.styles] }) });
  });
  return out;
}

/**
 * かけらを読む順に並べ直す。pdf.js の断片は PDF に描いた順に並ぶので、フォントごとにまとめて描く PDF では、
 * 本文の後に見出し・題名が来る。前に並べたかけらのうち、横に重なってはっきり下にあるものがあれば、その前に入れる。
 * そのとき、同じ行の左にかけらがあれば（題名の右の小さい字など）、その後に入れる。
 * 横に重ならないもの（段組みの別の段・表の別の列）の順は変えない。縦書きは動かさない。ヘッダー・フッターは見ない。
 * 次のときは、ページを元の順のままにする（表を入り組んだ順に描いたページなど。半端に並べ直すと、表が注記の前後に分かれる）
 * - 入れる所のすぐ前のかけらも下にある（段組みの前の段の終わり・表の下の注記など。入れる所がはっきりしない）
 * - 入れる所より後に、下にないかけらがある（見分けられなかったページ番号を先に描いたページなど。動かすと、元の順の正しい前後が入れ替わる）
 * - 並べ直しても、上へ戻る所が減らない
 */
function readingOrder(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  const flat = (q: Piece) => !q.vertical && !q.headerFooter;
  for (const p of pieces) {
    const first = flat(p) ? out.findIndex((q) => flat(q) && overlaps(p, q) && below(q, p)) : -1;
    if (first < 0) {
      out.push(p);
      continue;
    }
    let at = first;
    const left = out.findLastIndex(
      (q, i) => i < first && flat(q) && q.left < p.left && Math.abs(q.y - p.y) <= SAME_LINE * Math.max(q.size, p.size),
    );
    if (left >= 0) for (at = left + 1; at < first && !below(out[at]!, p); ) at++;
    const prev = out.findLastIndex((q, i) => i < at && !q.headerFooter);
    if (prev >= 0 && below(out[prev]!, p)) return pieces;
    if (out.some((q, i) => i >= at && flat(q) && !below(q, p))) return pieces;
    out.splice(at, 0, p);
  }
  return rises(out) < rises(pieces) ? out : pieces;
}

/** 上へ戻る所の数: 次のかけらが前のかけらよりはっきり上にある所（段組みの次の段・表の次のセル・後から描いた見出し） */
function rises(pieces: Piece[]): number {
  let n = 0;
  let prev: Piece | null = null;
  for (const p of pieces) {
    if (p.vertical || p.headerFooter) continue;
    if (prev && below(prev, p)) n++;
    prev = p;
  }
  return n;
}

/** かけら a が b よりはっきり下にある */
const below = (a: Piece, b: Piece) => b.y - a.y > Math.max(a.size, b.size) * BELOW;

/**
 * 断片 it が、かけら cur の続きか。同じ基準線の上で、間が大きく空いていないもの。
 * 約物を詰めて組んだ行（「保護」、「透明性」）では、次の断片が前の断片に重なるので、字 1 つ分までの重なりは続きとみなす
 */
function continuesPiece(cur: Piece, it: PdfTextItem, size: number): boolean {
  const s = Math.max(size, cur.size);
  const gap = LEADER.test(cur.text) ? LEADER_GAP : PIECE_GAP;
  return Math.abs(it.y - cur.y) <= SAME_LINE * s && it.x >= cur.right - s && it.x - cur.right <= gap * s;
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
    const flat = pieces[i]!.filter((p) => !p.vertical && !isBlock(p));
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

/** 表か線で描いた図のかけら（行ではないもの） */
const isBlock = (p: Piece) => !!(p.table || p.figure);

/**
 * 各かけらに続くかけら（つなぐ相手）。右端まで詰まったかけらを、同じ列のすぐ下のかけらとつなぐ。
 * 同じ行の別の列のかけら（横に重ならないもの）は飛ばして探す。行の終わりで切れた URL は、右端まで詰まっていなくても
 * （中央に寄せた図の説明など）次の行とつなぐ（urlContinues）。tight は、前のかけらと間に何も挟まずにつなぐかけら
 */
function continuations(all: Piece[], body: Piece[], pitch: number): { next: Map<Piece, Piece>; tight: Set<Piece> } {
  const next = new Map<Piece, Piece>();
  const taken = new Set<Piece>();
  const tight = new Set<Piece>();
  const maxPitch = Math.max(pitch * 1.15, pitch + 0.1);
  const colRight = columnRights(body);
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    if (a.vertical || a.headerFooter || isBlock(a) || TOC_ENTRY.test(a.text)) continue;
    let b: Piece | undefined;
    for (let j = i + 1; j < all.length && j <= i + LOOKAHEAD; j++) {
      const p = all[j]!;
      if (p.vertical || isBlock(p)) break;
      if (p.headerFooter || taken.has(p)) continue;
      if (overlaps(a, p)) {
        b = p;
        break;
      }
    }
    if (!b) continue;
    const size = a.size;
    const dy = a.y - b.y;
    if (Math.abs(b.size - size) > size * 0.2 || dy < size * 0.5) continue;
    if (dy <= size * Math.max(maxPitch, URL_MAX_PITCH) && urlContinues(a.text, tight.has(a), b.text)) {
      next.set(a, b);
      taken.add(b);
      tight.add(b);
      continue;
    }
    if (dy > size * maxPitch) continue;
    if (!wrapsTo(a, b, Math.max(colRight.get(a) ?? a.right, colRight.get(b) ?? b.right))) continue;
    next.set(a, b);
    taken.add(b);
  }
  return { next, tight };
}

/**
 * かけら a が列の右端（right）まで詰まっていて、b が a の折り返した続きになれるか（上下の位置は見ない）。字の大きさが近く、
 * 左端が揃い（a が字下げした段落の 1 行目なら b は左に 4 字分まで、右には 2 字分まで）、b が箇条書き・番号で始まらないとき。
 * 右端の余裕は、英語などの字で終わる行では単語 1 つ分（6 字分）、ほかは 1.5 字分
 */
function wrapsTo(a: Piece, b: Piece, right: number): boolean {
  const size = a.size;
  if (Math.abs(b.size - size) > size * 0.2) return false;
  if (b.left < a.left - size * 4 || b.left > a.left + size * 2 || LIST_MARKER.test(b.text)) return false;
  const slack = LATIN.test(lastChar(a.text)) ? size * 6 : size * 1.5;
  return a.right >= right - slack;
}

/** ページの並びの最初と最後の行（ページをまたいでつなぐかを決める）。right はページの本文の右端（mirroredRight） */
interface PageEdges {
  right: number;
  /** 並びの最初が行なら、その行の頭のかけらと行 */
  first?: { piece: Piece; text: string };
  /** 並びの最後が行なら、その行の終わりのかけら（つないだ行の最後）と行。block は並びの中の位置 */
  last?: { piece: Piece; text: string; block: number };
}

/**
 * 前のページの最後の行が、次のページの最初の行に続くか（ページをまたいで語が切れた所。spec 3.6）。ページの中のつなぎ直しと同じ条件
 * （右端まで詰まり、左端と字の大きさが揃い、箇条書き・番号で始まらない）で、行の間の代わりに、どちらもページの本文の並びの端の行であることを見る。
 * 右端は、前のページの本文の左の余白と同じだけ右を空けた所（mirroredRight）。ページの中のように列の行の右端の最大を使うと、
 * 短い行ばかりのページ（スライド・1 行だけのページ）で、短い行を右端まで詰まった行とみなしてしまう。左右の余白の違う文書では、つなぐ所を見落とす。
 * 間に何も挟まないつなぎ目（日本語どうし・英単語の途中のハイフン）だけをつなぐ。空白を挟むつなぎ目は、改行のままでも語が切れない。
 * ヘッダー・フッター・表・図・縦書き・目次の行はつながない（ヘッダー・フッターを含める設定では、間にそれらの行が入るのでつながない）
 */
function continuesAcrossPages(prev: PageEdges, cur: PageEdges): boolean {
  const a = prev.last;
  const b = cur.first;
  if (!a || !b || !a.text.trim() || !b.text.trim()) return false;
  const [pa, pb] = [a.piece, b.piece];
  if (pa.vertical || pa.headerFooter || isBlock(pa) || TOC_ENTRY.test(pa.text)) return false;
  if (pb.vertical || pb.headerFooter || isBlock(pb)) return false;
  if (separator(a.text, b.text) !== "") return false;
  return wrapsTo(pa, pb, prev.right);
}

/** ページの本文の右端の見込み: 本文のいちばん左の端と、ページの左端の間（左の余白）と同じだけ、ページの右端から内側。本文がなければ Infinity */
function mirroredRight(view: PdfBox, body: Piece[]): number {
  if (!body.length) return Infinity;
  const left = Math.min(...body.map((p) => p.left));
  return view[2] - (left - view[0]);
}

/** URL の切れた行をつなぐときの、行の間の上限（文字の大きさに対する比。図の説明などは本文より行の間が広い） */
const URL_MAX_PITCH = 2.5;
/** 先頭から続く、URL に使う字 */
const URL_CHARS = /^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/;
/** URL の途中で行を折り返したとみなす、URL の最後の字（URL の終わりにはまず来ない字。/ は終わりにも来るので別に見る） */
const URL_BREAK_END = /[-_=&#%~]$/;

/** 行の終わりまで続く URL。前の行から URL が続いている行（continued）で、行全体が URL の字なら行全体。なければ undefined */
function urlAtEnd(text: string, continued: boolean): string | undefined {
  const t = text.trimEnd();
  if (continued && URL_CHARS.exec(t)?.[0].length === t.length) return t;
  let last: RegExpExecArray | undefined;
  for (const m of t.matchAll(URL_TEXT)) last = m;
  return last && last.index + last[0].length === t.length ? last[0] : undefined;
}

/** 次の行の頭が、新しい項目の始まり（別の URL・文献の番号「[25]」・脚注の番号だけ）。URL の続きとはみなさない */
const NEW_ITEM = /:\/\/|^www\.|^\[|^\d+$/;

/**
 * 行の終わりで切れた URL が、次の行に続くか（spec 3.6 の「リンク」。Chrome の PDF ビューアーも、折り返した URL をつないでリンクにする）。
 * 前の行が URL で終わり、その最後の字が URL の途中らしい字（- _ = & # % ~）で、次の行が URL の字で始まるとき。
 * / で終わるときは、次の行の頭が URL らしい（記号か数字を含む）ときだけ（「https://example.com/」の後の行の英単語はつながない）。
 * 次の行の頭が新しい項目（NEW_ITEM。脚注・参考文献の一覧で、URL の後に次の番号や URL が続くもの）なら、つながない
 */
export function urlContinues(a: string, aContinued: boolean, b: string): boolean {
  const url = urlAtEnd(a, aContinued);
  const head = URL_CHARS.exec(b)?.[0];
  if (!url || !head || head.length < 2 || NEW_ITEM.test(head)) return false;
  if (URL_BREAK_END.test(url)) return true;
  return url.endsWith("/") && /[-./_=?&#%~0-9]/.test(head);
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
