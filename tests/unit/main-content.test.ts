// 本文の自動検出の選び方（spec 3.5。src/core/main-content.ts）。DOM の代わりに、名前と親を持つ仮の木で確かめる。

import { describe, expect, test } from "vitest";
import { isProseBlock, measureText, pickMainContainer, type BlockStats } from "@/src/core/main-content";

interface Node {
  name: string;
  parent: Node | null;
}

/** "body > main > article" のような親子の並びから、仮の木を作る（同じ名前の要素は同じものを使う） */
function tree() {
  const nodes = new Map<string, Node>();
  const at = (path: string): Node => {
    let parent: Node | null = null;
    let key = "";
    for (const name of path.split(" > ")) {
      key = key ? `${key} > ${name}` : name;
      let n = nodes.get(key);
      if (!n) nodes.set(key, (n = { name: key, parent }));
      parent = n;
    }
    return parent!;
  };
  return at;
}

const parentOf = (n: Node) => n.parent;

/** 句読点を含む文章（chars 字。空白なし） */
const prose = (node: Node, chars: number, linkChars = 0): BlockStats<Node> => ({ node, chars, linkChars, punct: Math.max(1, Math.floor(chars / 40)) });
/** 句読点のない短い文字（メニューなど） */
const label = (node: Node, chars: number, linkChars = chars): BlockStats<Node> => ({ node, chars, linkChars, punct: 0 });

const punct = (text: string) => measureText(text).punct;

describe("句読点と文字数", () => {
  test("日本語の句読点と、後ろに空白か行末が続く英語の句読点を数える", () => {
    expect(punct("教育政策を進めた。学校、家庭！本当？")).toBe(4);
    expect(punct("We met. Then, we left!")).toBe(3);
    expect(punct("It ends here.")).toBe(1);
    expect(punct("全角の．と，も数える")).toBe(2);
  });

  test("語の中の点（U.S.、3.14、example.com）は数えない", () => {
    expect(punct("U.S.A 3.14 example.com")).toBe(0);
    expect(punct("the U.S. economy")).toBe(1); // 末尾の点の後ろに空白がある
  });

  test("文字数は空白（全角の空白・改行・NBSP を含む）を除いて数える", () => {
    expect(measureText("  教育　政策\n is ").chars).toBe(6);
  });

  test("範囲を指定すると、その中だけを数える。範囲の終わりの点は句読点", () => {
    expect(measureText("abc. def.", 0, 4)).toEqual({ chars: 4, punct: 1 });
    expect(measureText("x U.S.A", 2, 5)).toEqual({ chars: 3, punct: 0 }); // 「U.S」の「.」は後ろに「S」が続く
    expect(measureText("x U.S.A", 2, 6)).toEqual({ chars: 4, punct: 1 }); // 「U.S.」の末尾の点は範囲の終わり
  });
});

describe("文章のブロック", () => {
  test("20 字以上・リンクの中の文字が半分以下・句読点が 1 つ以上", () => {
    expect(isProseBlock({ chars: 20, linkChars: 10, punct: 1 })).toBe(true);
    expect(isProseBlock({ chars: 19, linkChars: 0, punct: 1 })).toBe(false);
    expect(isProseBlock({ chars: 100, linkChars: 51, punct: 3 })).toBe(false);
    expect(isProseBlock({ chars: 100, linkChars: 0, punct: 0 })).toBe(false);
  });
});

describe("本文の要素", () => {
  test("国会会議録の形: 発言目次（短い行・リンク）と本文の発言から、発言の本文を選ぶ", () => {
    const at = tree();
    const blocks = [
      label(at("body > header"), 12, 0),
      // 発言目次の各行（発言者名と、ページへのリンク）
      ...Array.from({ length: 27 }, (_, i) => label(at(`body > app > side > table > tr${i}`), 8, 3)),
      label(at("body > app > side > help"), 60, 0), // 句読点のない説明
      label(at("body > app > main > speech > head"), 7, 0),
      prose(at("body > app > main > speech > body > text"), 9000),
      prose(at("body > footer"), 50, 10),
    ];
    const pick = pickMainContainer(blocks, parentOf);
    expect(pick?.node.name).toBe("body > app > main > speech > body > text");
    expect(pick?.total).toBe(9000 + 40);
  });

  test("段落が並ぶ記事では、段落をまとめる要素を選ぶ（サイドバーと関連記事のリンクは除く）", () => {
    const at = tree();
    const blocks = [
      ...Array.from({ length: 10 }, (_, i) => prose(at(`body > main > article > p${i}`), 200)),
      ...Array.from({ length: 20 }, (_, i) => label(at(`body > aside > li${i}`), 30)), // リンクだけの一覧
      prose(at("body > aside > about"), 100), // サイドバーの短い紹介文（全体の 5% 未満）
    ];
    expect(pickMainContainer(blocks, parentOf)?.node.name).toBe("body > main > article");
  });

  test("迷ったときは広い方を選ぶ: 文章が 2 つの箱に 8 対 2 で分かれていれば、両方を含む要素", () => {
    const at = tree();
    const blocks = [prose(at("body > wrap > lead"), 200), prose(at("body > wrap > body"), 800)];
    expect(pickMainContainer(blocks, parentOf)?.node.name).toBe("body > wrap");
  });

  test("85% 以上が 1 つの箱にあれば、その箱", () => {
    const at = tree();
    const blocks = [prose(at("body > wrap > lead"), 100), prose(at("body > wrap > body"), 900)];
    expect(pickMainContainer(blocks, parentOf)?.node.name).toBe("body > wrap > body");
  });

  test("ページのほとんどが文章なら body を選ぶ", () => {
    const at = tree();
    const blocks = [prose(at("body > p1"), 300), prose(at("body > p2"), 300), prose(at("body > p3"), 300)];
    expect(pickMainContainer(blocks, parentOf)?.node.name).toBe("body");
  });

  test("文章のブロックの重みの合計が 200 字未満なら、見つからない（トップページ・一覧のページ）", () => {
    const at = tree();
    const blocks = [
      ...Array.from({ length: 50 }, (_, i) => label(at(`body > main > news > li${i}`), 25)),
      prose(at("body > main > lead"), 150),
      prose(at("body > footer"), 49),
    ];
    expect(pickMainContainer(blocks, parentOf)).toBeNull();
    expect(pickMainContainer([], parentOf)).toBeNull();
  });

  test("リンクの中の文字は重みに入れない", () => {
    const at = tree();
    // 左は 1,000 字だがリンクが 400 字、右は 700 字でリンクなし → 重み 600 対 700 で、どちらも 85% に届かない
    const blocks = [prose(at("body > a"), 1000, 400), prose(at("body > b"), 700)];
    const pick = pickMainContainer(blocks, parentOf);
    expect(pick?.node.name).toBe("body");
    expect(pick?.total).toBe(1300);
  });
});
