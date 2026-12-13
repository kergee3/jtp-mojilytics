// 手元の Markdown の相対パスの画像を、利用者が選んだフォルダーから探す（docs/viewer-spec.md 4.2）。
// Web ページは、開いたファイルの隣のファイルを読めないので、画像のあるフォルダーを選んでもらう。
// 読むのは、選んだフォルダーの中の画像だけ。読んだ画像は表示するだけで、送らず、保存しない

import { IMAGE_EXTENSIONS, imageKey, MARKDOWN_FILE, srcSegments } from "@/src/bridge/markdown-images";

export { isImagePath, srcSegments } from "@/src/bridge/markdown-images";

/** フォルダーの中のファイル（path はフォルダーからの相対パスの区切り。size は Markdown だけ。画像は -1 のこともある） */
export interface FolderEntry {
  path: string[];
  size: number;
  file: () => Promise<File>;
}

/**
 * 選んだフォルダー。entries は、選び直さずに次の Markdown でも使うため、読むたびに作り直す（フォルダーの中が変わってもよい）。
 * handle は File System Access API のフォルダー（覚えておき、次に開いたファイルがその中にあるかを確かめる。folder-store.ts）
 */
export interface ImageFolder {
  name: string;
  entries: () => Promise<FolderEntry[]>;
  handle?: FileSystemDirectoryHandle;
}

