// 文字列を書記素クラスタ（ユーザーが 1 文字と認識する単位）に分割する（spec 4.1）。

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export interface Grapheme {
  /** 書記素クラスタの文字列（例: "葛\u{E0100}", "👨‍👩‍👧"） */
  segment: string;
  /** 元の文字列での開始位置（UTF-16 単位） */
  index: number;
}

export function graphemes(text: string): Iterable<Grapheme> {
  return segmenter.segment(text);
}

export function isIvs(cp: number): boolean {
  return cp >= 0xe0100 && cp <= 0xe01ef;
}
