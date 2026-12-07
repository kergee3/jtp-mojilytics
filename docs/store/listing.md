# Chrome ウェブストアの掲載情報

デベロッパー ダッシュボード（https://chrome.google.com/webstore/devconsole ）に入力する内容の下書き。画像はこのフォルダーにある（作り直し方は `docs/development.md` の G）。

## パッケージ

- `npm run zip` で `.output/mojilytics-<version>-chrome.zip` を作り、ダッシュボードの「パッケージ」にアップロードする
- 版を上げるときは `package.json` の `version` を変える（manifest の `version` になる）

## ストアの掲載情報

| 項目 | 内容 |
|---|---|
| 名前 | mojilytics - 文字種・漢字分類の分析（manifest の `name`。1.3.0 で「mojilytics」から変更） |
| 概要（132 文字まで） | ページ内の文字種・漢字分類を分析し、Adobe-Japan1 異体字を選んでコピーできます（manifest の `description`） |
| カテゴリ | 仕事効率化 › ツール |
| 言語 | 日本語 |
| アイコン | `public/icon/128.png`（パッケージに入っているもの） |
| スクリーンショット（1280×800） | `screenshot-1-char-types.png` 〜 `screenshot-5-jp-variants.png` |
| 小さいプロモーション タイル（440×280） | `promo-small-440x280.png` |
| ホームページの URL | https://github.com/kergee3/jtp-mojilytics |
| サポートの URL | https://github.com/kergee3/jtp-mojilytics/issues |

### 説明

```
mojilytics は、Web ページの文字を分析するサイドパネルの拡張機能です。ツールバーのアイコンをクリックすると、開いているページの文字を数えて、種類ごとの割合を表示します。パネルの左上の「再分析」を押すと、ハイライトや検索を消して、最初から分析し直します。

■ 文字種の分析
ひらがな・カタカナ・漢字・記号・数字・英字・絵文字の延べ文字数、割合、種類数を表示します。文字の一覧では、出現回数の多い順に文字を並べます。文字をクリックすると、ページの中のその字をハイライトし、出てくる場所へスクロールします。一覧は「文字 回数」の形でコピーでき、表計算ソフトに貼り付けられます。

■ 漢字の分類
教育漢字（学年別）・常用漢字・常用外、JIS X 0213 の第1〜第4水準、Adobe-Japan1 の異体字の有無で漢字を分類します。選んだ分類の漢字を、ページの上で色分けしてハイライトできます。チェックを入れると、その分類の最初の漢字までページをスクロールします。

「教育外」を選ぶと、教育漢字でない漢字をハイライトします。学年を指定すれば、その学年までに習わない漢字をハイライトできます。たとえば「4年まで」にすると、小学 4 年生向けの文章に、まだ習わない漢字がないかを確かめられます。

■ 検索と異体字
ページ内を検索し、ヒットをハイライトします。異体字（「葛」と IVS 付きの「葛󠄀」など）を同じ字とみなして検索できます。設定をオンにすると、日本の異体字（国/國、高/髙、崎/﨑、辺/邊/邉 など）も同じ字とみなします。

検索でヒットした字に Adobe-Japan1 の異体字があれば、字形の候補を並べて表示します。候補をクリックすると、その字形をクリップボードにコピーします（異体字は IVS 付きでコピーします）。ページの上の字をクリックしても、候補を選べます。

■ 分析する範囲（本文・選択部分）
パネルの上の「すべて／本文／選択部分」で、分析する範囲を切り替えられます。既定の「本文」では、ページの中で文章が集まっている部分を自動で見つけ、メニューや目次、フッターを除いて数えます。「範囲を表示」を押すと、数えた部分に色を付けます。「選択部分」にすると、ページで選択した部分の文字だけを数えます。漢字の分類やハイライト、検索も、選んだ範囲だけが対象になります。画面に出ない読み上げ専用の文字は数えません。

■ プライバシー
ページの内容は、ブラウザーの中で分析するだけで、外部に送ることも保存することもありません。保存するのは設定だけです。異体字の字形を表示するときだけ、Google Fonts から候補の漢字（数文字）のフォントを読み込みます。

■ 自動分析（任意）
設定画面ですべてのサイトへのアクセスを許可すると、アイコンをクリックしなくても、タブの切り替えやページの読み込みのたびに分析します。許可はいつでも取り消せます。
```

