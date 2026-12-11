// バイト列と base64 の変換。拡張機能のメッセージ（runtime.Port）は JSON で送るので、PDF の中身は base64 にする（spec 3.6・3.7）

/** base64 にする。FileReader の data: URL は、文字列を少しずつつなぐより速い（数十 MB でも数十 ms） */
export function encodeBase64(buffer: ArrayBuffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([buffer]));
  });
}

/**
 * base64 をバイト列に戻す。Uint8Array.fromBase64（Chrome 140 から）があればそれを使い、なければ data: URL を fetch する
 * （29MB の PDF で約 0.5 秒）。Content Script の fetch はページの CSP（connect-src）に当たることがあるので、
 * ビューアーのタブで戻すとき（spec 3.7）にも使えるよう、fromBase64 を先に試す
 */
export async function decodeBase64(data: string): Promise<ArrayBuffer> {
  const fromBase64 = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> }).fromBase64;
  if (fromBase64) return fromBase64(data).buffer;
  return (await fetch(`data:application/octet-stream;base64,${data}`)).arrayBuffer();
}
