// Phase 13・18: 単語のタブ（spec 13 章・13.1・13.3）。用語辞書の読み込み、照合、複合語の自動まとめ、用語の単位への区切り、
// 複合語・用語の中の出現。

import { beforeAll, describe, expect, it } from "vitest";
import { aggregate, DEFAULT_COUNT_OPTIONS, type CountOptions } from "@/src/core/word/aggregate";
import { analyzeText } from "@/src/core/word/analyze";
import { csvTabLabel, exportRows } from "@/src/core/word/export";
import { enPos } from "@/src/core/word/pos";
import { appendTerm, buildTerms, hasForm, matchTerms, normalizeForm, parseDictionary, TERM_LIMITS, type TermOptions } from "@/src/core/word/terms";
import { spellingMerge } from "@/src/core/word/spelling";
import type { TokenTable } from "@/src/core/word/token-table";
import { aggregateUnits, unitOccurrences } from "@/src/core/word/units";
import { loadAnalyzers } from "./analyzers";

let table: (text: string) => TokenTable;
beforeAll(async () => {
  const analyzers = await loadAnalyzers();
  table = (text) => analyzeText(text, analyzers);
});

const AUTO: TermOptions = { autoCompounds: true };

/** 用語別の集計（行と、用語の単位） */
function termsOf(text: string, dictText = "", opts: CountOptions = DEFAULT_COUNT_OPTIONS, termOpts: TermOptions = AUTO) {
  const t = table(text);
  const dict = parseDictionary(dictText);
  const units = buildTerms(t, dict, matchTerms(t, text, dict), opts, termOpts);
  return { t, units, ...aggregateUnits(t, units, { display: "sub" }) };
}

/** 用語別の行を「用語:回数:品詞」の形で */
function rows(text: string, dictText = "", opts?: CountOptions, termOpts?: TermOptions): string[] {
  return termsOf(text, dictText, opts, termOpts).rows.map((r) => `${r.key}:${r.count}:${r.pos}`);
}

describe("用語辞書の読み込み（spec 14.1）", () => {
  it("1 行に 1 用語。表記は , か ， で区切り、# で始まる行と空行は読み飛ばし、前後の空白を取り除く", () => {
    const dict = parseDictionary("# 略語と正式名\nAI, artificial intelligence ,人工知能\n\n  DX，デジタルトランスフォーメーション  \n教育政策\n");
    expect(dict.terms.map((t) => [t.name, t.forms, t.line])).toEqual([
      ["AI", ["AI", "artificial intelligence", "人工知能"], 2],
      ["DX", ["DX", "デジタルトランスフォーメーション"], 4],
      ["教育政策", ["教育政策"], 5],
    ]);
    expect(dict.formCount).toBe(6);
    expect(dict.issues).toEqual([]);
    expect(dict.overLimit).toBeNull();
  });

  it("同じ表記（全角・半角、大文字・小文字、空白の数を区別しない）が 2 つの行にあれば、後の行の表記を無視して知らせる", () => {
    const dict = parseDictionary("AI, A.I.\nai\n人工知能, ＡＩ\nlearning analytics\nlearning  Analytics, LA, LA");
    expect(dict.terms.map((t) => t.forms)).toEqual([["AI", "A.I."], ["人工知能"], ["learning analytics"], ["LA"]]);
    expect(dict.issues).toEqual([
      { line: 2, message: "「ai」は 1 行目にもあります" },
      { line: 3, message: "「ＡＩ」は 1 行目にもあります" },
      { line: 5, message: "「learning Analytics」は 4 行目にもあります" },
      { line: 5, message: "「LA」が同じ行に 2 回あります" },
    ]);
    // 代表の表記が重なったら、次の表記が代表になる
    expect(dict.terms[3]!.name).toBe("LA");
  });

  it("上限（2,000 行・200 KB）を超えたら保存できない", () => {
    expect(parseDictionary("語\n".repeat(TERM_LIMITS.lines)).overLimit).toBeNull();
    expect(parseDictionary("語\n".repeat(TERM_LIMITS.lines + 1)).overLimit).toContain("行が多すぎます");
    expect(parseDictionary("あ".repeat(70_000)).overLimit).toContain("大きすぎます");
  });

  it("登録: 同じ表記があるかを調べ、末尾に 1 行足す", () => {
    const dict = parseDictionary("AI, 人工知能");
    expect(hasForm(dict, "ａｉ")).toBe(true);
    expect(hasForm(dict, "教育政策")).toBe(false);
    expect(appendTerm("AI, 人工知能", "教育政策")).toBe("AI, 人工知能\n教育政策\n");
    expect(appendTerm("", "教育政策")).toBe("教育政策\n");
    expect(normalizeForm(" Learning　ＡＮＡＬＹＴＩＣＳ ")).toBe("learning analytics");
  });
});

