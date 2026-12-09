// Phase 10: 表記の統合（spec 13.4）。表記ゆれ・異体字のまとめと、まとめた行の集計・絞り込み・出現の位置・コピーの列。

import { beforeAll, describe, expect, it } from "vitest";
import { aggregate, DEFAULT_COUNT_OPTIONS, filterRows, occurrences, type CountOptions, type TokenMode } from "@/src/core/word/aggregate";
import { analyzeText } from "@/src/core/word/analyze";
import { exportRows } from "@/src/core/word/export";
import { spellingMerge } from "@/src/core/word/spelling";
import type { TokenTable } from "@/src/core/word/token-table";
import { loadAnalyzers } from "./analyzers";

let table: (text: string) => TokenTable;
beforeAll(async () => {
  const analyzers = await loadAnalyzers();
  table = (text) => analyzeText(text, analyzers);
});

const ALL: CountOptions = { includeFunction: true, includeNumbers: true, lang: "all" };

/** 表記ゆれをまとめた見出し語別の行を「見出し語:回数[まとめた見出し語]」の形で */
function lemmaRows(text: string, opts = DEFAULT_COUNT_OPTIONS): string[] {
  const t = table(text);
  return aggregate(t, "lemma", opts, spellingMerge(t)).rows.map((r) => `${r.key}:${r.count}${r.merged ? `[${r.merged.join(",")}]` : ""}`);
}

describe("表記ゆれをまとめる（spec 13.4）", () => {
  it("漢字とかな: 子ども・子供（回数の多いものを行の見出し語にする）", () => {
    expect(lemmaRows("子どもと子供と子供。")).toEqual(["子供:3[子供,子ども]"]);
  });

  it("送り仮名: 取扱い・取り扱い・取扱、取り扱う・取扱う", () => {
    expect(lemmaRows("取扱いに注意。取り扱いに注意。取扱に注意。")).toEqual(["取扱い:3[取扱い,取り扱い,取扱]", "注意:3"]);
    expect(lemmaRows("取り扱う。取扱う。")).toEqual(["取り扱う:2[取り扱う,取扱う]"]);
  });

  it("ひらがなと漢字: りんご・林檎（カタカナの リンゴ は入れない）。できる・出来る（機能語を含めたとき）", () => {
    expect(lemmaRows("りんごとリンゴと林檎。")).toEqual(["りんご:2[りんご,林檎]", "リンゴ:1"]);
    // できる は既定の除外語（機能語）なので、機能語を含めたときにまとめて数える
    expect(lemmaRows("できる。出来る。", ALL)).toEqual(["できる:2[できる,出来る]"]);
  });

  it("あいまいなときはまとめない: かえる に対して 帰る と 変える がある。漢字の違う語どうしはまとめない", () => {
    expect(lemmaRows("家にかえる。家に帰る。色を変える。")).toEqual(["家:2", "かえる:1", "帰る:1", "色:1", "変える:1"]);
    // 含む側が 1 つだけなら、読みが同じなのでまとめる（意味の違いは判定しない）
    expect(lemmaRows("家にかえる。家に帰る。")).toEqual(["家:2", "かえる:2[かえる,帰る]"]);
  });

  it("入れないもの: 2 字以下のひらがなの名詞（はし・橋）、カタカナと漢字（キジ・生地）、固有名詞、機能語（は・派）", () => {
    expect(lemmaRows("はしと橋。")).toEqual(["はし:1", "橋:1"]);
    expect(lemmaRows("キジと生地。")).toEqual(["キジ:1", "生地:1"]);
    expect(lemmaRows("マツダと松田。")).toEqual(["マツダ:1", "松田:1"]);
    expect(lemmaRows("私は派に入る。", ALL).filter((r) => r.includes("["))).toEqual([]);
  });

  it("長音符: サーバー・サーバ、コンピューター・コンピュータ", () => {
    expect(lemmaRows("サーバーとサーバとコンピューターとコンピュータ。")).toEqual(["サーバー:2[サーバー,サーバ]", "コンピューター:2[コンピューター,コンピュータ]"]);
  });

  it("英語のハイフン: e-mail・email。大文字・小文字の違いはまとめない（the・THE、IT・it）", () => {
    expect(lemmaRows("e-mail and email.")).toEqual(["e-mail:2[e-mail,email]"]);
    expect(lemmaRows("IT is it. The THE.", ALL).filter((r) => r.includes("["))).toEqual([]);
  });

  it("見出し語別では異体字はいつもまとまる（spec 9.3.1）。表記の内訳に元の表記が出る", () => {
    const t = table("髙橋と高橋");
    const [row] = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS).rows;
    expect(row).toMatchObject({ key: "高橋", count: 2 });
    expect(row!.merged).toBeUndefined();
    expect(row!.breakdown!.map((b) => b.surface)).toEqual(["髙橋", "高橋"]);
  });

  it("出現の位置: まとめた行はすべての見出し語の出現。内訳の表記を選ぶとその表記だけ", () => {
    const text = "子どもと子供と子供。";
    const t = table(text);
    const merge = spellingMerge(t);
    const [row] = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS, merge).rows;
    const at = (iv: number[]) => iv.filter((_, i) => i % 2 === 0).map((s, i) => text.slice(s, iv[i * 2 + 1]));
    expect(at(occurrences(t, "lemma", row!.keyId, DEFAULT_COUNT_OPTIONS, undefined, merge))).toEqual(["子ども", "子供", "子供"]);
    const kodomo = row!.breakdown!.find((b) => b.surface === "子ども")!;
    expect(at(occurrences(t, "lemma", row!.keyId, DEFAULT_COUNT_OPTIONS, kodomo.surfaceId, merge))).toEqual(["子ども"]);
  });
});

describe("設定がオフのとき・絞り込み・コピーの列（spec 13.4）", () => {
  it("まとめないときは、今までと同じ結果", () => {
    const text = "子どもと子供。葛\u{E0100}飾と葛飾。サーバーとサーバ。e-mail and email.";
    const t = table(text);
    for (const mode of ["surface", "lemma"] as TokenMode[]) {
      expect(aggregate(t, mode, ALL, null)).toEqual(aggregate(t, mode, ALL));
    }
  });

  it("「ゆれのある行だけ」はまとめた行だけにする", () => {
    const t = table("子どもと子供と学校。");
    const rows = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS, spellingMerge(t)).rows;
    expect(filterRows(rows, "", true).map((r) => r.key)).toEqual(["子ども"]);
    expect(filterRows(rows, "学", true)).toEqual([]);
    expect(filterRows(rows, "").length).toBe(2);
  });

  it("まとめたときだけ、単語のタブに「まとめた見出し語」の列を加える。異体字は表記の内訳に出る", () => {
    const t = table("子どもと子供。葛\u{E0100}飾と葛飾。");
    const lemma = aggregate(t, "lemma", DEFAULT_COUNT_OPTIONS, spellingMerge(t));
    expect(exportRows(lemma.rows, "words", lemma.summary.total)[0]).not.toContain("まとめた見出し語");
    const lt = exportRows(lemma.rows, "words", lemma.summary.total, true);
    expect(lt[0]!.at(-1)).toBe("まとめた見出し語");
    expect(lt.find((r) => r[1] === "子ども")!.at(-1)).toBe("子ども 子供");
    expect(lt.find((r) => r[1] === "葛飾")![7]).toBe("葛\u{E0100}飾:1 葛飾:1");
  });
});
