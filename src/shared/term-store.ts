// 用語辞書の保存（spec 14.1）。chrome.storage.local に、編集画面のテキストのまま保存する。
// chrome.storage.sync は 1 項目 8KB までで足りないので使わない（端末の間では同期しない。ファイルへの保存・ファイルからの追加で移す）。

const KEY = "termDictionary";

export async function loadTermText(): Promise<string> {
  const stored = (await chrome.storage.local.get(KEY))[KEY];
  return typeof stored === "string" ? stored : "";
}

export async function saveTermText(text: string): Promise<void> {
  await chrome.storage.local.set({ [KEY]: text });
}

/** 用語辞書が変わったら知らせる（別のサイドパネルで保存したときも）。戻り値で知らせをやめる */
export function watchTermText(onChange: (text: string) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && KEY in changes) onChange(typeof changes[KEY]!.newValue === "string" ? (changes[KEY]!.newValue as string) : "");
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
