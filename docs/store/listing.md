# Chrome ウェブストアの掲載情報

デベロッパー ダッシュボード（https://chrome.google.com/webstore/devconsole ）に入力する内容の下書き。画像はこのフォルダーにある（作り直し方は `docs/development.md` の G）。

2.0.0 は、公開中のアイテム（`epcmppfebmjfkbknhhleepkcfelpglmf`）の更新として出した（新しいアイテムにはしない。development.md の「wordlytics の統合」）。2.2.0 も同じアイテムの更新で、PDF の分析（development.md の Phase 17）と、PDF を mojilytics ビューアーで開く機能（Phase 18〜19）を加える。ビューアーは拡張機能の外の Web アプリで、GitHub Pages に先に出ている。説明文と変更点には、2.2.0 の提出までにビューアーに加えた Word の文書（Phase 20）と PDF のページ表示（Phase 21）も書く。2.1.0（PDF の分析だけ）は公開せず、2.2.0 にまとめた（development.md の Phase 17 の「2.1.0 はストアに出さない」）。

## パッケージ

- `npm run zip` で `.output/mojilytics-<version>-chrome.zip` を作り、ダッシュボードの「パッケージ」にアップロードする（2.0.0 から約 17MB。ほとんどが単語の解析の辞書。2.2.0 は pdf.js の分 0.9MB 増えて 17.61MB。2026-12-15 に fafabef で作り直した）
- 版を上げるときは `package.json` の `version` を変える（manifest の `version` になる）

## ストアの掲載情報

| 項目 | 内容 |
|---|---|
| 名前 | mojilytics - 文字・単語の分析（manifest の `name`。1.3.0 で「mojilytics」から「mojilytics - 文字種・漢字分類の分析」に、2.0.0 で今の名前に変更） |
| 概要（132 文字まで） | ページや PDF の文字種・漢字分類と、日本語・英語の単語の出現頻度を分析します。異体字のコピー、フレーズ・共起語・ワードクラウドにも対応（manifest の `description`。2.1.0 で「ページや PDF の」にした） |
| カテゴリ | 仕事効率化 › ツール |
| 言語 | 日本語 |
| アイコン | `public/icon/128.png`（パッケージに入っているもの） |
| スクリーンショット（1280×800） | `screenshot-1-char-types.png`・`screenshot-2-kanji-classes.png`・`screenshot-3-words.png`・`screenshot-4-phrases.png`・`screenshot-5-search-variants.png`（タブごとに 1 枚） |
| 小さいプロモーション タイル（440×280） | `promo-small-440x280.png` |
| ホームページの URL | https://github.com/kergee3/jtp-mojilytics |
| サポートの URL | https://github.com/kergee3/jtp-mojilytics/issues |

### 説明

