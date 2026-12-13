// 選んだ画像のフォルダーを覚える（docs/viewer-spec.md 4.2・V-Q13）。File System Access API のフォルダー（中身ではなく、
// フォルダーを指すもの）を、このビューアーの出どころの IndexedDB に置く。タブ・ブラウザーを閉じても残り、次に開いた Markdown が
// その中にあれば、フォルダーを選ばずに画像を表示する。中のファイル・画像は保存しない

const DB_NAME = "mojilytics-viewer";
const STORE = "settings";
const KEY = "imageFolders";
/** 覚えるフォルダーの数（新しいものから） */
export const MAX_REMEMBERED_FOLDERS = 10;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** 覚えたフォルダー（新しいものから）。読めなければ空 */
export async function loadRememberedFolders(): Promise<FileSystemDirectoryHandle[]> {
  try {
    const list = await withStore<unknown>("readonly", (s) => s.get(KEY));
    return Array.isArray(list) ? list.filter((h): h is FileSystemDirectoryHandle => h instanceof FileSystemDirectoryHandle) : [];
  } catch {
    return [];
  }
}

/** フォルダーを覚える（同じフォルダーは先頭に移す）。覚えた後の一覧を返す */
export async function rememberFolder(dir: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle[]> {
  const list = await loadRememberedFolders();
  const rest: FileSystemDirectoryHandle[] = [];
  for (const h of list) if (!(await h.isSameEntry(dir).catch(() => false))) rest.push(h);
  const next = [dir, ...rest].slice(0, MAX_REMEMBERED_FOLDERS);
  try {
    await withStore("readwrite", (s) => s.put(next, KEY));
  } catch {
    // 覚えられなくても、今の表示には使える
  }
  return next;
}
