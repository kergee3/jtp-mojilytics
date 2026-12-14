// ファイルビューアーの Word の文書（docs/viewer-spec.md 4.7）。docx はテストの中で fflate で組み立てる（リポジトリに置かない）。
// 見出し・書式・段落番号・表・ルビ・リンク・画像・テキストボックス・脚注・ヘッダーとフッターを組み立て、mojilytics で数える

import { zipSync, strToU8 } from "fflate";
import type { BrowserContext } from "@playwright/test";
import { test, expect } from "../fixtures";
import { num, openPanelFor, openViewer } from "./helpers";

const total = (panel: Parameters<typeof num>[0]) => num(panel, '[data-testid="total"]');

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS = [
  `xmlns:w="${W}"`,
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"',
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
  'xmlns:v="urn:schemas-microsoft-com:vml"',
].join(" ");
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** 1×1 の PNG */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const p = (inner: string, pPr = "") => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${inner}</w:p>`;
const r = (text: string, rPr = "") => `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const image = (rid: string, descr: string) =>
  `<w:r><w:drawing><wp:inline><wp:docPr id="1" name="図" descr="${descr}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const textbox = (text: string) =>
  `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:docPr id="2" name="枠"/><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>${p(r(text))}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${p(r(text))}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;

/**
 * 本文が短いと mojilytics が本文を見つけない（200 字未満）ので、段落を足す。1 つの長い段落にすると、その段落が本文
 * （文章の重みの 85% 以上を持つ要素）になるので、分ける
 */
const LONG = Array.from({ length: 10 }, (_, i) => p(r(`港の町では、朝早くから市場が開き、${i + 1} 番目の魚が並ぶ。`))).join("");

const BODY = [
  p(r("みなと町の報告書"), '<w:pStyle w:val="a3"/>'),
  // 目次（フィールド）。コードは表示せず、結果（見出しへのリンク）だけを表示する
  p(
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:hyperlink w:anchor="_Toc1">${r("目次の項目")}</w:hyperlink>`,
  ),
  // Word の目次の項目（\h）は、HYPERLINK のフィールドの中にページ番号の PAGEREF のフィールドがある
  p(
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK \\l "_Toc1" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("目次の二つ目")}<w:r><w:tab/></w:r>` +
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGEREF _Toc1 \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("1")}<w:r><w:fldChar w:fldCharType="end"/></w:r>` +
      `<w:r><w:fldChar w:fldCharType="end"/></w:r>${r("（目次の後ろ）")}`,
  ),
  p(`<w:r><w:fldChar w:fldCharType="end"/></w:r>`),

  LONG,
  p(`<w:bookmarkStart w:id="0" w:name="_Toc1"/>${r("第一章 はじめに")}<w:bookmarkEnd w:id="0"/>`, '<w:pStyle w:val="1"/>'),
  p(
    r("太字", "<w:b/>") +
      r("斜体", "<w:i/>") +
      r("下線", '<w:u w:val="single"/>') +
      r("2", '<w:vertAlign w:val="superscript"/>') +
      r("隠し文字", "<w:vanish/>") +
      `<w:del w:id="1" w:author="a"><w:r><w:delText>消した文</w:delText></w:r></w:del>` +
      `<w:ins w:id="2" w:author="a">${r("足した文")}</w:ins>` +
      `<w:r><w:commentReference w:id="0"/></w:r>` +
      r("。"),
  ),
  p(`${r("この")}<w:r><w:ruby><w:rubyPr/><w:rt>${r("みなと")}</w:rt><w:rubyBase>${r("港")}</w:rubyBase></w:ruby></w:r>${r("の話。")}`),
  p(`<w:r><w:t>氏名</w:t><w:tab/><w:t>山田</w:t><w:br/><w:t>次の行</w:t></w:r>`),
  p(`<w:hyperlink r:id="rId12">${r("町のサイト")}</w:hyperlink>${r("と")}<w:hyperlink r:id="rId13">${r("別の文書")}</w:hyperlink>`),
  p(r("本則"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
  p(r("細目"), '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr>'),
  p(r("附則"), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
  `<w:tbl><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>
    <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p(r("見出しのセル"))}</w:tc></w:tr>
    <w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${p(r("縦の結合"))}</w:tc><w:tc>${p(r("右上"))}</w:tc></w:tr>
    <w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>${p("")}</w:tc><w:tc>${p(r("右下"))}</w:tc></w:tr>
  </w:tbl>`,
  p(image("rId10", "地図") + image("rId11", "図面")),
  p(r("枠の前の文") + textbox("枠の中の文")),
  p(r("注のある文") + `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>` + r("。")),
  `<w:sectPr><w:headerReference w:type="default" r:id="rId20"/><w:headerReference w:type="even" r:id="rId21"/><w:footerReference w:type="default" r:id="rId22"/></w:sectPr>`,
].join("");

const STYLES = `<w:styles ${NS}>
  <w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="a3"><w:name w:val="Title"/><w:basedOn w:val="a"/></w:style>
  <w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/><w:basedOn w:val="a"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