describe("照合（spec 14.2）", () => {
  const AI = "AI, artificial intelligence, 人工知能";

  it("AI・artificial intelligence・人工知能 を 1 つの用語として数え、表記の内訳に本文の文字列を出す", () => {
    const { rows } = termsOf("AI is everywhere. Artificial intelligence and 人工知能 matter. AI helps.", AI);
    const ai = rows.find((r) => r.key === "AI")!;
    expect(ai).toMatchObject({ count: 4, pos: "用語" });
    expect(ai.breakdown!.map((b) => `${b.surface}:${b.count}`)).toEqual(["AI:2", "Artificial intelligence:1", "人工知能:1"]);
  });

  it("語の途中で始まる・終わる一致は数えない（AI と AIM、art と artificial）", () => {
    const r = rows("AIM high. AI wins.", AI);
    expect(r.filter((x) => x.endsWith(":用語"))).toEqual(["AI:1:用語"]);
    expect(r.some((x) => x.startsWith("AIM:"))).toBe(true); // AIM は 1 語として数える
    expect(rows("artificial art.", "art").filter((x) => x.endsWith(":用語"))).toEqual(["art:1:用語"]);
  });

  it("全角・半角と大文字・小文字を区別しない。表記の中の空白は 1 字以上の空白に一致し、改行には一致しない", () => {
    expect(rows("ＡＩとai。", AI).filter((x) => x.endsWith(":用語"))).toEqual(["AI:2:用語"]);
    expect(rows("artificial  intelligence. artificial　intelligence.", AI).filter((x) => x.endsWith(":用語"))).toEqual(["AI:2:用語"]);
    expect(rows("artificial\nintelligence", AI).filter((x) => x.endsWith(":用語"))).toEqual([]);
  });

  it("重なるときは左から長い一致を優先する（artificial intelligence の中の intelligence は数えない）", () => {
    const r = rows("artificial intelligence and intelligence.", "artificial intelligence\nintelligence");
    expect(r.filter((x) => x.endsWith(":用語"))).toEqual(["artificial intelligence:1:用語", "intelligence:1:用語"]);
  });

  it("一致の中の語は、1 語としても複合語としても数えない。機能語の設定にかかわらず数える", () => {
    expect(rows("教育の政策と教育の政策。", "教育の政策")).toEqual(["教育の政策:2:用語"]);
  });

  it("ハイライトは一致の範囲全体（語の外の記号も含む）", () => {
    const text = "C++ と C++ を使う。";
    const { t, units, rows: r } = termsOf(text, "C++");
    const row = r.find((x) => x.key === "C++")!;
    const iv = unitOccurrences(t, units, row.keyId);
    expect([text.slice(iv[0], iv[1]), text.slice(iv[2], iv[3])]).toEqual(["C++", "C++"]);
  });
});

