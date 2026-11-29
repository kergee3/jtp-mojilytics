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

// ---------------------------------------------------------------- 日本の異体字（spec 5.6）
// 検索で「日本の異体字も同一視」をオンにしたときに使う対応表（異体字 → 代表の字）。
// 次の組を 1 つのまとまりにし（union-find）、まとまりごとに代表の字を 1 つ決める。
//   1. Unihan kJapaneseNewVariant / kJapaneseOldVariant（新字体・旧字体）
//   2. Unihan kJinmeiyoKanji / kJoyoKanji の「2010:U+XXXX」（人名用漢字の異体字、常用漢字の許容字体）
//   3. CJK 互換漢字と、その正規分解の統合漢字（Unicode で正規等価。例: 神 U+FA19 と 神）
//   4. data/name-variants.tsv（人名・地名でよく使う異体字。手で選んだ一覧）
const NAME_VARIANTS = join(ROOT, "data/name-variants.tsv");

/** 同じまとまりになっていなければならない組と、別のままでなければならない組（データの検証） */
const MUST_JOIN = ["高髙", "崎﨑嵜", "吉𠮷", "辺邊邉", "浜濱濵", "国國", "沢澤", "桧檜", "竜龍", "神\u{FA19}", "亜亞"];
const MUST_SEPARATE = ["斎斉", "埼崎", "高嵩", "吉告", "辺迄"];

async function buildJpVariants(unihan, joyoSet, jis) {
  const parent = new Map();
  const find = (x) => {
    while (parent.has(x) && parent.get(x) !== x) x = parent.get(x);
    return x;
  };
  const union = (a, b) => {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  const targets = (v) => [...(v ?? "").matchAll(/U\+([0-9A-F]+)/g)].map((m) => parseInt(m[1], 16));
  const counts = { newOld: 0, jinmeiyoJoyo: 0, compat: 0, names: 0 };

  for (const field of ["kJapaneseNewVariant", "kJapaneseOldVariant"]) {
    for (const [cp, v] of unihan.get(field) ?? []) for (const t of targets(v)) if (t !== cp) (union(t, cp), counts.newOld++);
  }
  for (const field of ["kJinmeiyoKanji", "kJoyoKanji"]) {
    for (const [cp, v] of unihan.get(field) ?? []) for (const t of targets(v)) if (t !== cp) (union(t, cp), counts.jinmeiyoJoyo++);
  }
  for (const [lo, hi] of [[0xf900, 0xfaff], [0x2f800, 0x2fa1f]]) {
    for (let cp = lo; cp <= hi; cp++) {
      const n = chr(cp).normalize("NFC");
      if (n !== chr(cp) && [...n].length === 1) (union(n.codePointAt(0), cp), counts.compat++);
    }
  }
  const nameFirst = new Set();
  for (const line of (await readFile(NAME_VARIANTS, "utf8")).split("\n")) {
    const chars = [...line.replace(/#.*$/, "").replace(/\s+/g, "")];
    if (chars.length < 2) continue;
    nameFirst.add(chars[0].codePointAt(0));
    for (const c of chars.slice(1)) (union(chars[0].codePointAt(0), c.codePointAt(0)), counts.names++);
  }
  console.log(`  ・組: 新字体・旧字体 ${counts.newOld}、人名用漢字・許容字体 ${counts.jinmeiyoJoyo}、互換漢字 ${counts.compat}、人名・地名の一覧 ${counts.names}`);

  // まとまりごとに代表の字を決める: 常用漢字 → 人名・地名の一覧の先頭 → JIS X 0208 の漢字 → コードポイントの小さい字
  const jis0208 = new Set([...jis[1], ...jis[2]].map((c) => c.codePointAt(0)));
  const rank = (cp) => [joyoSet.has(chr(cp)) ? 0 : 1, nameFirst.has(cp) ? 0 : 1, jis0208.has(cp) ? 0 : 1, cp];
  const better = (a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i];
    return false;
  };
  const groups = new Map();
  for (const cp of parent.keys()) {
    const r = find(cp);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(cp);
  }
  const map = {};
  let multiJoyo = [];
  for (const members of groups.values()) {
    const rep = members.reduce((a, b) => (better(b, a) ? b : a));
    const joyoMembers = members.filter((cp) => joyoSet.has(chr(cp)));
    if (joyoMembers.length > 1) multiJoyo.push(joyoMembers.map(chr).join(""));
    for (const cp of sortCps(members)) if (cp !== rep) map[chr(cp)] = chr(rep);
  }
  const repOf = (c) => map[c] ?? c;
  console.log(`  ・まとまり: ${groups.size}、対応表の字: ${Object.keys(map).length}`);
  console.log(`  ・常用漢字を 2 字以上含むまとまり（新字体で 1 字にまとめられた字など）: ${multiJoyo.join(" ") || "なし"}`);
  for (const s of MUST_JOIN) {
    const reps = new Set([...s].map(repOf));
    if (reps.size !== 1) throw new Error(`日本の異体字: ${s} が 1 つのまとまりになっていない`);
  }
  for (const s of MUST_SEPARATE) {
    const [a, b] = [...s];
    if (repOf(a) === repOf(b)) throw new Error(`日本の異体字: ${a} と ${b} が同じまとまりになっている`);
  }
  console.log(`  ✓ 同じまとまり: ${MUST_JOIN.join(" ")} / 別のまとまり: ${MUST_SEPARATE.join(" ")}`);
  return map;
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

console.log("日本の異体字");
const jpVariants = await buildJpVariants(unihan, joyoSet, jis);

const version = Object.fromEntries(Object.entries(SOURCES).map(([k, v]) => [k, v.version]));
await writeFile(join(OUT, "kanji-classes.json"), JSON.stringify({ version, edu, joyo, jis }) + "\n");
await writeFile(join(OUT, "aj1-variants.json"), JSON.stringify({ version, groups }) + "\n");
await writeFile(join(OUT, "jp-variants.json"), JSON.stringify({ version, map: jpVariants }) + "\n");
console.log(`→ ${["kanji-classes.json", "aj1-variants.json", "jp-variants.json"].map((f) => join("src/data", f)).join(", ")}`);

// 確認用のサンプル
for (const c of ["葛", "辻", "父", "崎", "高"]) {
  const g = groups.find((g) => g.b === c);
  console.log(`  ${c} ${hex(c.codePointAt(0))}: ${g ? JSON.stringify(g) : "（グループなし）"}`);
}
