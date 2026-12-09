// 文字列の小さな処理。位置の対応を保つため、長さを変えない置き換えだけを置く。

/** 全角英数字（Ａ〜Ｚ・ａ〜ｚ・０〜９）を半角にする（長さは変わらない。spec 9.4） */
export function toHalfWidthAlnum(s: string): string {
  return s.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}
