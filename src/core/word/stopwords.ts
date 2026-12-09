// 既定の除外語（spec 4.5）。内容語でも、どのページでも上位に来て意味の手掛かりになりにくい語を機能語として扱う。
// 見出し語で判定する。

/** ない・行う・よる（〜による）は Phase 18 で加えた（spec 4.5） */
export const JA_STOPWORDS: ReadonlySet<string> = new Set(["する", "ある", "いる", "なる", "できる", "いう", "ない", "行う", "よる"]);

/**
 * i'm: winkNLP が分割せずに 1 語の固有名詞にする短縮形（Phase 0 で確認）。
 * e.g.・i.e.・etc.: 品詞が X（その他）の内容語になり、英語のページで上位に来る（Phase 3 で確認）
 * also〜however: どのページでも上位に来る副詞・形容詞。when〜how: 副詞になる疑問詞・関係副詞と、there・then
 * （Phase 18 で加えた。spec 4.5）
 */
export const EN_STOPWORDS: ReadonlySet<string> = new Set([
  "be",
  "have",
  "do",
  "i'm",
  "e.g.",
  "i.e.",
  "etc.",
  "also",
  "such",
  "more",
  "most",
  "other",
  "many",
  "much",
  "only",
  "as",
  "very",
  "however",
  "when",
  "where",
  "why",
  "how",
  "then",
  "there",
]);