/** フォルダーをたどる上限（大きなフォルダーを選んでも止まらない） */
const MAX_ENTRIES = 20000;
const MAX_DEPTH = 12;
/** たどらないフォルダー */
const SKIP_DIRS = /^(?:\.|node_modules$)/;

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** dir（区切り）から相対パス（.. を含む）をたどった先。フォルダーの外に出たら null */
function resolve(dir: string[], segments: string[]): string[] | null {
  const out = [...dir];
  for (const s of segments) {
    if (s === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(s);
  }
  return out;
}

/**
 * 画像の src ごとに、フォルダーの中のファイルを決める。
 * 1. フォルダーの中に、開いた Markdown と同じ名前・同じ大きさのファイルがあれば、その場所から相対パスをたどる（ぴったりの場所）
 * 2. なければ、名前の同じ画像のうち、パスの後ろの区切りが多く一致するもの（「../png/a.png」は、png フォルダーの a.png を
 *    png-headers フォルダーの a.png より先に選ぶ。画像のフォルダーそのものを選んでもよい）
 */
export function matchImages(entries: readonly FolderEntry[], markdown: { name: string; size: number }, srcs: readonly string[]): Map<string, FolderEntry> {
  const key = (path: string[]) => path.map((s) => s.toLowerCase()).join("/");
  const byPath = new Map(entries.map((e) => [key(e.path), e]));
  const homes = entries.filter((e) => e.size === markdown.size && same(e.path.at(-1)!, markdown.name)).map((e) => e.path.slice(0, -1));
  const found = new Map<string, FolderEntry>();
  for (const src of new Set(srcs)) {
    const segments = srcSegments(src);
    const name = segments.at(-1);
    if (!name || !IMAGE_EXTENSIONS.test(name)) continue;
    let hit: FolderEntry | undefined;
    for (const home of homes) {
      const path = resolve(home, segments);
      hit = path ? byPath.get(key(path)) : undefined;
      if (hit) break;
    }
    if (!hit) {
      const tail = segments.filter((s) => s !== "..");
      let best = 0;
      for (const e of entries) {
        let n = 0;
        while (n < tail.length && n < e.path.length && same(tail[tail.length - 1 - n]!, e.path[e.path.length - 1 - n]!)) n++;
        if (n > best) {
          best = n;
          hit = e;
        }
      }
    }
    if (hit) found.set(src, hit);
  }
  return found;
}

/** File System Access API のフォルダー（TypeScript の DOM の型に、たどる関数がないため） */
interface DirHandle {
  kind: "directory";
  name: string;
  values(): AsyncIterable<DirHandle | { kind: "file"; name: string; getFile(): Promise<File> }>;
}

/** フォルダーをたどり、画像と Markdown（同じ名前を探すため）を集める */
async function walk(root: DirHandle): Promise<FolderEntry[]> {
  const out: FolderEntry[] = [];
  const visit = async (dir: DirHandle, path: string[]) => {
    for await (const h of dir.values()) {
      if (out.length >= MAX_ENTRIES) return;
      if (h.kind === "directory") {
        if (path.length < MAX_DEPTH && !SKIP_DIRS.test(h.name)) await visit(h, [...path, h.name]);
      } else if (IMAGE_EXTENSIONS.test(h.name)) {
        // 画像は使うものだけ読む（大きさは見ない）
        out.push({ path: [...path, h.name], size: -1, file: () => h.getFile() });
      } else if (MARKDOWN_FILE.test(h.name)) {
        const file = await h.getFile();
        out.push({ path: [...path, h.name], size: file.size, file: async () => file });
      }
    }
  };
  await visit(root, []);
  return out;
}

/**
 * 選べないとき（フォルダーを選ぶ画面を閉じた）は null。startIn は開いた Markdown（そのフォルダーから選び始める。
 * 「1 つ上のフォルダー」へ上がるだけで済む）
 */
export async function pickImageFolder(startIn?: FileSystemFileHandle): Promise<ImageFolder | null> {
  const picker = (window as unknown as { showDirectoryPicker?: (o?: object) => Promise<DirHandle> }).showDirectoryPicker;
  if (picker) {
    let dir: DirHandle;
    try {
      dir = await picker(startIn ? { startIn, mode: "read" } : { id: "mojilytics-images", mode: "read" });
    } catch {
      return null;
    }
    return { name: dir.name, entries: () => walk(dir), handle: dir as unknown as FileSystemDirectoryHandle };
  }
  // File System Access API のないブラウザーは、フォルダーを選ぶ入力欄（中のファイルを一度に受け取る）
  const files = await new Promise<File[] | null>((done) => {
    const input = document.createElement("input");
    input.type = "file";
    input.webkitdirectory = true;
    input.addEventListener("change", () => done(input.files ? [...input.files] : null));
    input.addEventListener("cancel", () => done(null));
    input.click();
  });
  if (!files?.length) return null;
  const entries = files
    .filter((f) => IMAGE_EXTENSIONS.test(f.name) || MARKDOWN_FILE.test(f.name))
    .map((f) => ({ path: f.webkitRelativePath.split("/").slice(1), size: f.size, file: async () => f }));
  return { name: files[0]!.webkitRelativePath.split("/")[0] ?? "", entries: async () => entries };
}

/** mojilytics から受け取った画像（src は Markdown に書いてあるとおり。spec 3.7） */
export interface HandedImage {
  src: string;
  file: Blob;
}

/** 受け取った画像のうち、表示していない画像の src（Markdown を HTML にしたもの）と同じ画像を指すもの */
export function matchHandedImages(handed: readonly HandedImage[], srcs: readonly string[]): Map<string, Blob> {
  const byKey = new Map(handed.map((h) => [imageKey(h.src), h.file]));
  const found = new Map<string, Blob>();
  for (const src of srcs) {
    const file = byKey.get(imageKey(src));
    if (file) found.set(src, file);
  }
  return found;
}

/** 覚えたフォルダーのうち、開いた Markdown を中に持つもの（path はフォルダーから Markdown までの区切り）。なければ null */
export async function findHome(
  folders: readonly FileSystemDirectoryHandle[],
  file: FileSystemFileHandle,
): Promise<{ dir: FileSystemDirectoryHandle; path: string[] } | null> {
  for (const dir of folders) {
    try {
      const path = await dir.resolve(file);
      if (path?.length) return { dir, path };
    } catch {
      // 消えたフォルダーなど
    }
  }
  return null;
}

/** 権限の確かめと求め（TypeScript の DOM の型にないため） */
interface PermissionHandle {
  queryPermission?: (o: { mode: "read" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "read" }) => Promise<PermissionState>;
}

/** フォルダーを読めるか（ブラウザーを起動し直した後は、もう一度許可が要る） */
export async function canRead(dir: FileSystemDirectoryHandle): Promise<boolean> {
  const query = (dir as unknown as PermissionHandle).queryPermission;
  return !query || (await query.call(dir, { mode: "read" }).catch(() => "denied")) === "granted";
}

/** フォルダーの読み取りを求める（ボタンを押した処理の中で呼ぶ）。許可されたら真 */
export async function requestRead(dir: FileSystemDirectoryHandle): Promise<boolean> {
  const request = (dir as unknown as PermissionHandle).requestPermission;
  return !request || (await request.call(dir, { mode: "read" }).catch(() => "denied")) === "granted";
}

/**
 * フォルダーの中の Markdown（home はフォルダーから Markdown までの区切り）から、画像の src の相対パスをたどって読む。
 * フォルダーの外に出るもの・ないものは除く（フォルダーはたどらないので、大きなフォルダーでも速い）
 */
export async function readFromHome(dir: FileSystemDirectoryHandle, home: readonly string[], srcs: readonly string[]): Promise<Map<string, File>> {
  const found = new Map<string, File>();
  for (const src of new Set(srcs)) {
    const path = resolve(home.slice(0, -1), srcSegments(src));
    if (!path?.length) continue;
    try {
      let current = dir;
      for (const name of path.slice(0, -1)) current = await current.getDirectoryHandle(name);
      found.set(src, await (await current.getFileHandle(path.at(-1)!)).getFile());
    } catch {
      // ない画像
    }
  }
  return found;
}