```
mojilytics は、Web ページの日本語テキストを、文字と単語の両面から分析するサイドパネルの拡張機能です。ツールバーのアイコンをクリックすると、開いているページの文字を数えて、種類ごとの割合を表示します。「単語」のタブを開くと、日本語と英語のテキストを単語に分け、出現回数の多い順に一覧します。パネルの左上の「分析」を押すと、ハイライトや検索を消して、最初から分析し直します。

■ 文字種の分析
ひらがな・カタカナ・漢字・記号・数字・英字・絵文字の延べ文字数、割合、種類数を表示します。文字の一覧では、出現回数の多い順に文字を並べます。文字をクリックすると、ページの中のその字をハイライトし、出てくる場所へスクロールします。一覧は「文字 回数」の形でコピーでき、表計算ソフトに貼り付けられます。

■ 漢字の分類
教育漢字（学年別）・常用漢字・常用外、JIS X 0213 の第1〜第4水準、Adobe-Japan1 の異体字の有無で漢字を分類します。選んだ分類の漢字を、ページの上で色分けしてハイライトできます。チェックを入れると、その分類の最初の漢字までページをスクロールします。

「教育外」を選ぶと、教育漢字でない漢字をハイライトします。学年を指定すれば、その学年までに習わない漢字をハイライトできます。たとえば「4年まで」にすると、小学 4 年生向けの文章に、まだ習わない漢字がないかを確かめられます。

■ 単語とフレーズ
日本語は形態素解析（kuromoji.js）、英語は自然言語処理のライブラリ（winkNLP）で単語に分けます。日本語の文章の中の英単語や英文も、英語として数えます。

「単語」のタブでは、活用や単数・複数をまとめた形（進めた → 進める、dogs → dog）で数えます。続けて出る名詞の並び（地球温暖化、climate change）は 1 語として数えます。行を開くと、どの表記が何回出てきたか（dog 2・dogs 3）と、その語が複合語の中に何回出てきたか（気候 → 気候変動 51 など）を表示します。「フレーズ」のタブでは、助詞や前置詞を含む 2〜3 語の言い回し（気温の上昇、影響を受ける、effects of climate change）を数えます。

単語をクリックすると、ページの中の出現をすべてハイライトし、最初の出現へスクロールします。◀ ▶ ボタンや ← → キーで、前後の出現へ移れます。

既定では、名詞・動詞・形容詞などの内容語だけを数えます。「する」「also」のように、どのページでも上位に来る語も除きます。設定で、助詞・助動詞や冠詞・前置詞などの機能語、数字も含められます。

■ 共起語・ワードクラウド
単語とフレーズのタブは、上位 100 語を回数に応じた大きさで並べたワードクラウドで表示します。「一覧」に切り替えると、すべての語を回数の多い順に表で見られます（選んだ表示は次に開いたときも使います）。ワードクラウドの配色は 4 種類から選べ、PNG 画像として保存できます。ハイライトしている単語の「共起語」で、その単語と同じ文に出てくる単語を、回数と関連度の順に一覧します。

■ 用語辞書と表記ゆれ
略語と正式名（AI と artificial intelligence と 人工知能）や、分野の用語を登録すると、1 つの単語として数えます。フレーズの行から登録することもできます。設定で、表記ゆれ（子ども・子供、サーバー・サーバ）をまとめて数えることもできます。

■ 絞り込みとコピー
単語の一覧は、言語（日本語・英語）や文字列で絞り込めます。一覧はタブ区切りでコピーしたり、CSV ファイルに保存したりでき、表計算ソフトで使えます。

■ 検索と異体字
ページ内を検索し、ヒットをハイライトします。異体字（「葛」と IVS 付きの「葛󠄀」など）を同じ字とみなして検索できます。設定をオンにすると、日本の異体字（国/國、高/髙、崎/﨑、辺/邊/邉 など）も同じ字とみなします。

検索でヒットした字に Adobe-Japan1 の異体字があれば、字形の候補を並べて表示します。候補をクリックすると、その字形をクリップボードにコピーします（異体字は IVS 付きでコピーします）。ページの上の字をクリックしても、候補を選べます。

■ 分析する範囲（本文・選択部分）
パネルの上の「すべて／本文／選択部分」で、分析する範囲を切り替えられます。既定の「本文」では、ページの中で文章が集まっている部分を自動で見つけ、メニューや目次、フッターを除いて数えます。「範囲を表示」を押すと、数えた部分に色を付けます。「選択部分」にすると、ページで選択した部分だけを数えます。文字の分類やハイライト、検索、単語の一覧も、選んだ範囲だけが対象になります。画面に出ない読み上げ専用の文字は数えません。

■ PDF の分析
Chrome で開いた PDF も、アイコンをクリックするだけで分析できます。文字種・漢字分類・単語・フレーズ・検索のタブが使えます。PDF の見た目の行やページの境で切れた文や語（「シス／テム」）はつなぎ直して数え、表のセルの中で折り返した行もつなぎます。多くのページの上下の端にあるヘッダー・フッター・ページ番号は、既定では数えません（設定で数えられます）。画像だけの PDF やパスワード付きの PDF は分析できません。大きさの上限は 30MB です。

Chrome の PDF の表示では、ページの中のハイライトと出現への移動はできません。パネルの「ビューアーで開く」を押すと、PDF を mojilytics ビューアー（https://kergee3.github.io/jtp-mojilytics/ ）の新しいタブに渡し、元のページの見た目のまま表示します。ビューアーでは、ページの上の字にハイライトが付き、出現への移動・選択部分の分析も使えます。拡大・縮小、回転、ページの縮小版としおりでの移動にも対応しています。表示を「テキスト」に切り替えると、ページごとの読みやすいテキスト（表・図・太字などの書体・リンク付き）として表示します。初めて押したときは、ビューアーのサイト（kergee3.github.io）へのアクセスの許可を求めます。

■ mojilytics ビューアー
mojilytics ビューアーは、テキスト・Markdown・PDF・Word（.docx）のファイルを Web ページとして表示する Web アプリです。パソコンの中の Shift_JIS のテキストや Markdown のファイルも、画面にドロップすれば表示でき、mojilytics で分析できます。コピーした文字や、Web ページ・Word からコピーした内容も、貼り付けて表示できます。ファイルはブラウザーの中で表示するだけで、どこにも送りません。

■ プライバシー
ページや PDF の内容は、ブラウザーの中で分析するだけで、外部に送ることも保存することもありません。PDF を分析するときは、表示している PDF を同じ URL から読み込み直し、拡張機能の中で文字を取り出します。「ビューアーで開く」では、PDF を同じ Chrome の中のビューアーのタブに渡すだけで、サーバーには送りません。単語の分割に使う辞書と解析のプログラム、PDF の読み取り（PDF.js）は拡張機能に含めています。保存するのは設定と、利用者が登録した用語辞書だけです（用語辞書はパソコンの中にだけ保存し、同期しません）。異体字の字形を表示するときだけ、Google Fonts から候補の漢字（数文字）のフォントを読み込みます。

■ 自動分析（任意）
設定画面ですべてのサイトへのアクセスを許可すると、アイコンをクリックしなくても、タブの切り替えやページの読み込みのたびに分析します。許可はいつでも取り消せます。
```

