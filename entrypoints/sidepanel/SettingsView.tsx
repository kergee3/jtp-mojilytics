// 設定画面（spec 18 章・18.3）。「共通」「文字」「単語」「このデータについて」の 4 つに区切る。
// 単語の項目は wordlytics の entrypoints/sidepanel/SettingsView.tsx から持ち込んだ。

import { useEffect, useState } from "preact/hooks";
import { HIGHLIGHT_CLASS_IDS, HIGHLIGHT_CLASS_LABELS, DEFAULT_HIGHLIGHT_COLORS } from "@/src/core/highlight-classes";
import type { PanelSize, Settings } from "@/src/shared/settings";
import { DATA_VERSION, dataSummary } from "@/src/core/kanji-db";
import type { AnalyzerStatus } from "./analyzer-client";
import { fmt } from "./CharTypeView";

/** 解析器の版（ビルドのときに package.json から埋め込む。Worker を起動していなくても出せる。spec 9.8） */
declare const __ANALYZER_VERSIONS__: Record<string, string>;

const ALL_SITES = { origins: ["<all_urls>"] };

const PANEL_SIZE_OPTIONS: [PanelSize, string][] = [
  ["normal", "標準"],
  ["large", "大（一回り大きい）"],
  ["xlarge", "特大（二回り大きい）"],
];

const GLYPH_STYLE_OPTIONS: [Settings["glyphStyle"], string][] = [
  ["auto", "自動（ページの本文が明朝系なら明朝、それ以外はゴシック）"],
  ["serif", "明朝（Noto Serif JP）"],
  ["sans", "ゴシック（Noto Sans JP）"],
];

type BoolKey = "includeRuby" | "includeHidden" | "pdfHeaderFooter" | "spaceInTotal" | "includeFunction" | "includeNumbers" | "mergeSpellingVariants";

interface Props {
  settings: Settings;
  analyzerStatus: AnalyzerStatus;
  onChange: (s: Settings) => void;
  onClose: () => void;
  /** 用語辞書の用語の数 */
  termCount: number;
  /** 用語辞書の編集画面を開く */
  onEditTerms: () => void;
}

