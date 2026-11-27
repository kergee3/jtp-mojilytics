// 設定画面（spec 9 章）。

import { useEffect, useState } from "preact/hooks";
import { HIGHLIGHT_CLASS_IDS, HIGHLIGHT_CLASS_LABELS, DEFAULT_HIGHLIGHT_COLORS } from "@/src/core/highlight-classes";
import type { Settings } from "@/src/shared/settings";

const ALL_SITES = { origins: ["<all_urls>"] };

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

      <h3>分析の対象</h3>
      {check("includeRuby", "ルビ（ふりがな）を含める")}
      {check("includeHidden", "visibility:hidden のテキストを含める", "display:none は常に除外")}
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
    </section>
  );
}