### 2.2.0 の変更点（「新機能」などに書く場合）

```
2.2.0 で、PDF の分析を加えました。Chrome で開いた PDF でアイコンをクリックすると、文字種・漢字分類・単語・フレーズ・検索のタブで分析できます。見た目の行やページの境で切れた文や表のセルの中の語はつなぎ直して数え（罫線で囲まれた表はセルごとに分けます）、ヘッダー・フッター・ページ番号は既定では数えません。パネルの「ビューアーで開く」を押すと、PDF を mojilytics ビューアー（Web アプリ）で元のページの見た目のまま開き、ページの上の字のハイライトと出現への移動も使えます（読みやすいテキストの表示にも切り替えられ、図・書体・目次などのリンクも反映します）。ビューアーでは、パソコンの中のテキスト・Markdown・Word の文書も表示して分析できます。
```

### 2.0.0 の変更点

```
2.0.0 で、単語の出現頻度の分析を加えました。「単語」「フレーズ」のタブで、日本語と英語の単語を数えて一覧し、ページの中の出現をハイライトします。共起語、ワードクラウド、用語辞書、一覧のコピーと CSV 保存にも対応しています。単語の解析は「単語」か「フレーズ」のタブを開いたときに始まるので、文字の分析だけを使う場合の動作は今までと変わりません。
```

## プライバシーへの取り組み

### 単一用途の説明

文字の分析と単語の分析を、「Web ページのテキストを分析する」という 1 つの用途として書く。

```
Web ページのテキストを分析する。文字種・漢字分類と、日本語・英語の単語の出現頻度を数え、ページ上でハイライト・検索し、漢字の異体字を確かめてコピーする。
Analyze the text of a web page: count characters by type and kanji class and Japanese/English words by frequency, highlight and search them on the page, and inspect and copy kanji variants.
```

### 権限が必要な理由

ダッシュボードには、manifest の `permissions` の 6 つの欄が表示される。任意のホストの権限（`optional_host_permissions`）の欄は、2026年11月の時点では表示されなかった（テスト手順の 5 で説明している）。2.0.0 で権限は変えていない（storage の理由に用語辞書を加えた）。2.2.0 でも manifest の権限は変えていない（activeTab の理由に PDF を、任意のホストの権限の理由にビューアーを加えた）。

