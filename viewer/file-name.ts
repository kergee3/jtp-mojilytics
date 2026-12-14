// ツールバーのファイル名（viewer-spec 3.1）。入りきらないときは真ん中を「…」にし、始めと終わり（拡張子と、その前の数文字）を残す

/** 拡張子の前に残す文字の数 */
const KEEP_BEFORE_EXT = 6;
/** 拡張子とみなす長さ（「.」を含む）の上限 */
const MAX_EXT = 10;

/**
 * ファイル名を、縮める始めの部分と、縮めない終わりの部分（拡張子と、その前の 6 文字）に分ける。
 * 2 つをつなぐと元の名前になる。短い名前は分けない（終わりの部分は空）。
 * 「.」で始まる名前・長すぎるもの・空白を含むものは拡張子とみなさない（「貼り付けた内容（12:34）」「報告書 v1.2 final」など）
 */
export function splitFileName(name: string): [string, string] {
  const chars = [...name];
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= MAX_EXT && !/\s/.test(name.slice(dot)) ? [...name.slice(dot)].length : 0;
  const keep = ext + KEEP_BEFORE_EXT;
  if (chars.length <= keep + 4) return [name, ""];
  return [chars.slice(0, -keep).join(""), chars.slice(-keep).join("")];
}
