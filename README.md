# mojilytics
Chrome Extension for Kanji analysis, variation characters and word frequency

Webページの日本語テキストを、文字と単語の両面から分析する Chrome 拡張機能です。

- **文字種**: ひらがな・カタカナ・漢字・英字・記号などの文字数と割合を表示します
- **漢字分類**: 教育漢字（学年別）・常用漢字・JIS X 0213 の水準・Adobe-Japan1 異体字で漢字を分類し、選んだ分類の字をページ上でハイライトします
- **単語**: 日本語・英語のテキストを単語に分け、活用や単数・複数をまとめた形（進めた → 進める、dogs → dog）で、出現頻度順に一覧します。続けて出る名詞の並び（地球温暖化、climate change）は 1 語として数えます。単語をクリックすると、ページ上の出現箇所をハイライトします
- **フレーズ**: 助詞や前置詞を含む 2〜3 語の言い回し（気温の上昇、影響を受ける、effects of climate change）を数えます
- **検索と異体字**: ページ内を検索し、異体字（葛 と 葛󠄀 など）の字形を見比べて、選んだ字をコピーできます
- **共起語・ワードクラウド・用語辞書**: ハイライトしている単語と同じ文に出る単語、上位 100 語のワードクラウド（PNG で保存できます）、登録した用語（AI = artificial intelligence = 人工知能）を 1 語として数える用語辞書があります。単語の一覧はコピーや CSV ファイルへの保存ができます
- **分析する範囲**: 既定ではページの本文を自動で見つけて数えます。ページ全体や、選択した部分だけも数えられます
- **PDF**: Chrome で開いた PDF も、パネルを開くだけで分析できます。見た目の行で切れた文をつなぎ直し、ヘッダー・フッター・ページ番号は既定では数えません。パネルの「ビューアーで開く」で下の mojilytics ビューアーに渡すと、ページの中のハイライトと出現への移動も使えます

分析はすべてブラウザーの中で行い、ページや PDF の内容を外部に送りません。

2.0.0 で、単語の出現頻度を分析する姉妹版の jtp-wordlytics を統合しました。2.2.0 で PDF の分析と、PDF を mojilytics ビューアーで開く機能を加えました（2.1.0 は公開していません）。

## mojilytics ビューアー

[mojilytics ビューアー](https://kergee3.github.io/jtp-mojilytics/) は、Chrome がそのままでは分析しにくいファイルを、普通の Web ページとして表示する Web アプリです。表示したページで mojilytics のアイコンを押すと、Web ページと同じく 5 つのタブ・ハイライト・出現への移動・選択部分の分析が使えます。

- **テキスト**（`.txt` など）: 文字コード（UTF-8・Shift_JIS・EUC-JP・UTF-16）を自動で判定します。手動でも選び直せます
- **Markdown**（`.md`）: 整形して表示するので、`#` や `*` などの記号を数えません。元の文字のままの表示にも切り替えられます。ページの中へのリンク（`#見出し`）は、その見出しまでスクロールします
- **PDF**: ページごとのテキストにして表示します。見た目の行で切れた文をつなぎ直し、罫線で囲まれた表は表の形で、ページに貼られた図（画像）は本文の間に表示し、太字・斜体・下線・文字の大きさ・明朝とゴシックの別も反映し、リンク（目次からページの中へ・Web のページへ）もたどれ、ヘッダー・フッター・ページ番号は本文とは別の欄に置きます（mojilytics の「本文」では数えず、「すべて」では数えます）
- **貼り付け**: コピーした文字を、画面で Ctrl+V を押すか「貼り付けて開く」で開けます。Web ページ・Word・Excel からコピーした内容は見出し・段落・表を再現し、Markdown の文字は整形して表示します

ファイルは画面にドロップするか、「ファイルを開く」で選びます。URL を入力して開くこともできます（ほかのサイトからの読み込みを許しているサーバーのファイルだけ）。Chrome で開いた PDF は、mojilytics のパネルの「ビューアーで開く」で渡せます（ログインが必要なサイトの PDF も開けます。拡張機能の 2.2.0 から）。ファイルはブラウザーの中で表示するだけで、どこにも送りません。

## インストール

[Chrome ウェブストア](https://chromewebstore.google.com/detail/mojilytics/epcmppfebmjfkbknhhleepkcfelpglmf) からインストールできます。

## ドキュメント

- [動かし方](docs/development.md#動かし方) — Chrome への読み込み、単体テスト・E2E テストの実行、文字データの再生成
- [仕様書](docs/spec.md)・[ビューアーの仕様書](docs/viewer-spec.md)
- [開発手順](docs/development.md)
- [Chrome ウェブストアの掲載情報](docs/store/listing.md)
- [プライバシーポリシー](PRIVACY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md) — 文字のデータ、同梱しているソフトウェア（PDF.js など）と辞書（mecab-ipadic）のライセンス。ビューアーのものは [viewer/NOTICES.md](viewer/NOTICES.md)

## 不具合の報告・要望

[Issues](https://github.com/kergee3/jtp-mojilytics/issues) で受け付けています。個人で開発しているため、返事や対応は可能な範囲で行います。すべての報告に返事をしたり、要望をすべて取り入れたりすることは約束できません。

## Pull request について

pull request は受け付けていません。送っていただいても、マージせずに閉じます。直してほしい点や提案は、Issues に書いてください。詳しくは [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。

Pull requests are not accepted. Please open an issue instead.

## ライセンス

[MIT License](LICENSE)