export function SettingsView({ settings, analyzerStatus, onChange, onClose, termCount, onEditTerms }: Props) {
  const [allSites, setAllSites] = useState<boolean | null>(null);
  useEffect(() => {
    chrome.permissions.contains(ALL_SITES).then(setAllSites);
  }, []);

  const check = (key: BoolKey, label: string, note?: string) => (
    <label class="setting">
      <input type="checkbox" checked={settings[key]} onChange={(e) => onChange({ ...settings, [key]: e.currentTarget.checked })} data-testid={`setting-${key}`} />
      <span>
        {label}
        {note && <span class="note"> — {note}</span>}
      </span>
    </label>
  );

  return (
    <section class="settings" data-testid="settings">
      <header>
        <h2 tabIndex={-1}>設定</h2>
        <button onClick={onClose} data-testid="close-settings">
          閉じる
        </button>
      </header>

      <section class="settings-group" data-testid="settings-common">
        <h3>共通</h3>
        <h4>自動分析</h4>
        <p class="note">
          すべてのサイトへのアクセスを許可すると、ツールバーのアイコンをクリックしなくても、タブの切り替えやページの読み込みのたびに分析します。
        </p>
        {allSites === null ? null : allSites ? (
          <>
            <p>許可しています。</p>
            <button onClick={async () => setAllSites(!(await chrome.permissions.remove(ALL_SITES)))}>許可を取り消す</button>
          </>
        ) : (
          <button onClick={async () => setAllSites(await chrome.permissions.request(ALL_SITES))}>すべてのサイトで自動分析を許可</button>
        )}

        <h4>文字の大きさ</h4>
        <div class="panel-size-settings" role="radiogroup" aria-label="サイドパネルの文字の大きさ">
          {PANEL_SIZE_OPTIONS.map(([value, label]) => (
            <label class="setting" key={value}>
              <input
                type="radio"
                name="panelSize"
                checked={settings.panelSize === value}
                onChange={() => onChange({ ...settings, panelSize: value })}
                data-testid={`panel-size-${value}`}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <p class="note">サイドパネルの文字・ボタン・表をまとめて大きくします（ページ上のハイライトやポップアップは変わりません）。</p>

        <h4>分析の対象</h4>
        {check("includeRuby", "ルビ（ふりがな）を含める")}
        {check("includeHidden", "非表示のテキストを含める", "visibility:hidden と、画面に出ない読み上げ専用の文字。display:none は常に除外")}
        {check("pdfHeaderFooter", "PDF のヘッダー・フッター・ページ番号を含める", "多くのページの上下の端の同じ位置にある行")}
        <p class="note">分析の対象を変えると、開いているタブを分析し直します（PDF は読み直さずに数え直します）。</p>
      </section>

      <section class="settings-group" data-testid="settings-chars">
        <h3>文字</h3>
        <h4>数え方</h4>
        {check("spaceInTotal", "空白・改行・制御文字を総文字数に含める", "割合の分母が変わります")}

        <h4>ハイライトの色</h4>
        <ul class="color-settings">
          {HIGHLIGHT_CLASS_IDS.map((id) => (
            <li key={id}>
              <input
                type="color"
                value={settings.colors[id]}
                onInput={(e) => onChange({ ...settings, colors: { ...settings.colors, [id]: e.currentTarget.value } })}
                aria-label={`${HIGHLIGHT_CLASS_LABELS[id]}の色`}
              />
              {HIGHLIGHT_CLASS_LABELS[id]}
            </li>
          ))}
        </ul>
        <button onClick={() => onChange({ ...settings, colors: { ...DEFAULT_HIGHLIGHT_COLORS } })}>色を元に戻す</button>

        <h4>検索</h4>
        <label class="setting">
          <input
            type="checkbox"
            checked={settings.searchJpVariants}
            onChange={(e) => onChange({ ...settings, searchJpVariants: e.currentTarget.checked })}
            data-testid="setting-searchJpVariants"
          />
          <span>
            「異体字を同一視」で、日本の異体字も同じ字とみなす
            <span class="note">
              {" "}
              — 新字体・旧字体（国/國、沢/澤）、人名用漢字の異体字、互換漢字、人名・地名でよく使う異体字（高/髙、崎/﨑、吉/𠮷、辺/邊/邉 など）。オフのときは
              Adobe-Japan1 の異体字（IVS 付きの字など）だけを同一視します
            </span>
          </span>
        </label>

        <h4>異体字の字形を表示する書体</h4>
        <div class="glyph-style-settings">
          {GLYPH_STYLE_OPTIONS.map(([value, label]) => (
            <label class="setting" key={value}>
              <input
                type="radio"
                name="glyphStyle"
                checked={settings.glyphStyle === value}
                onChange={() => onChange({ ...settings, glyphStyle: value })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <p class="note">
          字形は Google Fonts（Noto Serif JP / Noto Sans JP）で表示します。Google Fonts に送るのは表示する候補の漢字（数文字）だけで、ページの URL や本文は送りません。
        </p>
      </section>

      <section class="settings-group" data-testid="settings-words">
        <h3>単語</h3>
        <h4>数える単語</h4>
        {check("includeFunction", "機能語を含める", "助詞・助動詞（の・は・です）、冠詞・前置詞・代名詞（the・of・it）など")}
        {check("includeNumbers", "数字を含める", "2026、3.5 など")}
        <p class="note">記号は常に数えません。数える単語を変えても、ページは読み取り直しません。</p>

        <h4>まとめ方</h4>
        {check("mergeSpellingVariants", "表記ゆれをまとめる", "子ども・子供、できる・出来る、サーバー・サーバ、e-mail・email")}
        <p class="note">
          まとめた行には「ゆれ」の印を付け、行を開くと表記の内訳を表示します。表記ゆれは読みで判定するので、意味の違う語をまとめることがあります（「かける」と「欠ける」など）。異体字（髙橋・高橋）はいつもまとめます。
        </p>

        <h4>用語辞書</h4>
        <p>
          <span data-testid="term-dict-count">{termCount.toLocaleString("ja-JP")} 用語</span>{" "}
          <button onClick={onEditTerms} data-testid="edit-terms">
            編集
          </button>
        </p>
        <p class="note">
          単語のタブで、登録した別の表記（AI と artificial intelligence と 人工知能）を 1 つの単語として数えます。フレーズと複合語の行は、ハイライトしたときの「用語に登録」でも登録できます。
        </p>
      </section>

      <AboutData analyzerStatus={analyzerStatus} />
    </section>
  );
}

/** 「このデータについて」: 拡張機能・文字のデータ・解析器の版と、ライセンス表記（spec 5.1・18.3） */
function AboutData({ analyzerStatus }: { analyzerStatus: AnalyzerStatus }) {
  const summary = dataSummary();
  const versions = __ANALYZER_VERSIONS__;
  const open = (file: string) => chrome.tabs.create({ url: chrome.runtime.getURL(file) });
  return (
    <section class="settings-group about" data-testid="about">
      <h3>このデータについて</h3>
      <dl class="about-list">
        <dt>拡張機能の版</dt>
        <dd>{chrome.runtime.getManifest().version}</dd>
        <dt>漢字の分類</dt>
        <dd>
          {DATA_VERSION.unihan}（Unihan）、{DATA_VERSION.haitou}（平成29年改訂を反映）
        </dd>
        <dt>異体字</dt>
        <dd>
          {DATA_VERSION.ivd}（Adobe-Japan1）、{DATA_VERSION.cmap}
        </dd>
        <dt>字数</dt>
        <dd>
          教育漢字 {fmt(summary.edu)}・常用漢字 {fmt(summary.joyo)}（許容字体を含む）・JIS 第1〜第4水準{" "}
          {[1, 2, 3, 4].map((l) => fmt(summary.jis[l] ?? 0)).join(" / ")}・AJ1 異体字グループ {fmt(summary.aj1Groups)}（異体字{" "}
          {fmt(summary.aj1Variants)}）
        </dd>
        <dt>日本語の解析</dt>
        <dd>kuromoji.js（@patdx/kuromoji {versions["@patdx/kuromoji"] ?? "—"}）、辞書 IPADIC</dd>
        <dt>英語の解析</dt>
        <dd>
          winkNLP {versions["wink-nlp"] ?? "—"}、英語モデル wink-eng-lite-web-model {versions["wink-eng-lite-web-model"] ?? "—"}
        </dd>
        <dt>PDF の読み取り</dt>
        <dd>PDF.js（pdfjs-dist {versions["pdfjs-dist"] ?? "—"}）</dd>
        {analyzerStatus.state === "ready" && (
          <>
            <dt>辞書の読み込み</dt>
            <dd>{analyzerStatus.loadMs.toLocaleString("ja-JP")} ms</dd>
          </>
        )}
      </dl>
      <p class="note">単語の解析と PDF の読み取りはすべてこのパソコンの中で行い、ページの内容を外部に送りません。</p>
      <p>
        <button class="link" onClick={() => open("licenses.html#notices")} data-testid="open-notices">
          データ・ソフトウェア・辞書のライセンス表記
        </button>
        {" ・ "}
        <button class="link" onClick={() => open("licenses.html#license")}>
          この拡張機能のライセンス（MIT License）
        </button>
      </p>
    </section>
  );
}
