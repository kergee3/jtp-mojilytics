// kuromoji.js の辞書の読み込み（spec 4.3）。パッケージに入れた gzip 済みの辞書を fetch で読み、DecompressionStream で展開する。
// @patdx/kuromoji の BrowserDictionaryLoader は使わない（README でも独自の loader を勧めている）。

import type { LoaderConfig } from "@patdx/kuromoji";

/** dictUrl は辞書のフォルダーの URL（末尾は /）。file は "base.dat.gz" のような辞書のファイル名 */
export function gzipDictionaryLoader(dictUrl: string): LoaderConfig {
  return {
    async loadArrayBuffer(file: string): Promise<ArrayBuffer> {
      const res = await fetch(dictUrl + file);
      if (!res.ok || !res.body) throw new Error(`辞書 ${file} を読み込めませんでした（${res.status}）`);
      return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    },
  };
}