</w:styles>`;

const NUMBERING = `<w:numbering ${NS}>
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimalFullWidth"/><w:lvlText w:val="第%1条"/><w:suff w:val="space"/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val=""/><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

const FOOTNOTES = `<w:footnotes ${NS}>
  <w:footnote w:type="separator" w:id="-1">${p("<w:r><w:separator/></w:r>")}</w:footnote>
  <w:footnote w:id="1">${p(`<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${r(" 注の本文。")}`)}</w:footnote>
</w:footnotes>`;

const part = (root: string, inner: string) => `<w:${root} ${NS}>${inner}</w:${root}>`;

const rels = (list: [id: string, type: string, target: string, external?: boolean][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`)
    .join("")}</Relationships>`;

/** テスト用の docx（本文の body の中身を差し替えられる） */
function makeDocx(body = BODY): Buffer {
  const files = {
    "[Content_Types].xml": strToU8(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(rels([["rId1", "officeDocument", "word/document.xml"]])),
    "word/document.xml": strToU8(`<w:document ${NS}><w:body>${body}</w:body></w:document>`),
    "word/_rels/document.xml.rels": strToU8(
      rels([
        ["rId1", "styles", "styles.xml"],
        ["rId2", "numbering", "numbering.xml"],
        ["rId3", "footnotes", "footnotes.xml"],
        ["rId10", "image", "media/image1.png"],
        ["rId11", "image", "media/image2.emf"],
        ["rId12", "hyperlink", "https://example.com/", true],
        ["rId13", "hyperlink", "other.docx", true],
        ["rId20", "header", "header1.xml"],
        ["rId21", "header", "header2.xml"],
        ["rId22", "footer", "footer1.xml"],
      ]),
    ),
    "word/styles.xml": strToU8(STYLES),
    "word/numbering.xml": strToU8(NUMBERING),
    "word/footnotes.xml": strToU8(FOOTNOTES),
    "word/header1.xml": strToU8(part("hdr", p(r("みなと町だより")))),
    "word/header2.xml": strToU8(part("hdr", p(r("偶数ページのヘッダー")))),
    "word/footer1.xml": strToU8(part("ftr", p(r("社外秘")))),
    "word/media/image1.png": new Uint8Array(PNG),
    "word/media/image2.emf": new Uint8Array([1, 0, 0, 0]),
  };
  return Buffer.from(zipSync(files));
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

test("Word の文書の見出し・書式・段落番号・表・ルビ・リンク・画像・テキストボックス・脚注を組み立てる", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, { name: "報告書.docx", mimeType: DOCX_MIME, buffer: makeDocx() });
  const body = viewer.getByTestId("content").locator("article.docx-body");
  await expect(viewer).toHaveTitle("報告書.docx - mojilytics ビューアー");
  await expect(viewer.getByTestId("encoding")).toHaveCount(0);
  await expect(body.locator("h1")).toHaveText(["みなと町の報告書", "第一章 はじめに"]);
  await expect(body.locator("b")).toHaveText("太字");
  await expect(body.locator("i")).toHaveText("斜体");
  await expect(body.locator("u")).toHaveText("下線");
  await expect(body.locator("sup").first()).toHaveText("2");
  // 変更履歴は反映した後。隠し文字・フィールドのコード・コメントは入れない
  await expect(body).toContainText("足した文");
  for (const hidden of ["隠し文字", "消した文", "TOC", "HYPERLINK", "PAGEREF"]) await expect(body).not.toContainText(hidden);
  // HYPERLINK のフィールドはリンクにする（フィールドの後ろの文字は入れない）
  await expect(body.getByRole("link", { name: /目次の二つ目/ })).toHaveAttribute("href", "#_Toc1");
  await expect(body.getByRole("link", { name: /目次の二つ目/ })).toHaveText("目次の二つ目\t1");
  await expect(body.locator("ruby rt")).toHaveText("みなと");
  const tabbed = body.locator("p", { hasText: "氏名" });
  await expect(tabbed.locator(".docx-tab")).toHaveCount(1);
  await expect(tabbed.locator("br")).toHaveCount(1);
  // Web のページは新しいタブ。ほかの文書へのリンクはリンクにしない
  await expect(body.getByRole("link", { name: "町のサイト" })).toHaveAttribute("target", "_blank");
  await expect(body.getByRole("link", { name: "町のサイト" })).toHaveAttribute("href", "https://example.com/");
  await expect(body.locator(".link-unavailable")).toHaveText("別の文書");

  // 段落番号・箇条書きの記号は Word と同じ書式で、本文の文字として置く（番号は同じ組の段落で続く）
  expect(await body.locator(".docx-num").evaluateAll((els) => els.map((el) => el.textContent))).toEqual(["第１条 ", "•　", "第２条 "]);
  await expect(body.locator(".docx-num").first()).not.toHaveAttribute("data-mojilytics-ui", /.*/);

  // 表: 横の結合は colspan、縦の結合は rowspan
  await expect(body.locator("td")).toHaveText(["見出しのセル", "縦の結合", "右上", "右下"]);
  await expect(body.locator("td").first()).toHaveAttribute("colspan", "2");
  await expect(body.locator("td").nth(1)).toHaveAttribute("rowspan", "2");

  // 画像は blob: の URL で表示する。EMF はブラウザーで描けないので代わりの表示（数えない）
  await expect(body.locator("img")).toHaveAttribute("alt", "地図");
  await expect(body.locator("img")).toHaveAttribute("src", /^blob:/);
  await expect(body.locator(".image-skipped")).toHaveText("［画像: 図面］");
  await expect(body.locator(".image-skipped")).toHaveAttribute("data-mojilytics-ui", "");
  // テキストボックス（mc:AlternateContent）は、二重に入れない
  await expect(body.getByText("枠の中の文")).toHaveCount(1);
  await expect(body.locator(".docx-textbox")).toHaveText("枠の中の文");

  // 脚注は本文の最後に。番号のリンクで行き来する
  await expect(body.locator(".docx-notes .docx-note")).toHaveText(/注の本文。/);
  await body.locator('a[href="#footnote-1"]').click();
  await expect(viewer.getByTestId("nav-back")).toBeEnabled();

  // ヘッダー・フッターは <main> の外。偶数ページのヘッダーは、奇数・偶数ページ別指定がないので使わない
  const margins = viewer.getByTestId("docx-margins");
  await expect(margins.locator(".page-number")).toHaveText(["ヘッダー", "フッター"]);
  await expect(margins).toContainText("みなと町だより");
  await expect(margins).not.toContainText("偶数ページのヘッダー");
  await expect(viewer.locator("main")).not.toContainText("みなと町だより");

  // 「文字だけ」は段落を改行で、表のセルをタブでつなぐ
  await viewer.getByTestId("view-source").click();
  const text = await viewer.getByTestId("content").locator("pre.text-body").innerText();
  expect(text).toContain("第１条 本則\n•　細目\n第２条 附則");
  expect(text).toContain("縦の結合\t右上");
  expect(text).toContain("氏名\t山田\n次の行");
  expect(text).not.toContain("隠し文字");
  expect(text).not.toContain("［画像");
  await viewer.getByTestId("view-rendered").click();
  await expect(body.locator("h1").first()).toBeVisible();
});

test("目次のリンクで見出しへ移動し、戻る", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, { name: "報告書.docx", mimeType: DOCX_MIME, buffer: makeDocx() });
  await viewer.setViewportSize({ width: 800, height: 300 });
  await viewer.getByTestId("content").getByRole("link", { name: "目次の項目" }).click();
  const target = viewer.locator('[id="user-content-_Toc1"]');
  await expect.poll(() => target.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(150);
  await viewer.getByTestId("nav-back").click();
  await expect.poll(() => viewer.evaluate(() => scrollY)).toBeLessThan(2);
  expect(await viewer.evaluate(() => location.hash)).toBe("");
});

test("mojilytics で数える: 段落番号は本文の文字。ヘッダー・フッターは「すべて」だけで数える", async ({ context, extensionId, origin }) => {
  const viewer = await openViewer(context, origin, { name: "報告書.docx", mimeType: DOCX_MIME, buffer: makeDocx() });
  const panel = await openPanelFor(context, extensionId, viewer);
  await expect(panel.getByTestId("scope-main")).toBeChecked();
  const main = await total(panel);
  await panel.getByTestId("tab-search").click();
  await panel.getByTestId("search-input").fill("第２条");
  await expect(panel.getByTestId("search-count")).toHaveText("1 / 1 件");
  await panel.getByTestId("tab-charTypes").click();
  // 「みなと町だより」（7 字）と「社外秘」（3 字）。欄の見出しと種類の名前は数えない
  await panel.getByTestId("scope-all").check();
  await expect.poll(() => total(panel)).toBe(main + 7 + 3);
});

/** ファイルを選んで、エラーを待つ */
async function openFailing(context: BrowserContext, origin: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const viewer = await context.newPage();
  await viewer.goto(`${origin}/viewer/index.html`);
  await viewer.getByTestId("file-input").setInputFiles(file);
  return viewer;
}

test("名前で分からない ZIP も、中身が Word の文書なら開く。Excel の ZIP は開かない", async ({ context, origin }) => {
  const viewer = await openViewer(context, origin, { name: "報告書", mimeType: "application/octet-stream", buffer: makeDocx(p(r("名前のない文書。"))) });
  await expect(viewer.getByTestId("content").locator("article.docx-body p")).toHaveText("名前のない文書。");
  const xlsx = Buffer.from(zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "xl/workbook.xml": strToU8("<workbook/>") }));
  await viewer.getByTestId("file-input").setInputFiles({ name: "表.xlsx", mimeType: "", buffer: xlsx });
  await expect(viewer.getByTestId("error")).toHaveText(/文字のファイルではないため、開けません。開けるのはテキスト・Markdown・PDF・Word（\.docx）のファイルです。/);
  // 表示中の文書は残す
  await expect(viewer.getByTestId("file-name")).toHaveText("報告書");
});