describe("複合語の自動まとめ（spec 13.2）", () => {
  const compounds = (text: string, termOpts?: TermOptions) => rows(text, "", undefined, termOpts).filter((r) => r.endsWith(":複合語"));

  it("2 回以上出る、名詞などの並びをまとめる（教育政策・再教育・情報化社会・葛飾区・教育DX・重要課題・natural language processing）", () => {
    const ja = "教育政策を進める。再教育を受ける。情報化社会の課題。葛飾区に住む。教育DXを進める。重要課題がある。";
    expect(compounds(ja + ja)).toEqual(["教育政策:2:複合語", "再教育:2:複合語", "情報化社会:2:複合語", "葛飾区:2:複合語", "教育DX:2:複合語", "重要課題:2:複合語"]);
    const en = "Natural language processing is fun. The education policy works. ";
    expect(compounds(en + en.toLowerCase())).toEqual(["Natural language processing:2:複合語", "education policy:2:複合語"]);
  });

  it("まとめない: 田中さん・2026年度・1 回だけの並び・7 語以上の並び・読点をはさむ並び", () => {
    expect(compounds("田中さんと会う。田中さんと会う。2026年度の計画。2026年度の計画。")).toEqual([]);
    expect(compounds("教育政策を進める。")).toEqual([]);
    expect(compounds("国際教育政策研究所運営委員会報告書を読む。国際教育政策研究所運営委員会報告書を読む。")).toEqual([]);
    expect(compounds("教育、政策。教育、政策。")).toEqual([]);
  });

  it("日本語の語どうしの間に空白があれば区切る。英語の語は空白でつなぐ", () => {
    expect(compounds("改訂新版 世界の本。改訂新版 世界の本。")).toEqual(["改訂新版:2:複合語"]);
    expect(compounds("New York is big. New York is old.")).toEqual(["New York:2:複合語"]);
  });

  it("数字だけの語は、英語の解析器が固有名詞にしても数とする（引用の中の年が「2024年」の複合語にならないように）", () => {
    expect(enPos("PROPN", "2024")).toEqual({ kind: 2, label: "数" });
    expect(enPos("NUM", "1,000")).toEqual({ kind: 2, label: "数" });
    expect(enPos("ADJ", "19th")).toEqual({ kind: 2, label: "数" }); // 序数（spec 9.5）
  });

  it("複合語の中の語は 1 語として数えない。1 回だけの並びはばらして 1 語ずつ数える", () => {
    expect(rows("教育政策と教育政策と教育。")).toEqual(["教育政策:2:複合語", "教育:1:名詞"]);
    expect(rows("教育政策と教育。")).toEqual(["教育:2:名詞", "政策:1:名詞"]);
  });

  it("設定「複合語を自動でまとめる」をオフにすると、まとめない", () => {
    expect(compounds("教育政策と教育政策。", { autoCompounds: false })).toEqual([]);
  });
});

describe("用語別の一覧（spec 13.1）", () => {
  it("辞書 → 複合語 → 1 語の順に区切る。延べ数は用語の単位の数、ヘッダーの延べ語数は単語の数", () => {
    const { rows: r, summary } = termsOf("人工知能と教育政策。人工知能と教育政策と教育。", "AI, 人工知能");
    expect(r.map((x) => `${x.key}:${x.count}:${x.pos}`)).toEqual(["AI:2:用語", "教育政策:2:複合語", "教育:1:名詞"]);
    expect(summary.total).toBe(5);
    expect(summary.ja).toBe(9); // 人工 知能 教育 政策 ×2 ＋ 教育
  });

  it("言語の絞り込み: 日本語の語を含む用語の単位は日本語", () => {
    const text = "AI and 人工知能。教育DXと教育DX。";
    expect(rows(text, "AI, 人工知能", { ...DEFAULT_COUNT_OPTIONS, lang: "en" })).toEqual(["AI:1:用語"]);
    expect(rows(text, "AI, 人工知能", { ...DEFAULT_COUNT_OPTIONS, lang: "ja" })).toEqual(["教育DX:2:複合語", "AI:1:用語"]);
  });

  it("コピー・CSV の列: 順位, 単語, 種類, 品詞, 言語, 回数, 割合, 表記の内訳, 複合語・用語の中の回数・内訳", () => {
    const { rows: r, summary } = termsOf("AI と人工知能と教育政策と教育政策と教育。", "AI, 人工知能");
    expect(exportRows(r, "words", summary.total)).toEqual([
      ["順位", "単語", "種類", "品詞", "言語", "回数", "割合", "表記の内訳", "複合語・用語の中の回数", "複合語・用語の中の内訳"],
      ["1", "AI", "辞書", "用語", "英語", "2", "40.0%", "AI:1 人工知能:1", "0", ""],
      ["2", "教育政策", "複合語", "複合語", "日本語", "2", "40.0%", "教育政策:2", "0", ""],
      ["3", "教育", "単語", "名詞", "日本語", "1", "20.0%", "教育:1", "2", "教育政策:2"],
    ]);
    expect(csvTabLabel("words")).toBe("単語");
  });
});