## プライバシーへの取り組み

### 単一用途の説明

```
Web ページの文字を分析し（文字種と漢字の分類の集計・ハイライト・検索）、漢字の異体字を確かめてコピーする。
Analyze the characters on a web page (count, highlight, and search by character type and kanji class) and inspect and copy kanji variants.
```

### 権限が必要な理由

ダッシュボードには、manifest の `permissions` の 6 つの欄が表示される。任意のホストの権限（`optional_host_permissions`）の欄は、2026年11月の時点では表示されなかった（テスト手順の 5 で説明している）。

| 権限 | 理由 |
|---|---|
| sidePanel | 分析の結果と操作をサイドパネルに表示するため。 / To show the analysis results and controls in the side panel. |
| activeTab | ツールバーのアイコンをクリックしたタブのテキストを読み取り、分析するため。利用者が操作したタブだけに一時的にアクセスする。 / To read and analyze the text of the tab where the user clicked the toolbar icon. Access is temporary and limited to that tab. |
| scripting | 分析の対象のタブに、テキストを読み取ってハイライトを付けるスクリプトを注入するため。 / To inject the script that reads the page text and draws highlights into the tab being analyzed. |
| storage | 設定（文字の大きさ、ハイライトの色、検索のオプションなど）を保存するため。 / To save the user's settings (text size, highlight colors, search options). |
| clipboardWrite | 選んだ異体字をクリップボードにコピーするため。 / To copy the kanji variant the user selected to the clipboard. |
| offscreen | サイドパネルやページの中からクリップボードに書き込めないとき、オフスクリーン ドキュメントでコピーするため。 / To copy to the clipboard through an offscreen document when the side panel or page cannot write to it directly. |
| ホストの権限（任意: `<all_urls>`） | 利用者が設定画面で許可したときだけ、アイコンをクリックしなくても、タブの切り替えやページの読み込みのたびに分析するため。既定では許可していない。 / Optional. Only when the user grants it in the settings, to analyze pages automatically on tab switches and page loads without clicking the icon. Not granted by default. |

### リモートコード

2026年11月のダッシュボード（プライバシーのタブ）には、この欄が表示されなかった。Manifest V3 の拡張機能はリモートのコードを実行できないためと思われる。欄が表示されたときは、次のように答える（「いいえ、リモートコードを使用していません」を選ぶ）。

```
いいえ。実行するコードはすべてパッケージに含めている。Google Fonts から読み込むのはフォント（CSS とフォントファイル）だけで、スクリプトは読み込まない。
No. All executed code is included in the package. Only fonts (CSS and font files) are loaded from Google Fonts; no scripts are loaded remotely.
```

### データの使用

- 収集するデータ: どの項目（個人を特定できる情報、健康情報、金融情報、認証情報、個人的なコミュニケーション、位置情報、ウェブ履歴、ユーザーのアクティビティ、ウェブサイトのコンテンツ）にもチェックを入れない
- 次の 3 つの宣言にチェックを入れる
  - 承認されている用途以外で、ユーザーデータを第三者に販売、転送しない
  - アイテムの単一用途と関係のない目的で、ユーザーデータを使用、転送しない
  - 信用力を判断する目的または融資目的で、ユーザーデータを使用、転送しない
- プライバシー ポリシーの URL: https://github.com/kergee3/jtp-mojilytics/blob/main/PRIVACY.md

## テスト手順

「アクセス › テスト手順」に入れる、審査の担当者向けの手順（500 文字まで。この文面は改行を含めて 496 文字）。

```
No login needed.
1. Open a Japanese page (e.g. https://ja.wikipedia.org/wiki/葛飾区) and click the toolbar icon. The side panel shows character type counts.
2. 漢字分類 tab: check 常用外 to highlight those kanji on the page.
3. 検索 tab: type 葛. Select a hit to see variant glyphs; click one to copy it.
4. Select page text, then click 選択部分 at the top: only the selection is counted.
5. Optional all-sites permission: 設定 > 自動分析 > grant. Used only to re-analyze on tab switch/page load. Not granted by default.
```

## 配布

- 公開設定: 公開（または、限定公開で試してから公開）
- 地域: すべての地域
