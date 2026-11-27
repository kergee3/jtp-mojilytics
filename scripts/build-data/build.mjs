// data/raw/ の原典データから src/data/*.json を生成する。
// 生成後に字数などを検証し、期待値と違えばエラーで終了する。
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { SOURCES } from "./sources.mjs";

const ROOT = join(import.meta.dirname, "../..");
const RAW = join(ROOT, "data/raw");
const OUT = join(ROOT, "src/data");

const raw = (key) => join(RAW, SOURCES[key].file);
const hex = (cp) => "U+" + cp.toString(16).toUpperCase().padStart(4, "0");
const chr = (cp) => String.fromCodePoint(cp);
const sortCps = (cps) => [...cps].sort((a, b) => a - b);

function assertEq(label, actual, expected) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
  console.log(`  ✓ ${label}: ${actual}`);
}

// ---------------------------------------------------------------- Unihan
function readUnihan() {
  const files = unzipSync(new Uint8Array(readFileSyncBuf(raw("unihan"))));
  const fields = new Map(); // field -> Map<cp, value>
  for (const [name, data] of Object.entries(files)) {
    if (!name.endsWith(".txt")) continue;
    for (const line of strFromU8(data).split("\n")) {
      if (!line.startsWith("U+")) continue;
      const [cpStr, field, value] = line.trimEnd().split("\t");
      if (!fields.has(field)) fields.set(field, new Map());
      fields.get(field).set(parseInt(cpStr.slice(2), 16), value);
    }
  }
  return fields;
}

let rawCache = new Map();
function readFileSyncBuf(path) {
  return rawCache.get(path);
}
async function preload() {
  for (const key of Object.keys(SOURCES)) rawCache.set(raw(key), await readFile(raw(key)));
}

// ---------------------------------------------------------------- 教育漢字
// 平成29年告示（2020年度施行）での変更。出典: 小学校学習指導要領（平成29年告示）解説 国語編 p.18
const H29_CHANGES = {
  add: { 4: "茨媛岡潟岐熊香佐埼崎滋鹿縄井沖栃奈梨阪阜" },
  move: [
    { from: 5, to: 4, chars: "賀群徳富" },
    { from: 6, to: 4, chars: "城" },
    { from: 4, to: 5, chars: "囲紀喜救型航告殺士史象賞貯停堂得毒費粉脈歴" },
    { from: 4, to: 6, chars: "胃腸" },
    { from: 5, to: 6, chars: "恩券承舌銭退敵俵預" },
  ],
};
const GRADE_NAMES = ["第一学年", "第二学年", "第三学年", "第四学年", "第五学年", "第六学年"];

function buildEdu() {
  const html = readFileSyncBuf(raw("haitou")).toString("utf8");
  const grades = {};
  GRADE_NAMES.forEach((name, i) => {
    const m = html.match(new RegExp(`${name}\\s*</th>\\s*<td>([^<]*)</td>`));
    if (!m) throw new Error(`haitou: ${name} not found`);
    const declared = Number(m[1].match(/（(\d+)字）/)[1]);
    const chars = [...m[1].replace(/（\d+字）/, "")].filter((c) => /\p{Script=Han}/u.test(c));
    assertEq(`平成10年 ${name}`, chars.length, declared);
    grades[i + 1] = chars;
  });
  for (const [g, chars] of Object.entries(H29_CHANGES.add)) grades[g].push(...chars);
  for (const { from, to, chars } of H29_CHANGES.move) {
    for (const c of chars) {
      const idx = grades[from].indexOf(c);
      if (idx < 0) throw new Error(`H29 move: ${c} not in grade ${from}`);
      grades[from].splice(idx, 1);
      grades[to].push(c);
    }
  }
  const expected = [80, 160, 200, 202, 193, 191];
  expected.forEach((n, i) => assertEq(`教育漢字 第${i + 1}学年`, grades[i + 1].length, n));
  const all = Object.values(grades).flat();
  assertEq("教育漢字 合計（重複なし）", new Set(all).size, 1026);
  const out = {};
  for (const g of Object.keys(grades)) out[g] = sortCps(grades[g].map((c) => c.codePointAt(0))).map(chr).join("");
  return out;
}

// ---------------------------------------------------------------- 常用漢字・JIS
function buildJoyo(unihan) {
  const f = unihan.get("kJoyoKanji");
  const main = [...f].filter(([, v]) => v === "2010").map(([cp]) => cp);
  const alt = [...f].filter(([, v]) => v !== "2010").map(([cp]) => cp);
  assertEq("常用漢字（通用字体）", main.length, 2136);
  console.log(`  ・許容字体など ${alt.length} 字: ${alt.map((cp) => `${chr(cp)}(${f.get(cp)})`).join(" ")}`);
  return sortCps([...main, ...alt]).map(chr).join("");
}

function buildJis(unihan) {
  const levels = { 1: [], 2: [], 3: [], 4: [] };
  for (const [cp, v] of unihan.get("kJis0")) {
    const row = Number(v.slice(0, 2));
    if (row >= 16 && row <= 47) levels[1].push(cp);
    else if (row >= 48 && row <= 84) levels[2].push(cp);
    // 1〜15 区（記号の領域。仝 U+4EDD など）は水準の対象外
  }
  for (const [cp, v] of unihan.get("kJIS0213")) {
    const plane = v.split(",")[0];
    levels[plane === "1" ? 3 : 4].push(cp);
  }
  assertEq("JIS 第1水準", levels[1].length, 2965);
  assertEq("JIS 第2水準", levels[2].length, 3390);
  assertEq("JIS 第3水準", levels[3].length, 1259);
  assertEq("JIS 第4水準", levels[4].length, 2436);
  const out = {};
  for (const l of Object.keys(levels)) out[l] = sortCps(levels[l]).map(chr).join("");
  return out;
}

