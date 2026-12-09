// ライセンス表記のページ（2.0.0 で wordlytics のテストにした。コードブロックと全文を加えたもの）。

import { describe, expect, it } from "vitest";
import { licensesPage, markdownToHtml } from "@/scripts/licenses-page";

describe("markdownToHtml", () => {
  it("見出し・段落・表・リンク・コード・URL", () => {
    const md = [
      "# 表記",
      "",
      "`dict/` の辞書",
      "",
      "| ソフトウェア | ライセンス |",
      "|------|-----------|",
      "| [winkNLP](https://winkjs.org/wink-nlp/) | MIT License |",
      "",
      "全文: https://opensource.org/license/mit",
    ].join("\n");
    expect(markdownToHtml(md, 1)).toBe(
      [
        "<h2>表記</h2>",
        "<p><code>dict/</code> の辞書</p>",
        "<table>",
        "<thead><tr><th>ソフトウェア</th><th>ライセンス</th></tr></thead>",
        '<tbody><tr><td><a href="https://winkjs.org/wink-nlp/" target="_blank" rel="noopener">winkNLP</a></td><td>MIT License</td></tr></tbody>',
        "</table>",
        '<p>全文: <a href="https://opensource.org/license/mit" target="_blank" rel="noopener">https://opensource.org/license/mit</a></p>',
      ].join("\n"),
    );
  });

  it("コードブロックは <pre> にし、中の改行と特殊文字をそのまま残す", () => {
    expect(markdownToHtml("前\n\n```\nCopyright <NAIST>\n\n  indented\n```\n\n後")).toBe("<p>前</p>\n<pre>Copyright &lt;NAIST&gt;\n\n  indented</pre>\n<p>後</p>");
  });

  it("HTML の特殊文字はエスケープする", () => {
    expect(markdownToHtml('a <b> & "c"')).toBe("<p>a &lt;b&gt; &amp; &quot;c&quot;</p>");
  });
});

describe("licensesPage", () => {
  it("文字コードを指定し、ライセンスの全文を入れる", () => {
    const html = licensesPage("# Notices", "MIT License\r\n\r\nCopyright (c) 2026 kergee3 <x>\r\n\r\nPermission is hereby granted,\r\nfree of charge", [
      { name: "Apache License 2.0", text: "  Apache\r\n  <Version 2.0>\r\n" },
    ]);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain("<h2>Notices</h2>");
    expect(html).toContain("<h3>Apache License 2.0</h3>\n<pre>Apache\n  &lt;Version 2.0&gt;</pre>");
    expect(html).toContain("<p>MIT License</p>\n<p>Copyright (c) 2026 kergee3 &lt;x&gt;</p>\n<p>Permission is hereby granted, free of charge</p>");
  });
});