describe("単語のタブ（spec 13.1）", () => {
  it("複合語をまとめず、辞書が空なら、見出し語の集計（aggregate.ts）と同じ結果になる", () => {
    const text = "dogs dog dogs. A dog and dogs. 計画を進めた。計画を進める。教育DXでは learning analytics を活用する。子どもと子供。髙橋と高橋。";
    const t = table(text);
    const empty = parseDictionary("");
    const ALL: CountOptions = { includeFunction: true, includeNumbers: true, lang: "all" };
    for (const merge of [null, spellingMerge(t)]) {
      for (const opts of [DEFAULT_COUNT_OPTIONS, ALL, { ...ALL, lang: "ja" as const }, { ...DEFAULT_COUNT_OPTIONS, lang: "en" as const }]) {
        const a = aggregate(t, "lemma", opts, merge);
        const u = aggregateUnits(t, buildTerms(t, empty, [], opts, { autoCompounds: false, lemmaMerge: merge }), { display: "sub" });
        const pick = (r: (typeof a.rows)[number]) => ({ rank: r.rank, key: r.key, count: r.count, pos: r.pos, lang: r.lang, firstStart: r.firstStart, merged: r.merged });
        expect(u.rows.map(pick)).toEqual(a.rows.map(pick));
        expect(u.rows.map((r) => r.breakdown?.map((b) => `${b.surface}:${b.count}`))).toEqual(a.rows.map((r) => r.breakdown?.map((b) => `${b.surface}:${b.count}`)));
        expect(u.summary).toEqual(a.summary);
      }
    }
  });
});

describe("複合語・用語の中の出現（spec 13.3）", () => {
  /** 行の「複合語・用語の中」を「回数 = 複合語:回数 …」の形で */
  const insideOf = (text: string, word: string, dictText = "", opts?: CountOptions, termOpts?: TermOptions) => {
    const row = termsOf(text, dictText, opts, termOpts).rows.find((r) => r.key === word);
    return row?.inside ? `${row.insideCount} = ${row.inside.map((x) => `${x.key}:${x.count}`).join(" ")}` : undefined;
  };

  it("1 語の行に、その語を含む複合語と回数を出す（回数の多い順）", () => {
    const text = "気候変動と気候変動と気候変動。気候変化と気候変化。気候の話。";
    expect(insideOf(text, "気候")).toBe("5 = 気候変動:3 気候変化:2");
    // 複合語の中にしか出ない語は行がない
    expect(termsOf(text).rows.some((r) => r.key === "変動")).toBe(false);
  });

  it("入れ子の複合語: 温暖化 の行に 地球温暖化 の中の回数を出す", () => {
    const text = "地球温暖化と地球温暖化。温暖化と温暖化の進行。";
    const { rows: r } = termsOf(text);
    expect(r.map((x) => `${x.key}:${x.count}`)).toContain("温暖化:2");
    expect(insideOf(text, "温暖化")).toBe("2 = 地球温暖化:2");
  });

  it("辞書の用語の中も数える。複合語の中に出ない語には付けない", () => {
    const text = "人工知能の研究。知能の話。人工知能の応用。";
    expect(insideOf(text, "知能", "AI, 人工知能")).toBe("2 = AI:2");
    expect(insideOf(text, "研究", "AI, 人工知能")).toBeUndefined();
  });

  it("言語の絞り込みでは、表示する複合語・用語の中だけを数える", () => {
    const text = "climate policy and climate policy. policy. 教育DXと教育DX。教育。";
    expect(insideOf(text, "policy", "", { ...DEFAULT_COUNT_OPTIONS, lang: "en" })).toBe("2 = climate policy:2");
    expect(insideOf(text, "教育", "", { ...DEFAULT_COUNT_OPTIONS, lang: "ja" })).toBe("2 = 教育DX:2");
  });

  it("表記ゆれをまとめるときは、まとめた見出し語で数える", () => {
    const text = "子ども食堂と子供食堂。子どもの話。";
    const t = table(text);
    const units = buildTerms(t, parseDictionary(""), [], DEFAULT_COUNT_OPTIONS, { autoCompounds: true, lemmaMerge: spellingMerge(t) });
    const row = aggregateUnits(t, units, { display: "sub" }).rows.find((r) => r.key === "子ども")!;
    expect(row.insideCount).toBe(2);
    expect(row.inside!.map((x) => `${x.key}:${x.count}`)).toEqual(["子ども食堂:2"]);
  });

  it("複合語をまとめないときは付けない", () => {
    expect(insideOf("気候変動と気候変動。気候。", "気候", "", undefined, { autoCompounds: false })).toBeUndefined();
  });
});
