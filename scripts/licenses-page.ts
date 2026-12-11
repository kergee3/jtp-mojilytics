// ライセンス表記のページ（licenses.html）を作る。ビルドのときに wxt.config.ts から呼ぶ。
// 2.0.0 で wordlytics のもの（コードブロックと、同梱しているソフトウェアのライセンスの全文（<pre>）を加えたもの）にした。
// THIRD_PARTY_NOTICES.md と LICENSE を簡単な HTML に変換し、1 ページにまとめる（LICENSE は段落ごとに <p> にする）。
// .txt のまま開くと文字コードが指定されず日本語が化けるので、charset を指定した HTML にする。
//
// 変換できる Markdown は、このファイルで使っているものだけ: 見出し（#）、段落、表、コードブロック（```）、リンク、`コード`、URL。

const FENCE = "```";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 行の中の書式（コード、リンク、URL）を HTML にする */
function inline(text: string): string {
  let s = escapeHtml(text);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  // 書式の付いていない URL（直前が行頭・空白・コロン）
  s = s.replace(/(^|[\s:：])(https?:\/\/[^\s<)）]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  return s;
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const isFence = (line: string) => line.trimStart().startsWith(FENCE);
const isTableRow = (line: string) => line.trimStart().startsWith("|");
const isHeading = (line: string) => /^#{1,6}\s/.test(line);

/** Markdown を HTML にする。headingOffset だけ見出しのレベルを下げる */
export function markdownToHtml(markdown: string, headingOffset = 0): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (isFence(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !isFence(lines[i]!)) code.push(lines[i++]!);
      i++; // 閉じる ```
      out.push(`<pre>${escapeHtml(code.join("\n"))}</pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(6, heading[1]!.length + headingOffset);
      out.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
      i++;
      continue;
    }
    if (isTableRow(line)) {
      const rows: string[] = [];
      while (i < lines.length && isTableRow(lines[i]!)) rows.push(lines[i++]!);
      const [head, , ...body] = rows; // 2 行目は区切り（|---|）
      out.push(
        "<table>",
        `<thead><tr>${cells(head!).map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead>`,
        `<tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody>`,
        "</table>",
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !isHeading(lines[i]!) && !isTableRow(lines[i]!) && !isFence(lines[i]!)) {
      para.push(lines[i++]!.trim());
    }
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

const STYLE = `
/* フォントは body に指定する（Chrome が拡張機能のページの body に差し込む font-family と font-size: 75% より優先させる。サイドパネルの style.css と同じ） */
:root { color-scheme: light dark; }
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans JP", "Hiragino Sans", Meiryo, sans-serif; font-size: 14px; line-height: 1.6; color: #1f2328; }
@media (prefers-color-scheme: dark) { body { color: #e6edf3; } }
main { max-width: 960px; margin: 0 auto; padding: 16px 24px 48px; }
h1 { font-size: 20px; }
h2 { font-size: 17px; margin-top: 32px; border-bottom: 1px solid color-mix(in srgb, currentColor 25%, transparent); }
h3 { font-size: 15px; margin-top: 20px; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; }
th, td { border: 1px solid color-mix(in srgb, currentColor 25%, transparent); padding: 4px 8px; text-align: left; vertical-align: top; }
th { background: color-mix(in srgb, currentColor 6%, transparent); }
code, pre { font-family: ui-monospace, Consolas, monospace; font-size: 0.92em; }
pre { white-space: pre-wrap; padding: 8px 12px; background: color-mix(in srgb, currentColor 5%, transparent); }
a { color: #0072b2; }
@media (prefers-color-scheme: dark) { a { color: #56b4e9; } }
`;

/** 同梱しているソフトウェアのライセンスの全文 */
export interface LicenseText {
  name: string;
  text: string;
}

/** ページの題名と目次の文言（ファイルビューアーのページでは変える） */
export interface LicensesPageLabels {
  title: string;
  notices: string;
  license: string;
}

const EXTENSION_LABELS: LicensesPageLabels = {
  title: "mojilytics のライセンス表記",
  notices: "データと、拡張機能に含めているソフトウェア・辞書",
  license: "この拡張機能のライセンス（MIT License）",
};

/** licenses.html の中身 */
export function licensesPage(notices: string, license: string, texts: LicenseText[] = [], labels: LicensesPageLabels = EXTENSION_LABELS): string {
  const fullTexts = texts
    .map((t) => `<h3>${escapeHtml(t.name)}</h3>\n<pre>${escapeHtml(t.text.replace(/\r\n?/g, "\n").trim())}</pre>`)
    .join("\n");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(labels.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(labels.title)}</h1>
<ul>
<li><a href="#notices">${escapeHtml(labels.notices)}</a></li>
<li><a href="#texts">ソフトウェアのライセンスの全文</a></li>
<li><a href="#license">${escapeHtml(labels.license)}</a></li>
</ul>
<section id="notices">
${markdownToHtml(notices, 1)}
</section>
<section id="texts">
<h2>ソフトウェアのライセンスの全文</h2>
${fullTexts}
</section>
<section id="license">
<h2>${escapeHtml(labels.license)}</h2>
${markdownToHtml(license, 1)}
</section>
</main>
</body>
</html>
`;
}
