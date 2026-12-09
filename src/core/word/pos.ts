// 品詞から、内容語・機能語・数・記号の区分と、一覧に出す品詞の表示名を決める（spec 9.5・9.6）。

/**
 * 品詞の表示名（spec 9.6）。TokenTable の pos 列はこの配列の番号。
 * 「用語」「複合語」は単語のタブの行だけに使う（用語辞書に一致した用語と、自動でまとめた複合語。spec 13.1）
 */
export const POS_LABELS = ["名詞", "固有名詞", "動詞", "形容詞", "副詞", "数", "機能語", "その他", "用語", "複合語"] as const;
export type PosLabel = (typeof POS_LABELS)[number];
export const POS_ID: Record<PosLabel, number> = Object.fromEntries(POS_LABELS.map((l, i) => [l, i])) as Record<PosLabel, number>;

/** 区分（spec 9.5）。TokenTable の kind 列の値。記号（symbol）は単語の表に入れない */
export const KIND = { content: 0, function: 1, number: 2 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND] | "symbol";

export interface PosInfo {
  kind: Kind;
  label: PosLabel;
}

const SYMBOL: PosInfo = { kind: "symbol", label: "その他" };
const FUNCTION: PosInfo = { kind: KIND.function, label: "機能語" };

/** 文字（\p{L}）も数字（\p{Nd}）も含まない単語は、品詞にかかわらず記号とする */
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;
/** 漢字だけからなる単語（サロゲートペアの漢字が「記号」と判定されたときに名詞へ直す。spec 9.3） */
const HAN_ONLY = /^\p{Script=Han}+$/u;

/** 名詞のうち内容語として数える細分類 */
const CONTENT_NOUNS = new Set(["一般", "サ変接続", "ナイ形容詞語幹", "副詞可能"]);

/** 日本語（IPADIC の品詞）。surface は表記（記号の判定に使う） */
export function jaPos(pos: string, detail1: string, surface: string): PosInfo {
  if (!HAS_LETTER_OR_DIGIT.test(surface)) return SYMBOL;
  switch (pos) {
    case "名詞":
      if (detail1 === "数") return { kind: KIND.number, label: "数" };
      if (detail1 === "固有名詞") return { kind: KIND.content, label: "固有名詞" };
      if (detail1 === "形容動詞語幹") return { kind: KIND.content, label: "形容詞" };
      if (CONTENT_NOUNS.has(detail1)) return { kind: KIND.content, label: "名詞" };
      return FUNCTION; // 代名詞・非自立・接尾・特殊・接続詞的・動詞非自立的・引用文字列
    case "動詞":
      return detail1 === "自立" ? { kind: KIND.content, label: "動詞" } : FUNCTION;
    case "形容詞":
      return detail1 === "自立" ? { kind: KIND.content, label: "形容詞" } : FUNCTION;
    case "副詞":
      return { kind: KIND.content, label: "副詞" };
    case "記号":
      // kuromoji.js は BMP の外の漢字（𠮷 など）を「記号・一般」の未知語にする
      return HAN_ONLY.test(surface) ? { kind: KIND.content, label: "名詞" } : SYMBOL;
    case "その他":
      return SYMBOL;
    default:
      return FUNCTION; // 助詞・助動詞・接続詞・連体詞・接頭詞・感動詞・フィラー
  }
}

/** 数字だけの語（2024、1,000、3.5）。英語の解析器が固有名詞などにしても、数とする */
const NUMERIC = /^[\p{Nd},.]+$/u;
/** 序数（21st、3rd。spec 9.5）。winkNLP は形容詞にする */
const ORDINAL = /^\p{Nd}+(?:st|nd|rd|th)$/iu;

/** 英語（Universal POS タグ）。surface は表記（記号の判定に使う） */
export function enPos(tag: string, surface: string): PosInfo {
  if (!HAS_LETTER_OR_DIGIT.test(surface)) return SYMBOL;
  // winkNLP は、引用の中の年（Japan Times. 2024）などを PROPN にすることがある
  if (NUMERIC.test(surface) || ORDINAL.test(surface)) return { kind: KIND.number, label: "数" };
  switch (tag) {
    case "NOUN":
      return { kind: KIND.content, label: "名詞" };
    case "PROPN":
      return { kind: KIND.content, label: "固有名詞" };
    case "VERB":
      return { kind: KIND.content, label: "動詞" };
    case "ADJ":
      return { kind: KIND.content, label: "形容詞" };
    case "ADV":
      return { kind: KIND.content, label: "副詞" };
    case "X":
      return { kind: KIND.content, label: "その他" };
    case "NUM":
      return { kind: KIND.number, label: "数" };
    case "AUX":
      return { kind: KIND.function, label: "動詞" };
    case "PUNCT":
    case "SYM":
    case "SPACE":
      return SYMBOL;
    default:
      return FUNCTION; // ADP CCONJ SCONJ DET PART PRON INTJ
  }
}
