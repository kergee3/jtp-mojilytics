// PDF のテキストの組み立て（spec 3.6）。pdf.js の断片を、位置と文字だけの小さなデータで作って確かめる。
// 座標は PDF と同じく y が上ほど大きい。日本語の字の幅は文字の大きさと同じ、英数字は半分とする。

import { describe, expect, it } from "vitest";
import {
  buildPdfText,
  fileNameOf,
  type PdfBox,
  type PdfFigure,
  type PdfPageText,
  type PdfRule,
  type PdfTable,
  type PdfTextItem,
} from "@/src/core/pdf-text";

const SIZE = 10;
/** A4（595 × 842 pt）。本文は左右 50pt の余白で、幅 495pt（日本語 49 字分） */
const VIEW: PdfPageText["view"] = [0, 0, 595, 842];
const LEFT = 50;
const RIGHT = 545;

const widthOf = (s: string, size = SIZE) => [...s].reduce((w, c) => w + (/[\x20-\x7e]/.test(c) ? size / 2 : size), 0);

/** 1 つの断片。既定では行の終わり（hasEOL） */
function item(str: string, x: number, y: number, { size = SIZE, eol = true, vertical = false } = {}): PdfTextItem {
  return { str, x, y, width: widthOf(str, size), height: size, hasEOL: eol, vertical };
}

/** 左端から、行送り 16pt で行を並べる */
function lines(texts: string[], { x = LEFT, top = 780, pitch = 16, size = SIZE } = {}): PdfTextItem[] {
  return texts.map((t, i) => item(t, x, top - i * pitch, { size }));
}

/** 右端まで詰まった日本語の行（49 字） */
const FULL_JA = "あ".repeat(48) + "い";
const page = (items: PdfTextItem[]): PdfPageText => ({ view: VIEW, items });
const build = (pages: PdfPageText[], includeHeaderFooter = false) => buildPdfText(pages, { includeHeaderFooter });

