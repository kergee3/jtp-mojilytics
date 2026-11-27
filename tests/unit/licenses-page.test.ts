import { describe, expect, it } from "vitest";
import { licensesPage, markdownToHtml } from "@/scripts/licenses-page";

describe("markdownToHtml", () => {
  it("見出し・段落・表・リンク・コード・URL", () => {
    const md = [
      "# 表記",
      "",
      "`src/data/` の文字データ",
      "",
      "| 資料 | ライセンス |",
      "|------|-----------|",
      "| Unihan `kJis0` | [Unicode License v3](https://www.unicode.org/license.txt) |",
      "",
      "全文: https://opensource.org/license/mit",
    ].join("\n");
    expect(markdownToHtml(md, 1)).toBe(
      [
        "<h2>表記</h2>",
        "<p><code>src/data/</code> の文字データ</p>",
        "<table>",
        "<thead><tr><th>資料</th><th>ライセンス</th></tr></thead>",
        '<tbody><tr><td>Unihan <code>kJis0</code></td><td><a href="https://www.unicode.org/license.txt" target="_blank" rel="noopener">Unicode License v3</a></td></tr></tbody>',
        "</table>",
        '<p>全文: <a href="https://opensource.org/license/mit" target="_blank" rel="noopener">https://opensource.org/license/mit</a></p>',
      ].join("\n"),
    );
  });

  it("HTML の特殊文字はエスケープする", () => {
    expect(markdownToHtml("a <b> & \"c\"")).toBe("<p>a &lt;b&gt; &amp; &quot;c&quot;</p>");
  });
});

describe("licensesPage", () => {
  it("文字コードを指定し、ライセンスの全文を段落ごとにエスケープして入れる", () => {
    const html = licensesPage("# Notices", "MIT License\r\n\r\nCopyright (c) 2026 kergee <x>\r\n\r\nPermission is hereby granted,\r\nfree of charge");
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain("<h2>Notices</h2>");
    expect(html).toContain("<p>MIT License</p>\n<p>Copyright (c) 2026 kergee &lt;x&gt;</p>\n<p>Permission is hereby granted, free of charge</p>");
  });
});