// ---------------------------------------------------------------- Adobe-Japan1
function readCmap() {
  const text = readFileSyncBuf(raw("cmap")).toString("latin1");
  const cpToCid = new Map();
  for (const m of text.matchAll(/begincidchar\s*([\s\S]*?)endcidchar/g)) {
    for (const [, cp, cid] of m[1].matchAll(/<([0-9a-f]+)>\s+(\d+)/gi)) cpToCid.set(parseInt(cp, 16), Number(cid));
  }
  for (const m of text.matchAll(/begincidrange\s*([\s\S]*?)endcidrange/g)) {
    for (const [, lo, hi, cid] of m[1].matchAll(/<([0-9a-f]+)>\s+<([0-9a-f]+)>\s+(\d+)/gi)) {
      const a = parseInt(lo, 16);
      const b = parseInt(hi, 16);
      for (let cp = a; cp <= b; cp++) cpToCid.set(cp, Number(cid) + (cp - a));
    }
  }
  return cpToCid;
}

function buildAj1(cpToCid) {
  const text = readFileSyncBuf(raw("ivd")).toString("utf8");
  const byBase = new Map(); // base cp -> [[vsIndex, cid]]
  let seqCount = 0;
  for (const line of text.split("\n")) {
    const m = line.match(/^([0-9A-F]+) (E01[0-9A-F]{2}); Adobe-Japan1; CID\+(\d+)/);
    if (!m) continue;
    seqCount++;
    const base = parseInt(m[1], 16);
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push([parseInt(m[2], 16) - 0xe0100, Number(m[3])]);
  }
  console.log(`  ・IVD Adobe-Japan1 シーケンス: ${seqCount}、基底字: ${byBase.size}`);

  // CID -> 単独で符号化されているコードポイント（漢字のみ）
  const cidToCps = new Map();
  for (const [cp, cid] of cpToCid) {
    // 統合漢字・互換漢字だけを対象にする（康熙部首 ⽗ などは除く）
    if (!/\p{Ideographic}/u.test(chr(cp)) || /\p{Radical}/u.test(chr(cp))) continue;
    if (!cidToCps.has(cid)) cidToCps.set(cid, []);
    cidToCps.get(cid).push(cp);
  }

  const groups = [];
  let repMissing = 0;
  let standaloneLinks = 0;
  for (const [base, seqs] of byBase) {
    const cids = new Set(seqs.map(([, cid]) => cid));
    if (cids.size < 2) continue; // 字形が 1 つしかない基底字は異体字グループにしない
    const rep = cpToCid.get(base);
    if (rep === undefined || !cids.has(rep)) repMissing++;
    const members = seqs
      .sort((a, b) => a[0] - b[0])
      .map(([vs, cid]) => {
        const m = { v: vs, c: cid };
        // 基底字以外で同じ CID に割り当てられた単独コードポイント（例: 互換漢字）
        const others = (cidToCps.get(cid) ?? []).filter((cp) => cp !== base);
        if (others.length) {
          m.s = others.map(chr).join("");
          standaloneLinks += others.length;
        }
        return m;
      });
    groups.push({ b: chr(base), r: rep ?? null, m: members });
  }
  groups.sort((a, b) => a.b.codePointAt(0) - b.b.codePointAt(0));
  const variantCount = groups.reduce((n, g) => n + g.m.filter((m) => m.c !== g.r).length, 0);
  console.log(`  ・異体字グループ: ${groups.length}、異体字: ${variantCount}`);
  console.log(`  ・既定の CID がグループ内にない基底字: ${repMissing}`);
  console.log(`  ・メンバーと同じ CID を持つ単独コードポイント: ${standaloneLinks}`);
  const linked = groups.flatMap((g) => g.m.filter((m) => m.s).map((m) => `${g.b}+${m.v}→${m.s}${m.c === g.r ? "(代表)" : ""}`));
  console.log(`    例: ${linked.slice(0, 12).join(" ")}`);
  return groups;
}

// ---------------------------------------------------------------- main
await preload();
await mkdir(OUT, { recursive: true });

console.log("Unihan を読み込み中…");
const unihan = readUnihan();

console.log("教育漢字");
const edu = buildEdu();
console.log("常用漢字");
const joyo = buildJoyo(unihan);
const joyoSet = new Set([...joyo]);
const eduOutside = Object.values(edu).join("").split("").filter((c) => !joyoSet.has(c));
assertEq("常用漢字に含まれない教育漢字", eduOutside.length, 0);
console.log("JIS X 0213");
const jis = buildJis(unihan);

console.log("Adobe-Japan1");
const groups = buildAj1(readCmap());

const version = Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, v.version]));
await writeFile(join(OUT, "kanji-classes.json"), JSON.stringify({ version, edu, joyo, jis }) + "\n");
await writeFile(join(OUT, "aj1-variants.json"), JSON.stringify({ version, groups }) + "\n");
console.log(`→ ${join("src/data", "kanji-classes.json")}, ${join("src/data", "aj1-variants.json")}`);

// 確認用のサンプル
for (const c of ["葛", "辻", "父", "崎", "高"]) {
  const g = groups.find((g) => g.b === c);
  console.log(`  ${c} ${hex(c.codePointAt(0))}: ${g ? JSON.stringify(g) : "（グループなし）"}`);
}