test("古い Word の文書・パスワード付きの文書・壊れた文書は、理由を出して開かない", async ({ context, origin }) => {
  const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(504).fill(0)]);
  const viewer = await openFailing(context, origin, { name: "古い.doc", mimeType: "application/msword", buffer: ole });
  await expect(viewer.getByTestId("error")).toHaveText(/古い Word の文書（\.doc）は開けません。/);
  await viewer.getByTestId("file-input").setInputFiles({ name: "秘密.docx", mimeType: DOCX_MIME, buffer: ole });
  await expect(viewer.getByTestId("error")).toHaveText(/パスワード付きの Word の文書は開けません。/);
  await viewer.getByTestId("file-input").setInputFiles({ name: "壊れた.docx", mimeType: DOCX_MIME, buffer: Buffer.from("ただの文字") });
  await expect(viewer.getByTestId("error")).toHaveText(/Word の文書を読み込めませんでした/);
  // 中身が ZIP でも、文書の本体がなければ壊れた文書
  const empty = Buffer.from(zipSync({ "a.txt": strToU8("a") }));
  await viewer.getByTestId("file-input").setInputFiles({ name: "空.docx", mimeType: DOCX_MIME, buffer: empty });
  await expect(viewer.getByTestId("error")).toHaveText(/Word の文書を読み込めませんでした/);
  await expect(viewer.getByTestId("file-name")).toHaveCount(0);
});
