// 設定画面（spec 9 章）。

import { useEffect, useState } from "preact/hooks";
import { HIGHLIGHT_CLASS_IDS, HIGHLIGHT_CLASS_LABELS, DEFAULT_HIGHLIGHT_COLORS } from "@/src/core/highlight-classes";
import type { PanelSize, Settings } from "@/src/shared/settings";
import { DATA_VERSION, dataSummary } from "@/src/core/kanji-db";
import { fmt } from "./CharTypeView";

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

export function SettingsView({ settings, onChange, onClose }: { settings: Settings; onChange: (s: Settings) => void; onClose: () => void }) {
  const [allSites, setAllSites] = useState<boolean | null>(null);
  useEffect(() => {
    chrome.permissions.contains(ALL_SITES).then(setAllSites);
  }, []);

  const check = (key: "includeRuby" | "includeHidden" | "spaceInTotal", label: string, note?: string) => (
    <label class="setting">
      <input type="checkbox" checked={settings[key]} onChange={(e) => onChange({ ...settings, [key]: e.currentTarget.checked })} />
      <span>
        {label}
        {note && <span class="note"> — {note}</span>}
      </span>
    </label>
  );

  return (
    <section class="settings" data-testid="settings">
      <header>
        <h2>設定</h2>
        <button onClick={onClose}>閉じる</button>
      </header>

      <h3>自動分析</h3>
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

      <h3>文字の大きさ</h3>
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

      <h3>分析の対象</h3>
      {check("includeRuby", "ルビ（ふりがな）を含める")}
      {check("includeHidden", "非表示のテキストを含める", "visibility:hidden と、画面に出ない読み上げ専用の文字。display:none は常に除外")}
      {check("spaceInTotal", "空白・改行・制御文字を総文字数に含める", "割合の分母が変わります")}
      <p class="note">分析の対象を変えると、開いているタブを分析し直します。</p>

      <h3>ハイライトの色</h3>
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

      <h3>検索</h3>
      <label class="setting">
        <input
          type="checkbox"
          checked={settings.searchJpVariants}
          onChange={(e) => onChange({ ...settings, searchJpVariants: e.currentTarget.checked })}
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

      <h3>異体字の字形を表示する書体</h3>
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

      <AboutData />
    </section>
  );
}

/** 「このデータについて」: 拡張機能とデータの版、ライセンス表記（spec 5.1） */
function AboutData() {
  const summary = dataSummary();
  const open = (file: string) => chrome.tabs.create({ url: chrome.runtime.getURL(file) });
  return (
    <section class="about" data-testid="about">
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
      </dl>
      <p>
        <button class="link" onClick={() => open("licenses.html#notices")}>
          データのライセンス表記
        </button>
        {" ・ "}
        <button class="link" onClick={() => open("licenses.html#license")}>
          この拡張機能のライセンス（MIT License）
        </button>
      </p>
    </section>
  );
}