describe("buildPdfText: 行のつなぎ直し", () => {
  it("右端まで詰まった日本語の行は、次の行と何も挟まずにつなぐ。短い行（段落の終わり）の後は改行", () => {
    const items = lines([FULL_JA, "システムの導入を進める。", "　次の段落です。"]);
    expect(build([page(items)]).text).toBe(`${FULL_JA}システムの導入を進める。\n　次の段落です。`);
  });

  it("行の途中で切れた語（シス／テム）がつながる", () => {
    const first = "あ".repeat(47) + "シス";
    expect(build([page(lines([first, "テムを使う。"]))]).text).toBe(`${first}テムを使う。`);
  });

  it("英語の行は空白を挟んでつなぐ。右端の余裕は単語 1 つ分まで", () => {
    // 半角 99 字 = 495pt。右端から 20pt 足りない行も、単語が収まらなかった行としてつなぐ
    const a = "The students in the partner school asked many questions about our festivals and our town in";
    expect(widthOf(a)).toBeGreaterThan(RIGHT - LEFT - 60);
    const items = lines([a, "English. They answered them with pictures and short videos."]);
    items.push(item("x".repeat(99), LEFT, 700)); // この列の右端を 545pt にする
    expect(build([page(items)]).text.split("\n")[0]).toBe(`${a} English. They answered them with pictures and short videos.`);
  });

  it("英単語の途中のハイフンで切れた行は、ハイフンを残して何も挟まずにつなぐ", () => {
    const a = "x".repeat(90) + " infor-";
    const items = lines([a, "mation is here."]);
    expect(build([page(items)]).text).toBe(`${a}mation is here.`);
  });

  it("日本語と英数字の間は空白を挟む（「の」＋「AI」）", () => {
    const a = "あ".repeat(48) + "の";
    expect(build([page(lines([a, "AI 時代の教育。"]))]).text).toBe(`${a} AI 時代の教育。`);
  });

  it("見出し（短い行）・箇条書き・番号で始まる行・字の大きさの違う行はつながない", () => {
    const items = [
      item("1. はじめに", LEFT, 800, { size: 14 }),
      ...lines([FULL_JA, "・一つ目の項目", FULL_JA, "（1）番号の付いた項目", FULL_JA, "② 丸数字の項目"], { top: 780 }),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual([
      "1. はじめに",
      FULL_JA,
      "・一つ目の項目",
      FULL_JA,
      "（1）番号の付いた項目",
      FULL_JA,
      "② 丸数字の項目",
    ]);
  });

  it("記号を含む番号（（C-２）・３－１．・1.2.）で始まる行もつながない。数値（4.9%）は番号とみなさない", () => {
    const items = lines([FULL_JA, "（C-２）次の項目", FULL_JA, "３－１．次の節", FULL_JA, "1.2. 次の節", FULL_JA, "4.9% の増加"]);
    expect(build([page(items)]).text.split("\n")).toEqual([
      FULL_JA,
      "（C-２）次の項目",
      FULL_JA,
      "３－１．次の節",
      FULL_JA,
      "1.2. 次の節",
      `${FULL_JA} 4.9% の増加`,
    ]);
  });

  it("字下げした段落の 1 行目も、右端まで詰まっていれば次の行とつなぐ", () => {
    const first = "あ".repeat(47) + "い";
    const items = [item(first, LEFT + SIZE, 780), item(FULL_JA, LEFT, 764), item("終わり。", LEFT, 748)];
    expect(build([page(items)]).text).toBe(`${first}${FULL_JA}終わり。`);
  });

  it("行送りより広く離れた行（表の次の行・段落の間）はつながない", () => {
    const items = [...lines([FULL_JA, FULL_JA, FULL_JA]), item("離れた行", LEFT, 780 - 32 - 40)];
    expect(build([page(items)]).text).toBe(`${FULL_JA.repeat(3)}\n離れた行`);
  });

  it("ページの間は改行。pageStarts は各ページの始まり", () => {
    const result = build([page(lines(["短い行。"])), page(lines(["次のページ"]))]);
    expect(result.text).toBe("短い行。\n次のページ");
    expect(result.pageStarts).toEqual([0, 5]);
    expect(result.continued).toEqual([false, false]);
  });
});

describe("buildPdfText: ページをまたいだ行", () => {
  /** ページの本文の最後の行（y = 150。ヘッダー・フッターを探す下の端の帯より上） */
  const bottom = (texts: string[], opts: { x?: number; size?: number } = {}) => lines(texts, { ...opts, top: 150 + (texts.length - 1) * 16 });

  it("ページの最後の行が右端まで詰まり、次のページの最初の行が続きなら、ページの間に何も入れない（実現可能｜性）", () => {
    const last = "あ".repeat(45) + "実現可能";
    const result = build([page([...lines(["前の段落の行です。"]), ...bottom([FULL_JA, last])]), page(lines(["性に即して検討する。", FULL_JA]))]);
    expect(result.text).toBe(`前の段落の行です。\n${FULL_JA}${last}性に即して検討する。\n${FULL_JA}`);
    expect(result.continued).toEqual([false, true]);
    // 2 ページ目は続きの行の頭から
    expect(result.pageStarts[1]).toBe(result.text.indexOf("性に即して"));
    // ページごとの並びは分けたまま（ビューアーはページごとに描き、次のページの最初の行に印を付ける）
    expect(result.blocks[0]!.at(-1)).toBe(FULL_JA + last);
    expect(result.blocks[1]![0]).toBe("性に即して検討する。");
  });

  it("字下げした箇条書きの中の行どうしもつなぐ。英単語の途中のハイフンもつなぐ", () => {
    const x = LEFT + 20;
    const indented = "い".repeat(46) + "させる";
    const fullIndented = "う".repeat(49);
    expect(build([page(bottom([fullIndented, indented], { x })), page(lines(["こと。"], { x }))]).text).toBe(`${fullIndented}${indented}こと。`);
    const a = "x".repeat(90) + " infor-";
    const full = "y".repeat(99);
    expect(build([page(bottom([full, a])), page(lines(["mation systems."]))]).text).toBe(`${full} ${a}mation systems.`);
  });

  it("右端は、左の余白と同じだけ右を空けた所。短い行ばかりのページ（スライドなど）の行は、列でいちばん長くてもつながない", () => {
    const short = ["春の行事です", "夏の行事です", "秋の行事です"];
    expect(build([page(bottom(short)), page(lines(["冬の行事です。", "次の行"]))]).continued).toEqual([false, false]);
    // 1 行だけのページでも、右の余白まで詰まっていればつなぐ
    expect(build([page(bottom([FULL_JA])), page(lines(["続きの文です。"]))]).continued).toEqual([false, true]);
  });

  it("短い行・目次の行の後、箇条書き・番号・見出し（大きい字）・左端のずれた行（段組み）の前ではつながない", () => {
    const cases: [PdfTextItem[], PdfTextItem[]][] = [
      [bottom(["短い行で終わる"]), lines(["続きのような行。"])],
      [bottom(["あ".repeat(40) + "………… 12"]), lines(["目次の次の行"])],
      [bottom([FULL_JA]), lines(["・箇条書きの行"])],
      [bottom([FULL_JA]), lines(["1. 番号の行"])],
      [bottom([FULL_JA]), lines(["大きな見出し"], { size: 14 })],
      [bottom([FULL_JA]), lines(["右の段の行"], { x: 320 })],
    ];
    for (const [a, b] of cases) expect(build([page(a), page(b)]).continued).toEqual([false, false]);
  });

  it("空白を挟むつなぎ目（英語の単語の間・日本語と英字）はつながない（改行のままでも語は切れない）", () => {
    const a = "The students in the partner school asked many questions about our festivals and our town in";
    const items = [...bottom([a]), item("x".repeat(99), LEFT, 300)];
    expect(build([page(items), page(lines(["English."]))]).continued).toEqual([false, false]);
    expect(build([page(bottom([FULL_JA])), page(lines(["AI を使う。"]))]).continued).toEqual([false, false]);
  });

  it("ページの最後が表のとき、次のページの最初が表のときはつながない", () => {
    const rules = [
      { horizontal: true, at: 300, from: LEFT, to: RIGHT },
      { horizontal: true, at: 250, from: LEFT, to: RIGHT },
      { horizontal: true, at: 200, from: LEFT, to: RIGHT },
      { horizontal: false, at: LEFT, from: 200, to: 300 },
      { horizontal: false, at: 300, from: 200, to: 300 },
      { horizontal: false, at: RIGHT, from: 200, to: 300 },
    ];
    const cells = [item("見出し", LEFT + 5, 280), item("値", 305, 280), item("項目", LEFT + 5, 230), item("内容", 305, 230)];
    // 最後の行の下の表
    const withTable: PdfPageText = { view: VIEW, items: [...lines([FULL_JA], { top: 400 }), ...cells], rules };
    expect(build([withTable, page(lines(["続きの行。"]))]).continued).toEqual([false, false]);
    // 最初の行の上の表
    const tableFirst: PdfPageText = { view: VIEW, items: [...cells, ...lines(["続きの行。"], { top: 150 })], rules };
    expect(build([page(bottom([FULL_JA])), tableFirst]).continued).toEqual([false, false]);
  });

  it("ヘッダー・フッターは間に挟まっていてもつなぐ。含める設定では、間にその行が入るのでつながない", () => {
    const hf = (n: number, body: PdfTextItem[]) => page([item("令和8年度　報告書", LEFT, 815), ...body, item(`- ${n} -`, 290, 30)]);
    const pages = [hf(1, bottom([FULL_JA, FULL_JA])), hf(2, [...lines(["続きの文です。"]), ...bottom([FULL_JA])]), hf(3, lines(["終わりの文。"]))];
    const result = build(pages);
    expect(result.headerFooterLines).toBe(6);
    expect(result.text).toBe(`${FULL_JA}${FULL_JA}続きの文です。\n${FULL_JA}終わりの文。`);
    expect(result.continued).toEqual([false, true, true]);
    expect(build(pages, true).continued).toEqual([false, false, false]);
  });

  it("書体を付けても（ビューアー）テキストとつなぐ所は同じ", () => {
    const pages = [page(bottom([FULL_JA, FULL_JA])), page(lines(["続きの文です。"]))];
    const plain = build(pages);
    const styled = buildPdfText(pages, { includeHeaderFooter: false, styles: true, positions: true });
    expect(styled.text).toBe(plain.text);
    expect(styled.continued).toEqual([false, true]);
  });
});

describe("buildPdfText: 断片とかけら", () => {
  it("同じ基準線で続く断片は 1 行にし、空白の断片は空白にする。行の両端の空白は除く", () => {
    const items = [
      item("Climate", LEFT, 780, { eol: false }),
      item(" ", LEFT + 35, 780, { eol: false }),
      item("change ", LEFT + 40, 780, { eol: true }),
    ];
    expect(build([page(items)]).text).toBe("Climate change");
  });

  it("英数字の断片の間が空いていれば空白を挟む。日本語どうしは挟まない", () => {
    const items = [
      item("AI", LEFT, 780, { eol: false }),
      item("時代", LEFT + 13, 780, { eol: false }),
      item("の", LEFT + 33, 780, { eol: false }),
      item("教育", LEFT + 46, 780),
    ];
    expect(build([page(items)]).text).toBe("AI 時代の教育");
  });

  it("字間を空けた行で pdf.js が入れた、日本語の字の間の半角空白は除く。全角空白と英数字の間の空白は残す", () => {
    const items = [item("教 育 デ ータ の 活用　1 0 年 ELSI の 観点", LEFT, 780)];
    expect(build([page(items)]).text).toBe("教育データの活用　1 0 年 ELSI の観点");
  });

  it("部首の文字（Chrome の印刷などで漢字の代わりに書き出されたもの）は漢字に戻す。全角の英数字はそのまま", () => {
    // 康熙部首（⽇ U+2F47・⼤ U+2F24）は NFKC で、CJK 部首補助（⻑ U+2ED1・⻝ U+2EDD）は表で戻す
    const items = [item("\u2F47本の\u2F24学（ＡＩ）の延\u2ED1と\u2EDDの話", LEFT, 780)];
    expect(build([page(items)]).text).toBe("日本の大学（ＡＩ）の延長と食の話");
  });

  it("約物を詰めて組んだ行（前の断片に字 1 つ分まで重なる断片）も 1 行にする", () => {
    // 「保護」の右端（127）より、次の「、」が 5pt、その次の「「透明性」」が 9pt 左から始まる
    const items = [item("保護」", 89, 334, { size: 12, eol: false }), item("、", 122, 334, { size: 12, eol: false }), item("「透明性」", 125, 334, { size: 12 })];
    expect(build([page(items)]).text).toBe("保護」、「透明性」");
  });

  it("目次の行（点線と頁番号で終わる行）は、右端まで詰まっていても次の行とつながない", () => {
    // 点線で右端まで詰まる。次の行の「4.1」「Ⅰ.」は箇条書きの番号とみなさないので、点線の行のほうで止める
    const toc = (title: string, page: string) => title + "．".repeat(49 - title.length - page.length) + page;
    const items = lines([toc("改訂履歴", "7"), toc("Ⅰ．相互運用標準モデル", "9"), toc("4.1本モデルの位置づけ", "17"), toc("4.2学習eポータル", "19")]);
    expect(build([page(items)]).text.split("\n")).toEqual([
      toc("改訂履歴", "7"),
      toc("Ⅰ．相互運用標準モデル", "9"),
      toc("4.1本モデルの位置づけ", "17"),
      toc("4.2学習eポータル", "19"),
    ]);
  });

  it("目次の点線の後の頁番号は、点線から離れていても同じ行にする（右に揃えた 1 桁の番号）", () => {
    // 学習指導要領解説の目次: 点線の終わりから 1 桁の番号まで 2.3 字分空く。2 桁の番号は 1.7 字分
    const leader = "…".repeat(19);
    const row = (title: string, num: string, y: number) => {
      const end = LEFT + widthOf(title) + widthOf(leader);
      return [item(title, LEFT, y, { eol: false }), item(leader, LEFT + widthOf(title), y, { eol: false }), item(num, end + (num.length === 1 ? 2.3 : 1.8) * SIZE, y)];
    };
    const items = [...row("第１章総説", "1", 780), ...row("改訂の経緯", "5", 757), ...row("一部改正の要点", "10", 734)];
    expect(build([page(items)]).text.split("\n")).toEqual([`第１章総説${leader} 1`, `改訂の経緯${leader} 5`, `一部改正の要点${leader} 10`]);
  });

  it("点線で終わらないかけらは、間が 2 字分より空けば別のかけら（段組み）のまま", () => {
    const items = [item("左の段の文。", LEFT, 780, { eol: false }), item("右の段の文。", LEFT + 60 + 2.3 * SIZE, 780)];
    expect(build([page(items)]).text.split("\n")).toEqual(["左の段の文。", "右の段の文。"]);
  });

  it("記号のフォントの印（私用領域の文字）で始まる行は、箇条書きとしてつながない", () => {
    expect(build([page(lines([FULL_JA, " 次の項目"]))]).text).toBe(`${FULL_JA}\n 次の項目`);
  });

  it("記号のフォントの印を普通の字にした行（➢・✓ など）も、箇条書きとしてつながない", () => {
    expect(build([page(lines([FULL_JA, "➢ 次の項目"]))]).text).toBe(`${FULL_JA}\n➢ 次の項目`);
    expect(build([page(lines([FULL_JA, "✓ 次の項目"]))]).text).toBe(`${FULL_JA}\n✓ 次の項目`);
  });

  it("同じ基準線でも大きく離れた断片（表のセル）は別の行にする", () => {
    const items = [item("項目", LEFT, 780, { eol: false }), item("内容", LEFT + 200, 780)];
    expect(build([page(items)]).text).toBe("項目\n内容");
  });

  it("表のセルの中で折り返した行もつなぐ（セルを行ごとに左から描く PDF でも、列ごとにつなぐ）", () => {
    // 2 列の表。左の列は 100pt（10 字）、右の列は 200pt（20 字）。行の中の行送りは 14pt、表の行の間は 30pt
    const c1 = 60;
    const c2 = 200;
    const items = [
      item("教育デジタル基盤の整", c1, 700, { eol: false }),
      item("学校の端末とネットワークを一体で更新し、", c2, 700),
      item("備", c1, 686, { eol: false }),
      item("運用の負担を減らす。", c2, 686),
      item("人材", c1, 656, { eol: false }),
      item("研修を行う。", c2, 656),
    ];
    // 列の右端（その列のいちばん長い行）まで詰まった行が、すぐ下の同じ列の行とつながる
    expect(build([page(items)]).text.split("\n")).toEqual([
      "教育デジタル基盤の整備",
      "学校の端末とネットワークを一体で更新し、運用の負担を減らす。",
      "人材",
      "研修を行う。",
    ]);
  });

  it("本文より少し右にある表のセル（セルの余白の分）は、本文と別の列として、セルの右端まで詰まった行をつなぐ", () => {
    // 本文は左端 50pt・右端 545pt。表の左の列は、余白 4pt の分だけ右の 54pt から、幅 5 字（50pt）
    const items = [
      ...lines([FULL_JA, "終わり。"], { top: 780 }),
      item("情報セキュ", LEFT + 4, 700),
      item("リティ対策", LEFT + 4, 684),
      item("防災訓練の", LEFT + 4, 654),
      item("実施", LEFT + 4, 638),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual([`${FULL_JA}終わり。`, "情報セキュリティ対策", "防災訓練の実施"]);
  });

  it("縦書きはつながず、pdf.js の行末の印で区切る", () => {
    const items = [
      item("縦書きの", 500, 800, { vertical: true, eol: false }),
      item("一行目", 500, 760, { vertical: true }),
      item("二行目", 485, 800, { vertical: true }),
    ];
    expect(build([page(items)]).text).toBe("縦書きの一行目\n二行目");
  });
});

describe("buildPdfText: 読む順", () => {
  it("フォントごとにまとめて描いた PDF では、後から描いた題名・見出しを、位置に合わせて本文の前に入れる", () => {
    // 学校教育法（抄）の PDF と同じ描き方: 本文（10pt）を描いてから、見出し（13pt）、題名（20pt）を描く
    const items = [
      item("第一条この法律は、教育の目的を定める。", LEFT, 700),
      item("第二条学校は、国と地方公共団体が設ける。", LEFT, 684),
      item("第十条小学校は、基礎的な教育を行う。", LEFT, 600),
      item("第一章総則", LEFT + 10, 730, { size: 13 }),
      item("第二章小学校", LEFT + 10, 630, { size: 13 }),
      item("学校教育法（抄）", LEFT, 780, { size: 20 }),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual([
      "学校教育法（抄）",
      "第一章総則",
      "第一条この法律は、教育の目的を定める。",
      "第二条学校は、国と地方公共団体が設ける。",
      "第二章小学校",
      "第十条小学校は、基礎的な教育を行う。",
    ]);
  });

  it("後から描いた見出しの右の、同じ行の小さい字は、見出しの後に入れる", () => {
    const BODY_LINE = "第一条この法律は、教育の目的と理念を定め、国と地方公共団体の責務を明らかにする。";
    const items = [
      item(BODY_LINE, LEFT, 700),
      item("学校教育法（抄）", LEFT, 780, { size: 20 }),
      item("昭和二十二年法律第二十六号", 300, 784, { size: 8 }),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual(["学校教育法（抄）", "昭和二十二年法律第二十六号", BODY_LINE]);
  });

  it("段組みの右の段の上に後から描いた見出しは、入れる所がはっきりしないので動かさない（ページを描いた順のままにする）", () => {
    const items = [
      // 行の間を広くして、行をつながないようにする
      ...lines(["左の段の一行目。", "左の段の二行目。", "左の段の三行目。"], { top: 700, pitch: 40 }),
      ...lines(["右の段の一行目。", "右の段の二行目。"], { x: 320, top: 700, pitch: 40 }),
      item("右の段の見出し", 320, 730, { size: 13 }),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual([
      "左の段の一行目。",
      "左の段の二行目。",
      "左の段の三行目。",
      "右の段の一行目。",
      "右の段の二行目。",
      "右の段の見出し",
    ]);
  });

  it("動かすと、元の順の正しい前後が入れ替わるページ（見分けられなかったページ番号を先に描いたページ）は動かさない", () => {
    // 下の端のページ番号（ii）を先に描く。名前は表のように 2 列で、右の列（ii と横に重なる）だけが動くと、左の列と入れ替わる
    const items = [
      item("ii", 290, 30),
      item("事務", LEFT, 700, { eol: false }),
      item("新田浩史参事官", 250, 700),
      item("調査", LEFT, 660, { eol: false }),
      item("辻政俊調査員", 250, 660),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual(["ii", "事務", "新田浩史参事官", "調査", "辻政俊調査員"]);
  });
});

describe("buildPdfText: 読めないフォント", () => {
  const withFont = (it: PdfTextItem, font: string): PdfTextItem => ({ ...it, font });

  it("文字の対応表がなく、字の番号がそのまま文字になったフォントの断片は除く", () => {
    // pdf.js は CID をそのまま文字にする（U+0749 シリア文字・U+0F32 チベット文字・U+0898 アラビア文字など）
    const items = [
      withFont(item("学校教育法（抄）", LEFT, 780, { size: 20, eol: false }), "f1"),
      withFont(item("༹ࣵ", 320, 784, { size: 8, eol: false }), "f2"),
      withFont(item("݉༲࢘Ёథචເઙజ", 330, 784, { size: 8 }), "f2"),
      withFont(item("第一条この法律は、教育の目的を定める。", LEFT, 700), "f1"),
    ];
    expect(build([page(items)]).text).toBe("学校教育法（抄）\n第一条この法律は、教育の目的を定める。");
  });

  it("ロシア語・アラビア語・ギリシャ文字の数式など、同じ文字の範囲の字が続くフォントは除かない", () => {
    const items = [
      withFont(item("Образование и наука", LEFT, 780), "f1"),
      withFont(item("التعليم والعلوم", LEFT, 760), "f2"),
      withFont(item("α + β = γ", LEFT, 740), "f3"),
      withFont(item("English Ελληνικά Русский العربية हिन्दी", LEFT, 720), "f4"),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual([
      "Образование и наука",
      "التعليم والعلوم",
      "α + β = γ",
      "English Ελληνικά Русский العربية हिन्दी",
    ]);
  });
});

describe("buildPdfText: 制御文字", () => {
  it("空白の字が制御文字（U+0007）になるフォントでは、空白にする。制御文字だけの行は残さない", () => {
    // 学習指導要領解説のまえがき（ZenOMNR）: 「①　教育基本法…」の空白と、日付・署名の間の空白の字が U+0007 になる
    const items = [
      item("①\u0007", LEFT, 780, { eol: false }),
      item(" ", LEFT + 13, 780, { eol: false }),
      item("教育基本法を踏まえる。", LEFT + 20, 780),
      item("\u0007", LEFT, 760),
      item("平成29年７月", LEFT, 740),
      item("\u0007", LEFT, 720),
      item("文部科学省初等中等教育局長", LEFT, 700),
    ];
    expect(build([page(items)]).text.split("\n")).toEqual(["① 教育基本法を踏まえる。", "平成29年７月", "文部科学省初等中等教育局長"]);
  });

  it("行の中の制御文字も空白になり、日本語の字の間では詰める", () => {
    expect(build([page([item("学校\u0007教育\u001F法 Act\u0007One", LEFT, 780)])]).text).toBe("学校教育法 Act One");
  });
});

describe("buildPdfText: 表", () => {
  /**
   * 格子の罫線。xs は縦線の x（左から）、ys は横線の y（上から）。セルごとに辺を描く（Chrome の印刷と同じ）。
   * openRight・openBelow に「行,列」を入れたマスは、右・下の辺を描かない（結合セル）
   */
  function grid(xs: number[], ys: number[], { openRight = [] as string[], openBelow = [] as string[] } = {}): PdfRule[] {
    const rules: PdfRule[] = [];
    for (let r = 0; r < ys.length - 1; r++) {
      for (let c = 0; c < xs.length - 1; c++) {
        if (r === 0) rules.push({ horizontal: true, at: ys[0]!, from: xs[c]!, to: xs[c + 1]! });
        if (c === 0) rules.push({ horizontal: false, at: xs[0]!, from: ys[r + 1]!, to: ys[r]! });
        if (!openRight.includes(`${r},${c}`)) rules.push({ horizontal: false, at: xs[c + 1]!, from: ys[r + 1]!, to: ys[r]! });
        if (!openBelow.includes(`${r},${c}`)) rules.push({ horizontal: true, at: ys[r + 1]!, from: xs[c]!, to: xs[c + 1]! });
      }
    }
    return rules;
  }
  /** セルの文字（行を ⏎ でつなぐ。空のセルは ·）と結合 */
  const cells = (t: PdfTable) =>
    t.rows.map((row) => row.map((c) => (c.lines.join("⏎") || "·") + (c.rowSpan > 1 ? `[r${c.rowSpan}]` : "") + (c.colSpan > 1 ? `[c${c.colSpan}]` : "")));
  const tablesOf = (pages: PdfPageText[]) => build(pages).blocks.flat().filter((b): b is PdfTable => typeof b !== "string" && "rows" in b);
  /** 3 列 × 3 行の表（列の幅 100pt、行の高さ 20pt）。表の上に題名、下に注記 */
  const XS = [50, 150, 250, 350];
  const YS = [700, 680, 660, 640];
  const cellItem = (str: string, col: number, row: number) => item(str, XS[col]! + 5, YS[row + 1]! + 5, { eol: false });

  it("罫線で囲まれた表は、表の形（行とセル）にする。テキストではセルを 1 行ずつにし、表は上端の位置で読む順に入れる", () => {
    const items = [
      item("表の下の注記です。", LEFT, 600),
      cellItem("区分", 0, 0),
      cellItem("春", 1, 0),
      cellItem("秋", 2, 0),
      cellItem("国語", 0, 1),
      cellItem("306", 1, 1),
      cellItem("315", 2, 1),
      cellItem("算数", 0, 2),
      cellItem("136", 1, 2),
      item("別表第一", LEFT, 720),
    ];
    const result = build([{ view: VIEW, items, rules: grid(XS, YS) }]);
    expect(result.blocks[0]!.map((b) => (typeof b === "string" ? b : "rows" in b ? cells(b) : "図"))).toEqual([
      "別表第一",
      [["区分", "春", "秋"], ["国語", "306", "315"], ["算数", "136", "·"]],
      "表の下の注記です。",
    ]);
    expect(result.text).toBe("別表第一\n区分\n春\n秋\n国語\n306\n315\n算数\n136\n表の下の注記です。");
  });

  it("間に線のないマスは結合セルにする（HTML の表と同じく、その行から始まるセルだけを並べる）", () => {
    // 左上の 2 マスを横に、左の列の下 2 マスを縦に結合する
    const rules = grid(XS, YS, { openRight: ["0,0"], openBelow: ["1,0"] });
    const items = [cellItem("区分", 0, 0), cellItem("秋", 2, 0), cellItem("各教科", 0, 1), cellItem("306", 1, 1), cellItem("315", 2, 1), cellItem("136", 1, 2)];
    expect(tablesOf([{ view: VIEW, items, rules }]).map(cells)).toEqual([[["区分[c2]", "秋"], ["各教科[r2]", "306", "315"], ["136", "·"]]]);
  });

  it("セルをまたぐ断片は字ごとの位置で分け、字間を空けた語（国 語）とセルの中で折り返した行はつなぐ", () => {
    const items = [
      // 1 つの断片が 3 つのセルにまたがる（幅 300pt の 3 字）
      { ...item("春夏秋", 50, 685, { eol: false }), width: 300 },
      item("国", 55, 665, { eol: false }),
      item("語", 130, 665, { eol: false }),
      item("x", 160, 665, { eol: false }),
      item("y", 260, 665, { eol: false }),
      // 左のセルの中で折り返した 2 行（セルの幅いっぱいの行は次の行とつなぐ）
      item("各教科の授業", 55, 652, { size: 8, eol: false }),
      item("時数", 55, 643, { size: 8, eol: false }),
      item("1", 160, 645, { eol: false }),
      item("2", 260, 645, { eol: false }),
    ];
    expect(tablesOf([{ view: VIEW, items, rules: grid(XS, YS) }]).map(cells)).toEqual([[["春", "夏", "秋"], ["国語", "x", "y"], ["各教科の授業時数", "1", "2"]]]);
  });

  it("本文を囲む枠（1 列）・空のマスの多い図・回した文字の表・罫線のないページは、表にしない", () => {
    const body = [item("枠の中の本文の一行目です。", 60, 690), item("枠の中の本文の二行目です。", 60, 670)];
    // 本文を囲む枠と、見出しの下の区切り線（1 列 × 2 行）
    expect(tablesOf([{ view: VIEW, items: body, rules: grid([50, 550], [700, 680, 640]) }])).toEqual([]);
    // 9 マスのうち 2 つにしか文字がない（グラフ・図）
    expect(tablesOf([{ view: VIEW, items: [cellItem("10%", 0, 0), cellItem("20%", 1, 1)], rules: grid(XS, YS) }])).toEqual([]);
    // 文字を回した表（横向きのページ）
    const rotated = ["a", "b", "c", "d"].map((s, i) => ({ ...cellItem(s, i % 2, Math.floor(i / 2)), rotated: true }));
    expect(tablesOf([{ view: VIEW, items: rotated, rules: grid(XS, YS) }])).toEqual([]);
    expect(tablesOf([{ view: VIEW, items: [cellItem("a", 0, 0), cellItem("b", 1, 0), cellItem("c", 0, 1), cellItem("d", 1, 1)] }])).toEqual([]);
  });

  it("縦書きの見出しは見出しのセルに入れ、縦書きのセルにする。字の間の空白の断片だけが回してあっても表にする", () => {
    // 学習指導要領解説の授業時数の表（別表第１）。pdf.js の縦書きの断片は、y が上端、width が字の大きさ、height が下へ伸びる長さ。
    // 1 行目（高さ 80pt）の見出しは縦書きで、「外国語」は字ごとの断片の x が 0.02pt ずつずれ、字の間に回した空白の断片がある
    const xs = [50, 150, 250, 350];
    const ys = [760, 680, 660, 640];
    const v = (str: string, x: number, y: number): PdfTextItem => ({ str, x, y, width: SIZE, height: SIZE * [...str].length, hasEOL: false, vertical: true });
    const h = (str: string, col: number, row: number) => item(str, xs[col]! + 5, ys[row + 1]! + 5, { eol: false });
    const items = [
      h("区分", 0, 0),
      v("外国語活動", 195, 755),
      v("外", 295, 755),
      { ...item(" ", 292, 742, { eol: false }), rotated: true },
      v("国", 295.02, 740),
      { ...item(" ", 292, 727, { eol: false }), rotated: true },
      v("語", 295.04, 725),
      h("第1学年", 0, 1),
      h("34", 1, 1),
      h("第2学年", 0, 2),
      h("35", 1, 2),
      h("70", 2, 2),
    ];
    const pages = [{ view: VIEW, items, rules: grid(xs, ys) }];
    const [table] = tablesOf(pages);
    expect(cells(table!)).toEqual([["区分", "外国語活動", "外国語"], ["第1学年", "34", "·"], ["第2学年", "35", "70"]]);
    expect(table!.rows.map((row) => row.map((c) => !!c.vertical))).toEqual([[false, true, true], [false, false, false], [false, false, false]]);
    // 書体を付けるとき、縦書きの字の大きさは width（height は列の長さ）
    const styled = buildPdfText(pages, { includeHeaderFooter: false, styles: true }).blocks.flat().find((b): b is PdfTable => typeof b !== "string" && "rows" in b)!;
    expect(styled.rows[0]![1]!.runs![0]!.map((r) => r.style.size)).toEqual([SIZE]);
  });
});

describe("buildPdfText: 図", () => {
  /** ページの並び（行はそのまま、図は「図 x0,y0,x1,y1」、表は「表」） */
  const blocksOf = (pages: PdfPageText[]) =>
    build(pages).blocks.map((bs) => bs.map((b) => (typeof b === "string" ? b : "box" in b ? `図 ${b.box.map(Math.round).join(",")}` : "表")));
  const withImages = (items: PdfTextItem[], images: PdfBox[]): PdfPageText => ({ view: VIEW, items, images });

  it("図は、左右が重なり、図の上端より下にある最初の行の前に置く。テキストには何も足さない", () => {
    const items = [item("本モデルの連携の概要を下図に示す。", LEFT, 700), item("図 4-1 各システムの連携概要", 200, 480), item("4.1 本モデルの位置づけ", LEFT, 440)];
    const result = build([withImages(items, [[LEFT, 500, 540, 690]])]);
    expect(blocksOf([withImages(items, [[LEFT, 500, 540, 690]])])).toEqual([
      ["本モデルの連携の概要を下図に示す。", "図 50,500,540,690", "図 4-1 各システムの連携概要", "4.1 本モデルの位置づけ"],
    ]);
    expect(result.text).toBe(build([page(items)]).text);
  });

  it("接する画像（帯に切った絵）は 1 つの図にまとめ、小さな画像・ページを覆う画像は図にしない", () => {
    const items = [item("写真の説明です。", LEFT, 760)];
    const strips: PdfBox[] = [[100, 600, 300, 650], [100, 550, 300, 600], [100, 500, 300, 551]];
    const icon: PdfBox = [400, 700, 420, 720];
    const background: PdfBox = [0, 0, 595, 842];
    expect(blocksOf([withImages(items, [...strips, icon, background])])).toEqual([["写真の説明です。", "図 100,500,300,650"]]);
  });

  it("多くのページの同じ位置にある画像（ロゴ）は図にしない。下に重なる行のない図はページの終わりに置く", () => {
    const logo: PdfBox = [480, 770, 560, 820];
    const pages = [1, 2, 3].map((n) =>
      withImages([item(`第${n}章の題`, LEFT, 600 - n * 40), item(`第${n}章の本文です。`, LEFT, 580 - n * 40)], n === 2 ? [logo, [300, 300, 540, 500]] : [logo]),
    );
    expect(blocksOf(pages)).toEqual([
      ["第1章の題", "第1章の本文です。"],
      ["第2章の題", "第2章の本文です。", "図 300,300,540,500"],
      ["第3章の題", "第3章の本文です。"],
    ]);
  });

  it("図の下の表は、図の後に置く", () => {
    const XS = [50, 150, 250];
    const YS = [500, 480, 460];
    const rules: PdfRule[] = [
      ...YS.map((y) => ({ horizontal: true, at: y, from: XS[0]!, to: XS[2]! })),
      ...XS.map((x) => ({ horizontal: false, at: x, from: YS[2]!, to: YS[0]! })),
    ];
    const items = [
      item("図と表の例", LEFT, 760),
      ...["区分", "春", "国語", "306"].map((str, k) => item(str, XS[k % 2]! + 5, YS[Math.floor(k / 2) + 1]! + 5, { eol: false })),
    ];
    expect(blocksOf([{ view: VIEW, items, rules, images: [[LEFT, 520, 300, 740]] }])).toEqual([["図と表の例", "図 50,520,300,740", "表"]]);
  });

  /**
   * 線で描いた工程表。見出しの列（50〜110）と 6 か月の列（幅 60pt）、月の行と 3 つの工程の行。罫線は外枠の幅いっぱいに引く。
   * cells は [文字, x, y]
   */
  const GANTT_XS = [50, 110, 170, 230, 290, 350, 410, 470];
  const GANTT_YS = [700, 680, 640, 600, 560];
  const ganttRules: PdfRule[] = [
    ...GANTT_YS.map((y) => ({ horizontal: true, at: y, from: GANTT_XS[0]!, to: GANTT_XS.at(-1)! })),
    ...GANTT_XS.map((x) => ({ horizontal: false, at: x, from: GANTT_YS.at(-1)!, to: GANTT_YS[0]! })),
  ];
  const gantt = (cells: [string, number, number][]): PdfPageText => ({
    view: VIEW,
    items: [item("工程は次のとおりです。", LEFT, 760), ...cells.map(([s, x, y]) => item(s, x, y)), item("工程は変わることがあります。", LEFT, 520)],
    rules: ganttRules,
  });
  const months = ["４月", "５月", "６月", "７月", "８月", "９月"].map((s, k): [string, number, number] => [s, GANTT_XS[k + 1]! + 5, 685]);

  it("線で描いた図（マスの多くが空の格子。工程表）は図にし、中の文字は行ごとに見出しの後へ左から並べ、縦に続く字はつなぐ", () => {
    const result = build([
      gantt([
        ["工程", 55, 685],
        ...months,
        ["設計", 55, 660],
        ["準備", 120, 665],
        ["開発", 55, 620],
        ["開発した", 235, 625],
        ["機能", 235, 614],
        ["試験", 55, 580],
      ]),
    ]);
    const figure = result.blocks[0]![1] as PdfFigure;
    expect(result.blocks[0]!.map((b) => (typeof b === "string" ? b : "box" in b ? "図" : "表"))).toEqual(["工程は次のとおりです。", "図", "工程は変わることがあります。"]);
    // 外枠は線の外枠に、線の太さの分の余白を足したもの
    expect(figure.box).toEqual([48, 558, 472, 702]);
    expect(figure.texts!.map((t) => t.text)).toEqual(["工程", ...months.map(([s]) => s), "設計", "準備", "開発", "開発した機能", "試験"]);
    // 2 行のまとまりは外枠を合わせ、行の高さ（基準線の間 11pt ÷ 字の大きさ 10pt）を持つ
    const joined = figure.texts!.find((t) => t.text === "開発した機能")!;
    expect(joined.box.map((v) => Math.round(v * 10) / 10)).toEqual([235, 612.8, 275, 633.8]);
    expect(joined.lineHeight).toBeCloseTo(1.1);
    // テキストには図の中の文字を 1 まとまりずつ行にして入れる（数は図にしないときと同じ字）
    expect(result.text).toBe(["工程は次のとおりです。", ...figure.texts!.map((t) => t.text), "工程は変わることがあります。"].join("\n"));
  });

  it("文字の多い格子（文章を入れた表）・マスの半分以上に文字のある格子（表）は、線で描いた図にしない", () => {
    const sentence = "児童の発達の段階を考慮して指導する。";
    const wordy = build([gantt([["総則", 55, 685], [sentence, 115, 665], [sentence, 115, 625], [sentence, 115, 585]])]);
    expect(wordy.blocks[0]!.some((b) => typeof b !== "string" && "box" in b)).toBe(false);
    const full = build([gantt(GANTT_YS.slice(1).flatMap((y, r) => GANTT_XS.slice(0, -1).map((x, c): [string, number, number] => [`${r}${c}`, x + 5, y + 5])))]);
    expect(full.blocks[0]!.filter((b) => typeof b !== "string").map((b) => ("box" in b ? "図" : "表"))).toEqual(["表"]);
  });

  it("横に置いた図（4 分の 1 回しの字と、まわりの形）は図にし、中の字は字の向きで行にして、ページの座標と回した向きを付ける", () => {
    /** 反時計回りに 90 度回した字（下から上へ書く。x が基準線、y が字の始め） */
    const turned = (str: string, x: number, y: number) => ({ ...item(str, x, y), rotated: true, turn: 90 as const });
    const result = build([
      {
        view: VIEW,
        items: [
          item("構成図は次のとおりです。", LEFT, 760),
          turned("問題情報管理", 200, 500),
          turned("システム", 211, 500),
          turned("受検", 300, 300),
          turned("テスト結果の確認", 311, 300),
          turned("教員", 350, 600),
          item("以上です。", LEFT, 200),
        ],
        // 図の枠（曲線の角の枠も、描いた形の外枠として入る）
        shapes: [[150, 250, 400, 650]],
      },
    ]);
    const blocks = result.blocks[0]!;
    expect(blocks.map((b) => (typeof b === "string" ? b : "box" in b ? "図" : "表"))).toEqual(["構成図は次のとおりです。", "図", "以上です。"]);
    const figure = blocks[1] as PdfFigure;
    expect(figure.box).toEqual([148, 248, 402, 652]);
    // 字の向きで見た左（ページの下）から。並べた語（「受検」「テスト結果の確認」）は分け、折り返した名前はつなぐ
    expect(figure.texts!.map((t) => t.text)).toEqual(["受検", "テスト結果の確認", "問題情報管理システム", "教員"]);
    const name = figure.texts![2]!;
    expect(name.turn).toBe(90);
    expect(name.box.map((v) => Math.round(v * 10) / 10)).toEqual([191.2, 500, 212.2, 560]);
    expect(name.origin!.map((v) => Math.round(v * 10) / 10)).toEqual([191.2, 500]);
    expect(name.width).toBe(60);
    expect(name.lineHeight).toBeCloseTo(1.1);
    expect(result.text).toBe(["構成図は次のとおりです。", ...figure.texts!.map((t) => t.text), "以上です。"].join("\n"));
  });

  it("回した字が 2 つまでのページ（余白の印など）は、横に置いた図にしない", () => {
    const turned = (str: string, x: number, y: number) => ({ ...item(str, x, y), rotated: true, turn: 90 as const });
    const result = build([{ view: VIEW, items: [item("本文です。", LEFT, 760), turned("arXiv:2101.00001", 30, 300), turned("1 Jan 2021", 41, 300)], shapes: [[20, 200, 400, 650]] }]);
    expect(result.blocks[0]!.some((b) => typeof b !== "string" && "box" in b)).toBe(false);
  });

  it("線で描いた図に重なる画像は、線で描いた図に含める", () => {
    const result = build([{ ...gantt([["工程", 55, 685], ...months, ["設計", 55, 660]]), images: [[300, 570, 520, 620]] }]);
    const figures = result.blocks[0]!.filter((b): b is PdfFigure => typeof b !== "string" && "box" in b);
    expect(figures.map((f) => f.box)).toEqual([[48, 558, 520, 702]]);
  });
});

describe("buildPdfText: ヘッダー・フッター・ページ番号", () => {
  /** 本文の 1 行目（ページごとに違う。数字だけが違う行は、ページ番号と同じく同じ行とみなすので使わない） */
  const BODY = ["春の行事です。", "夏の行事です。", "秋の行事です。", "冬の行事です。"];
  /** 上に題名、下にページ番号（- n -）、本文 1 行のページ */
  const withHeaderFooter = (n: number) => page([item("令和8年度　報告書", LEFT, 815), item(BODY[n - 1]!, LEFT, 780), item(`- ${n} -`, 290, 30)]);

  it("多くのページの上下の端の同じ位置にある行は、既定では数えない。ページ番号は数字だけ違ってもよい", () => {
    const pages = [1, 2, 3, 4].map((n) => withHeaderFooter(n));
    const result = build(pages);
    expect(result.text).toBe(BODY.join("\n"));
    expect(result.headerFooterLines).toBe(8);
    // ページごとの行（ビューアーが本文の外に置く）。含める設定でも同じ
    expect(result.headerFooter).toEqual([1, 2, 3, 4].map((n) => ["令和8年度　報告書", `- ${n} -`]));
    expect(build(pages, true).headerFooter).toEqual(result.headerFooter);
  });

  it("含める設定では、元の位置に残す（つなぎ直さない）", () => {
    const pages = [1, 2, 3].map((n) => withHeaderFooter(n));
    expect(build(pages, true).text.split("\n").slice(0, 3)).toEqual(["令和8年度　報告書", "春の行事です。", "- 1 -"]);
  });

  it("2 ページ以下の PDF では見分けない", () => {
    const result = build([withHeaderFooter(1), withHeaderFooter(2)]);
    expect(result.headerFooterLines).toBe(0);
    expect(result.headerFooter).toEqual([[], []]);
    expect(result.text).toContain("令和8年度　報告書");
  });

  it("一部のページだけ（40% 未満）にある行と、端から 3 つ目より内側の行は、ヘッダー・フッターにしない", () => {
    const pages = [1, 2, 3, 4, 5, 6].map((n) =>
      page([
        item(n === 2 ? "目次" : "報告書", LEFT, 815), // 「目次」は 2 ページ目だけ
        item("第1部", LEFT, 800), // 端から 2 つ目の行
        item("同じ本文の行", LEFT, 785), // 端から 3 つ目の行（同じ文字・同じ位置でも本文）
        item(`${n}`, 290, 30),
      ]),
    );
    const result = build(pages);
    const lines = result.text.split("\n");
    expect(lines.filter((l) => l === "目次")).toHaveLength(1);
    expect(lines.filter((l) => l === "同じ本文の行")).toHaveLength(6);
    expect(lines.some((l) => /^(?:\d|報告書|第1部)$/.test(l))).toBe(false);
    expect(result.headerFooterLines).toBe(5 + 6 + 6);
  });
});

describe("fileNameOf", () => {
  it("URL のファイル名（エンコードを戻す）", () => {
    expect(fileNameOf("https://example.com/a/teigen2026_261027.pdf?x=1")).toBe("teigen2026_261027.pdf");
    expect(fileNameOf("https://example.com/%E8%B3%87%E6%96%99.pdf")).toBe("資料.pdf");
    expect(fileNameOf("not a url")).toBe("");
  });
});
