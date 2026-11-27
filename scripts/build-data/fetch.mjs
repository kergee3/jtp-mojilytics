// 原典データを data/raw/ にダウンロードする。
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SOURCES } from "./sources.mjs";

const RAW_DIR = join(import.meta.dirname, "../../data/raw");

await mkdir(RAW_DIR, { recursive: true });
for (const [key, src] of Object.entries(SOURCES)) {
  const res = await fetch(src.url);
  if (!res.ok) throw new Error(`${key}: HTTP ${res.status} ${src.url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(join(RAW_DIR, src.file), buf);
  console.log(`${key}: ${src.file} (${buf.length.toLocaleString()} bytes)`);
}