| 権限 | 理由 |
|---|---|
| sidePanel | 分析の結果と操作をサイドパネルに表示するため。 / To show the analysis results and controls in the side panel. |
| activeTab | ツールバーのアイコンをクリックしたタブのテキストを読み取り、分析するため。PDF のタブでは、表示している PDF を読み込み直して分析する。利用者が操作したタブだけに一時的にアクセスする。 / To read and analyze the text of the tab where the user clicked the toolbar icon. On a PDF tab, to re-read the displayed PDF and analyze it. Access is temporary and limited to that tab. |
| scripting | 分析の対象のタブに、テキストを読み取ってハイライトを付けるスクリプトを注入するため。 / To inject the script that reads the page text and draws highlights into the tab being analyzed. |
| storage | 設定（文字の大きさ、ハイライトの色、検索のオプションなど）と、利用者が登録した用語辞書を保存するため。 / To save the user's settings (text size, highlight colors, search options) and the user's term dictionary. |
| clipboardWrite | 選んだ異体字をクリップボードにコピーするため。 / To copy the kanji variant the user selected to the clipboard. |
| offscreen | サイドパネルやページの中からクリップボードに書き込めないとき、オフスクリーン ドキュメントでコピーするため。 / To copy to the clipboard through an offscreen document when the side panel or page cannot write to it directly. |
| ホストの権限（任意: `<all_urls>`） | 利用者が設定画面で許可したときだけ、アイコンをクリックしなくても、タブの切り替えやページの読み込みのたびに分析するため。2.2.0 から、その一部の `file:///*` を、パソコンの中の PDF を読めなかったときに、利用者がパネルのボタンで許可したときだけ使う。同じく `https://kergee3.github.io/*` を、利用者が「ビューアーで開く」を押したときだけ求め、開いたビューアーのタブに PDF を渡して分析する。既定では許可していない。 / Optional. Only when the user grants it in the settings, to analyze pages automatically on tab switches and page loads without clicking the icon. Since 2.2.0, its subset `file:///*` is requested only when the user clicks a button in the panel to read a local PDF file opened in Chrome, and its subset `https://kergee3.github.io/*` only when the user clicks "Open in viewer" to hand the PDF to our web viewer tab and analyze it. Not granted by default. |

### リモートコード

2026年11月のダッシュボード（プライバシーのタブ）には、この欄が表示されなかった。Manifest V3 の拡張機能はリモートのコードを実行できないためと思われる。欄が表示されたときは、次のように答える（「いいえ、リモートコードを使用していません」を選ぶ）。

```
いいえ。実行するコードはすべてパッケージに含めている。単語の解析の辞書とモデル、PDF の読み取り（PDF.js とその Worker・CMap）もパッケージに含めている。Google Fonts から読み込むのはフォント（CSS とフォントファイル）だけで、スクリプトは読み込まない。
No. All executed code is included in the package, as are the dictionary and model for word analysis and PDF.js (with its worker and CMaps) for reading PDFs. Only fonts (CSS and font files) are loaded from Google Fonts; no scripts are loaded remotely.
```

### データの使用

- 収集するデータ: どの項目（個人を特定できる情報、健康情報、金融情報、認証情報、個人的なコミュニケーション、位置情報、ウェブ履歴、ユーザーのアクティビティ、ウェブサイトのコンテンツ）にもチェックを入れない
- 次の 3 つの宣言にチェックを入れる
  - 承認されている用途以外で、ユーザーデータを第三者に販売、転送しない
  - アイテムの単一用途と関係のない目的で、ユーザーデータを使用、転送しない
  - 信用力を判断する目的または融資目的で、ユーザーデータを使用、転送しない
- プライバシー ポリシーの URL: https://github.com/kergee3/jtp-mojilytics/blob/main/PRIVACY.md（2.2.0 で PDF とビューアーのことを書き加えた。main に push すると、この URL に出る）

## テスト手順

「アクセス › テスト手順」に入れる、審査の担当者向けの手順（500 文字まで。この文面は改行を含めて 496 文字。2.2.0 で PDF とビューアーの手順を加え、ほかを短くした）。

```
No login needed.
1. Open https://ja.wikipedia.org/wiki/葛飾区, click the toolbar icon: character counts.
2. 漢字分類 tab: check 常用外 to highlight kanji.
3. 単語 tab: word cloud. Click a word to highlight; ◀ ▶ move.
4. 検索 tab: type 葛, click a variant to copy.
5. Open https://www.scj.go.jp/ja/info/kohyo/pdf2/kohyo-26-k260730.pdf, click the icon: counts, words.
6. Click ビューアーで開く, allow kergee3.github.io: it opens in our viewer with highlights.
7. Optional all-sites permission (設定 > 自動分析), off by default.
```

## 配布

- 公開設定: 公開（または、限定公開で試してから公開）
- 地域: すべての地域
