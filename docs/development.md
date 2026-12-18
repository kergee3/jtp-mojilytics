# mojilytics 開発手順

仕様は [spec.md](spec.md) を参照。

## 動かし方

### 準備（初回だけ）
Node.js 22 以上が必要。ターミナル（PowerShell）で次を実行する。
```powershell
cd C:\webapp\jtp-mojilytics
npm install
```

### A. 拡張機能を Chrome に読み込んで試す

1. **ビルドする**
   ```powershell
   cd C:\webapp\jtp-mojilytics
   npm run build
   ```
   最後に `✔ Finished` と表示されれば成功。拡張機能は `.output\chrome-mv3` フォルダに作られる（単語の解析に使う kuromoji.js の辞書 `dict\*.dat.gz`、約 17MB も入る）
2. **拡張機能の管理画面を開く**: Chrome のアドレスバーに `chrome://extensions` と入力する
3. **デベロッパーモードを有効にする**: 画面右上の「デベロッパー モード」をオンにする
4. **拡張機能を読み込む**
   1. 左上の「パッケージ化されていない拡張機能を読み込む」をクリックする
   2. フォルダを選ぶ画面のアドレス欄に `C:\webapp\jtp-mojilytics\.output\chrome-mv3` を貼り付けて移動し、「フォルダーの選択」を押す
   3. 一覧に「mojilytics」のカードが表示されれば完了
5. **アイコンをツールバーに固定する**: ツールバーのパズルのアイコン（拡張機能）をクリックし、mojilytics の横のピンをクリックする
6. **動作を確認する**
   1. 普通の Web ページを開く（例: `https://ja.wikipedia.org/wiki/葛飾区`）
   2. ツールバーの mojilytics のアイコンをクリックすると、右側にサイドパネルが開く
   3. 次の内容が表示されれば正常
      - ページのタイトルと総文字数、「文字種」タブの表
      - 「検索」タブで「葛」と入力すると、ページの「葛」が黄色くハイライトされ、サイドパネルに代表字と異体字の候補が表示される。2 つの字形の形が違って見える（Google Fonts から字形を読み込むため、インターネットへの接続が必要）
      - ページ上で、赤い下線の付いた「葛」をクリックすると、文字の近くに候補のポップアップが開く。候補をクリックするとコピーされる
      - 「単語」タブを開くと、「辞書を読み込んでいます…」の後に単語が回数の多い順に並ぶ（初回は 1 秒ほどかかる）。単語をクリックすると、ページ上の出現が黄色く、選んでいる出現が橙色でハイライトされる。◀ ▶ で前後の出現へ移る

補足
- `chrome://` で始まるページや Chrome Web Store のページではエラーが表示される。Chrome の制限によるもので、想定どおり
- サイドパネルを開いたまま別のタブに移ると「このタブはまだ分析できません」と表示される。そのタブでツールバーのアイコンをクリックすると分析する（アイコンをクリックしたタブにしか、ページを読む権限 `activeTab` が付与されないため）。ページを再読み込み・移動したときも同じ
- 毎回アイコンをクリックしたくない場合は、パネルの「すべてのサイトで自動分析を許可」を押して権限を許可すると、タブの切り替えやページの読み込みのたびに自動で分析する（任意）
- コードを変更したら `npm run build` を実行し、`chrome://extensions` の mojilytics のカードにある再読み込みボタン（↻）を押す。そのあと対象のページも再読み込みする

### B. 単体テストを実行する

```powershell
npm test
```
`Tests  360 passed (360)` のように、すべて passed と表示されれば成功（テストの件数は開発が進むと増える）。特定のファイルだけ実行するときは `npm test -- tests/unit/search.test.ts` のように指定する。

- 単語の解析のテスト（`tests/unit/word/`）は、`@patdx/kuromoji/node` の `NodeDictionaryLoader` で `node_modules/@patdx/kuromoji/dict/` の辞書を読む。辞書の読み込みに約 0.3 秒かかるので、テストファイルごとに 1 回だけ読み込む。オプション名は README の `dicPath` ではなく `dic_path`（1.0.4 のソースで確認）

補足（ドライブ名の大文字・小文字）
- VS Code のターミナルは `c:\webapp\jtp-mojilytics` のように、ドライブ名が小文字の状態で開くことがある。この状態で Vitest を直接起動する（`npx vitest run`）と、Vitest が `file:///c:/…` と `file:///C:/…` の 2 つのモジュールとして二重に読み込まれ、すべてのファイルが `Cannot read properties of undefined (reading 'config')` というエラーになる（Vitest 5.1.2 で確認）
- `npm test` は `scripts/run-vitest.mjs` を通して、ドライブ名を大文字にそろえてから Vitest を起動するので、どちらの状態でも動く。Vitest を直接起動するときは、先に `cd C:\webapp\jtp-mojilytics` で大文字のパスに移動する

### C. 文字データを作り直す（原典データを更新するときだけ）
```powershell
npm run data:fetch   # 原典データを data\raw\ にダウンロード
npm run data:build   # src\data\*.json を生成し、字数を検証
```
取得元と版は `scripts/build-data/sources.mjs` で固定している。

### D. E2E テストを実行する
拡張機能を読み込んだ Chromium で、`tests/fixtures/` のテスト用 HTML を分析し、サイドパネルの表示とページのハイライトを確かめる。単語の機能のテストは `tests/e2e/word/`、そのテスト用 HTML は `tests/fixtures/word/` にある（`"word/basic.html"` のように指定する）。

1. **Playwright 用の Chromium を入れる（初回だけ）**
   ```powershell
   npx playwright install chromium
   ```
   既に別の Chromium があり、それを使いたい場合は、上のかわりに環境変数で実行ファイルを指定する
   ```powershell
   $env:E2E_CHROMIUM_PATH = "C:\Users\<ユーザー名>\AppData\Local\ms-playwright\chromium-xxxx\chrome-win64\chrome.exe"
   ```
2. **テストを実行する**
   ```powershell
   cd C:\webapp\jtp-mojilytics
   npm run test:e2e
   ```
   テスト用のビルド（`.output\chrome-mv3-e2e`）を作ってから Playwright を実行する。`140 passed` のように、すべて passed と表示されれば成功（テストの件数は開発が進むと増える）。`6 skipped` は性能の計測（E）とストアの画像（G）で、通常は実行しない

### E. 性能を計測する（任意）
大きなページで、文字の分析・ハイライト・検索（10 万・100 万・300 万文字）と、単語のタブの初回・解析・タブの切り替えなど（10 万・100 万文字）にかかる時間を表示する。先に D の準備（ブラウザーとテスト用のビルド）をしておく。
```powershell
cd C:\webapp\jtp-mojilytics
$env:PERF = "1"
npx playwright test tests/e2e/perf.spec.ts --reporter=line
```
実際のページも計測するときは、`$env:PERF_URLS = "https://…,https://…"` のように URL をカンマ区切りで指定する（インターネットへの接続が必要）。計測した結果は spec の 20 章に記録している

テスト用のビルドには、ツールバーのアイコンをクリックしなくても注入できるよう、全サイトへのアクセス権限を付けている。**Chrome に読み込んで使うのは A の通常のビルド（`.output\chrome-mv3`）にする。**

### F. アイコンを作り直す（絵柄を変えるときだけ）
絵柄は `scripts\icons\make-icons.mjs` の中の SVG（`iconSvg`）。直してから実行すると、`public\icon\` の 16・32・48・128px の PNG を作り直す。SVG は Playwright の Chromium で描くので、D の準備（`npx playwright install chromium`）が必要。2.2.0 より前は、手描きの元絵（`source.png`）を Python と Pillow で縮小していた
```powershell
cd C:\webapp\jtp-mojilytics
npm run icons
npm run build
```
WXT が `public\icon\<サイズ>.png` を見つけて manifest の `icons` に登録する。作り方（生成りの角丸の台、小さいサイズで線を太らせて細部を省く、128px の余白）はスクリプトの先頭に書いてある。ビューアーも同じ PNG を使う（`viewer/vite.config.ts` の `publicDir`）。ストアのプロモーション タイルにもアイコンが入っているので、G で作り直す

### G. Chrome ウェブストアの画像を作り直す（画面を変えたとき）
スクリーンショット（1280×800、タブごとに 1 枚で 5 枚。2.2.0 から、ワードクラウドの単語・フレーズを先頭にし、パネルを 520px に広げて撮る）と小さいプロモーション タイル（440×280。2.2.0 から、日本語の語だけのワードクラウドを入れる）を `docs\store\` に作り直す。デモ用のページ（架空の文章。文字種・漢字分類・検索のタブは `tests/fixtures/store-demo.html`、単語・フレーズのタブは `tests/fixtures/word/store-demo.html`）を分析し、左にページ、右にサイドパネルを並べた画像にする。先に D の準備をしておく。字形の表示に Google Fonts を使うので、インターネットへの接続が必要
```powershell
cd C:\webapp\jtp-mojilytics
npx wxt build --mode e2e
$env:STORE_SHOTS = "1"
npx playwright test tests/e2e/store-screenshots.spec.ts
Remove-Item Env:STORE_SHOTS
```
掲載情報の下書き（説明文、権限が必要な理由、データの使用）は `docs\store\listing.md`、プライバシーポリシーは `PRIVACY.md`

### H. 公開用のパッケージを作る
```powershell
cd C:\webapp\jtp-mojilytics
npm run zip
```
`.output\mojilytics-<版>-chrome.zip` ができる（2.0.0 から約 17MB。ほとんどが kuromoji.js の辞書で、gzip 済みなのでそれ以上縮まない）。これを Chrome ウェブストアのデベロッパー ダッシュボードにアップロードする。版は `package.json` の `version` で決まる

### I. ビューアーを手元で試す（Pages に出す前に）
mojilytics ビューアー（`viewer/`。[viewer-spec.md](viewer-spec.md)）を変えたときに、GitHub Pages に出さずに localhost で確かめる。Pages が更新されるのは、`viewer/`・`src/` などを変えて main にプッシュしたときだけ（`.github/workflows/pages.yml`）なので、ここの手順では Pages は変わらない。ふだんは 1 で確かめ、コミットの前に 2 で公開と同じビルドを確かめる。拡張機能の「ビューアーで開く」から渡すところは 3 で確かめる。

1. **開発用のサーバーで試す（ふだんはこれ）**
   ```powershell
   cd C:\webapp\jtp-mojilytics
   npm run viewer:dev
   ```
   ブラウザーで `http://localhost:5173/` を開く。ファイルを保存すると、すぐ画面に反映される（ビルドは要らない）。pdf.js の Worker・CMap・画像の復号の WebAssembly・`licenses.html` は、サーバーが node_modules から返すので、PDF も Pages と同じように開ける。止めるときは、そのターミナルで Ctrl+C を押す
2. **公開と同じビルドで試す（コミットの前の確認）**
   ```powershell
   cd C:\webapp\jtp-mojilytics
   npm run viewer:build
   npx vite preview --config viewer/vite.config.ts
   ```
   ブラウザーで `http://localhost:4173/` を開く。Pages に置くものと同じ `.output\viewer` をそのまま返す。ビューアーを変えたら `npm run viewer:build` をやり直す（プレビューのサーバーは動かしたままでよい。ブラウザーを再読み込みする）
3. **拡張機能の「ビューアーで開く」から、手元のビューアーに渡す**
   公開用のビルド（A の `npm run build`）は、いつも Pages のビューアーに渡す。開発用のビルドだけ、`chrome.storage.local` の `viewerUrlOverride` で渡す先の URL を差し替えられる（`entrypoints/sidepanel/viewer-handoff.ts`）。
   1. 1 か 2 のサーバーを動かしておく
   2. テスト用のビルドを作る
      ```powershell
      cd C:\webapp\jtp-mojilytics
      npx wxt build --mode e2e
      ```
      テスト用のビルドは、全サイトへのアクセス権限が付いていて（ビューアーの localhost に渡すときにも許可を求めない）、テスト用の辞書の差し替え（`?dictUrl=`）が使える。ほかは通常のビルドと同じ
   3. `chrome://extensions` で、いつもの mojilytics をオフにし、`C:\webapp\jtp-mojilytics\.output\chrome-mv3-e2e` を「パッケージ化されていない拡張機能を読み込む」で読み込む（2 つの mojilytics を同時にオンにしない）
   4. どこかの Web ページで mojilytics のサイドパネルを開き、パネルの上で右クリックして「検証」を選ぶ。開いた DevTools の「Console」で、渡す先を差し替える（2 のサーバーなら `http://localhost:4173/`）
      ```js
      await chrome.storage.local.set({ viewerUrlOverride: "http://localhost:5173/" })
      ```
   5. Chrome で PDF を開き、パネルの「ビューアーで開く」を押すと、手元のビューアーが開いて PDF を受け取る
   6. 終わったら、同じ Console で差し替えを消す。`chrome://extensions` でテスト用のビルドを削除し、いつもの mojilytics をオンに戻す
      ```js
      await chrome.storage.local.remove("viewerUrlOverride")
      ```

補足
- 1 のサーバーのポート（5173）がほかで使われていると、Vite は空いている次のポート（5174 など）を使う。ターミナルに出る `Local:` の URL を開く。3 で差し替える URL も、それに合わせる
- E2E テスト（D）は、ここの手順とは別に、テスト用のサーバーが `.output\viewer` を返して試す（`npm run test:e2e` がビューアーもビルドする）

## 1. 技術スタック

| 項目 | 採用 | 理由 |
|------|------|------|
| 言語 | TypeScript | 文字コード処理の型安全性 |
| ビルド | [WXT](https://wxt.dev/)（Vite ベースの拡張機能フレームワーク） | MV3 の manifest 生成、HMR、複数のエントリポイント（サイドパネル・Content Script・Offscreen・異体字ポップアップ）と Worker を扱える |
| UI | Preact（スタイルは `entrypoints/sidepanel/style.css` の 1 つ） | サイドパネルを軽量に保つ |
| 日本語の解析 | [`@patdx/kuromoji`](https://github.com/patdx/kuromoji.js) 1.0.4（[kuromoji.js](https://github.com/takuyaa/kuromoji.js) のフォーク、IPADIC） | 単語の境界・品詞・基本形を得られる純 JavaScript の形態素解析器。本家は Vite でバンドルした Worker で動かない（wordlytics の Phase 0）。フォークは ESM・TypeScript・依存なしで、辞書は本家と同じ |
| 英語の解析 | [winkNLP](https://winkjs.org/wink-nlp/) 2.4.0 + `wink-eng-lite-web-model` 1.8.1 | 品詞を推定し、品詞に応じた見出し語（`its.lemma`）を得られる。Worker のバンドルはモデルを含めて約 3.9MB |
| 単体テスト | Vitest | 文字分類・検索・日英の切り分け・解析のラッパー・集計・CSV などの純粋関数 |
| E2E テスト | Playwright（`--load-extension` で拡張機能を読み込む） | 抽出・ハイライト・コピー・単語の一覧と出現 |
| データ生成 | Node.js スクリプト（`scripts/build-data/`） | 原典データ → JSON |
| Lint | TypeScript の型チェック（`npm run compile`） | ESLint・Prettier は入れていない |

ライセンス: kuromoji.js（本家・フォークとも）は Apache-2.0、IPADIC は独自のライセンス（著作権表示の掲載が条件）、winkNLP とモデルは MIT。`THIRD_PARTY_NOTICES.md` に全文を載せる。

## 2. ディレクトリ構成

```
jtp-mojilytics/
├─ docs/                      仕様・開発手順
│   └─ store/                 Chrome ウェブストアの掲載情報の下書きと画像
├─ scripts/
│   ├─ build-data/            データ生成スクリプト（fetch.mjs: 原典データのダウンロード、build.mjs: JSON の生成と検証）
│   ├─ icons/                 アイコンの絵柄（SVG）と生成スクリプト（make-icons.mjs）
│   ├─ licenses-page.ts       THIRD_PARTY_NOTICES.md と LICENSE を licenses.html にする
│   ├─ pdfjs-assets.ts        pdf.js の Worker と日本語の CMap の一覧（拡張機能とビューアーのビルドで置く）
│   └─ run-vitest.mjs         ドライブ名を大文字にそろえて Vitest を起動する
├─ .github/workflows/         GitHub Actions（CI、データ生成の差分チェック、ビューアーの公開）
├─ .github/ISSUE_TEMPLATE/    Issue のテンプレート（不具合の報告・要望）
├─ .github/pull_request_template.md  pull request は受け付けないという案内
├─ public/icon/               アイコン（16・32・48・128px。生成したものをコミットする）
├─ data/raw/                  原典データ（.gitignore）
├─ src/
│   ├─ core/                  DOM に依存しない処理（単体テストの対象）
│   │   ├─ segment.ts         書記素クラスタへの分割
│   │   ├─ char-type.ts       文字種の判定（spec 4.2）
│   │   ├─ kanji-db.ts        分類フラグ Map と AJ1 グループの索引
│   │   ├─ stats.ts           集計（延べ・異なり、階層・属性）
│   │   ├─ main-content.ts    本文の要素の選び方（spec 3.5）
│   │   ├─ search.ts          正規化と位置対応表、照合
│   │   └─ word/              単語の分析（wordlytics から持ち込んだ）
│   │       ├─ lang-split.ts      ブロックの区切りと日英の区間の切り分け（spec 9.2）
│   │       ├─ ja-tokenizer.ts    kuromoji.js のラッパー: 前処理と位置の対応、表記・見出し語・品詞（spec 9.3）
│   │       ├─ en-tokenizer.ts    winkNLP のラッパー: 前処理、位置の復元、見出し語の大文字・小文字（spec 9.4）
│   │       ├─ pos.ts・stopwords.ts  内容語・機能語・数・記号、品詞の表示名、既定の除外語（spec 9.5・9.6）
│   │       ├─ token-table.ts     単語の表の組み立て、区切りと役割、文頭の固有名詞の見直し（spec 9.7・9.9・9.10）
│   │       ├─ analyze.ts         分割の流れ。進捗を返すジェネレーター（spec 9.1・9.8）
│   │       ├─ aggregate.ts・units.ts  一覧の集計、絞り込み、出現の位置（spec 10 章・11 章）
│   │       ├─ terms.ts           用語辞書・複合語・単語のタブの単位（spec 13・14 章）
│   │       ├─ phrases.ts         フレーズ（spec 15 章）
│   │       ├─ spelling.ts        表記ゆれ（spec 13.4）
│   │       ├─ cooccur.ts         共起語（spec 16 章）
│   │       ├─ cloud-layout.ts・cloud-style.ts  ワードクラウドの配置と配色（spec 17 章）
│   │       ├─ export.ts          TSV・CSV の生成（spec 12 章）
│   │       └─ variants.ts・text-utils.ts  解析の前の異体字の置き換え、長さを変えない置き換え
│   ├─ content/               Content Script の部品（抽出・本文・選択範囲・ハイライト・検索と出現・異体字ポップアップ）
│   ├─ worker/                解析 Worker（analyzer.ts: 辞書・モデルの読み込み、要求の番号と打ち切り、進捗。dict-loader.ts: 辞書の読み込み）
│   ├─ ui/                    異体字の候補カード（サイドパネルとポップアップで共有）
│   ├─ data/                  生成済み JSON（コミットする）
│   ├─ bridge/                ビューアーへの受け渡しの約束（handoff.ts）とビューアーの一覧（viewers.ts）。拡張機能とビューアーで共有（2.2.0 から）
│   └─ shared/                メッセージ型（messages.ts）、設定、用語辞書の保存、クリップボード、分析できないページの判定、PDF の読み込み（pdf-fetch.ts）と pdf.js での取り出し（pdf-read.ts。ビューアーと共有）
├─ entrypoints/               WXT のエントリポイント
│   ├─ background.ts
│   ├─ content.ts
│   ├─ sidepanel/             UI（App、文字種・漢字分類・検索・単語の一覧・共起語・ワードクラウド・用語辞書・設定、analyzer-client.ts: Worker の起動とやり取り）
│   ├─ variant-popup/         ページ内の異体字ポップアップ（iframe）
│   └─ offscreen/             クリップボード用
├─ viewer/                    ファイルビューアー（Web アプリ。docs/viewer-spec.md）。WXT とは別の Vite の設定でビルドし、GitHub Pages に置く
│   ├─ vite.config.ts         ビルドの設定（出力は .output/viewer）
│   ├─ index.html・main.tsx・App.tsx・style.css
│   └─ loaders/               形式ごとの読み込み（text.ts: 文字コードの判定、markdown.ts: 整形と無害化、pdf.ts: テキスト表示）
├─ tests/
│   ├─ unit/                  単体テスト（単語は unit/word/）
│   ├─ fixtures/              テスト用 HTML（単語は fixtures/word/、PDF の元は fixtures/pdf/）
│   └─ e2e/                   E2E テスト（単語は e2e/word/、ビューアーは e2e/viewer/）
├─ PRIVACY.md                 プライバシーポリシー
├─ CONTRIBUTING.md            Issues の受け付け方（対応は可能な範囲で）と、pull request を受け付けないこと
└─ THIRD_PARTY_NOTICES.md     文字データと同梱しているソフトウェアのライセンス表記（licenses.html の元）
```

辞書（`node_modules/@patdx/kuromoji/dict/*.dat.gz`）はリポジトリに入れず、ビルドのときに WXT のフック（`build:publicAssets`）で `dict/` にコピーしてパッケージに入れる。Worker は `fetch()` で読み、`DecompressionStream("gzip")` で展開する（フォークの `BrowserDictionaryLoader` は使わず、独自の loader を渡す。フォークの README も独自の loader を勧めている）。

## 3. フェーズ別の手順

各フェーズの完了条件を満たしたらコミットし、次のフェーズへ進む。

### Phase 0: 調査とデータ準備（技術的な不確実性を先に潰す）
1. 原典データを入手してライセンスを確認する
   - 学年別漢字配当表（文部科学省）、常用漢字表（文化庁）— テキスト化された版を用意し、字数で検証する
   - Unihan（`Unihan_OtherMappings.txt` の `kJis0` / `kJIS0213`）
   - `IVD_Sequences.txt`（最新版）
   - Adobe-Japan1 リポジトリ（adobe-type-tools/Adobe-Japan1）の Unicode CMap と CID 情報
2. 異体字グループ生成アルゴリズム（spec 5.2）を試作し、崎/﨑、葛、辻（1点しんにょう・2点しんにょう）、高/髙 などでグループの中身を目で確認する
3. フォント: Google Fonts の Noto Serif JP / Noto Sans JP に決定済み（spec 8.4）。`text=` 付きで取得したサブセットに IVS 表が残ることは確認済み（2026-11-27）。拡張機能のページから読み込めることを Phase 1 の雛形で確認する
4. `activeTab` + サイドパネルの挙動を確認する（アイコンクリックで開いたサイドパネルから `executeScript` できること、タブ切替時の権限）

**完了条件**: `kanji-classes.json` と `aj1-variants.json` を生成でき、字数（1,026 / 2,136 / 2,965 / 3,390 / 1,259 / 2,436）がテストで一致する。

### Phase 1: プロジェクトの雛形
1. `npx wxt@latest init` で TypeScript テンプレートを作る
2. manifest を設定する: `sidePanel`, `activeTab`, `scripting`, `storage`, `clipboardWrite`, `offscreen`, `optional_host_permissions`
3. Service Worker で `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` を設定する
4. サイドパネルから対象タブに Content Script を注入し、`runtime.connect` のポートで ping/pong する
5. `src/shared/messages.ts` にメッセージ型を定義する（例: `analyze`, `analysisResult`, `highlightClasses`, `search`, `searchResult`, `focusHit`, `showVariants`, `copy`, `pageChanged`）

**完了条件**: `npm run dev` で拡張機能が読み込まれ、アイコンをクリックするとサイドパネルにタブの URL が表示される。

### Phase 2: 文字分類のコア（DOM に依存しない部分）
1. `segment.ts`: `Intl.Segmenter` で書記素クラスタに分割する
2. `char-type.ts`: spec 4.2 の判定表を実装する
3. `kanji-db.ts`: JSON を `Map<codePoint, flags>`（ビットフラグ）に展開する。AJ1 は `Map<シーケンス文字列, groupId>` の索引にする
4. `stats.ts`: 延べ・異なり字数、階層別・属性別の集計
5. 単体テストは表形式で書く。最低限含めるケース: `ー` `々` `〇` `ヶ` `ｶ` `Ａ` `é` `①` `Ⅻ` `1️⃣` `👨‍👩‍👧` `🇯🇵` `©`（VS16 あり・なし）`葛`+IVS `﨑` `𠮷`（サロゲートペア）、ZWSP

**完了条件**: 単体テストがすべて通る。10 万文字のサンプル文字列の分類が 100ms 以内に終わる。

### Phase 3: テキスト抽出と文字種統計（F1）
1. `content/extract.ts`: TreeWalker、要素の除外、可視判定のキャッシュ、Shadow DOM、同一オリジンの iframe、ルビの扱い（spec 3 章）
2. `segments` と連結テキストを作り、位置 → `Range` の変換関数を作る
3. サイドパネルに「文字種」タブ（表・バー・総文字数・空白数）を作る
4. 「再分析」ボタン、`MutationObserver` による変更通知、タブの切替・遷移時の更新

**完了条件**: `tests/fixtures/` の各 HTML で、期待どおりの文字数になることを E2E テストで確認できる。

### Phase 4: 漢字分類の統計とハイライト（F2・F3）
1. 「漢字分類」タブ: 階層別の表（学年別の内訳を開閉できる）、属性別の表、文字一覧
2. `content/highlight.ts`: CSS Custom Highlight API のラッパー（登録・解除・優先度・Range の結合・件数上限）
3. 分類のチェックボックス → ハイライト、凡例、解除ボタン
4. 設定画面（色、ルビ、非表示のテキスト、分母）と `chrome.storage.sync` への保存

**完了条件**: 「常用外」を選ぶと常用外の漢字だけがハイライトされ、解除するとページが元どおりになる。ページの DOM は変化しない（E2E テストで `innerHTML` を比較）。

### Phase 5: テキスト検索（F4）
1. `search.ts`: 正規化（異体字・かな・幅・大文字小文字）と位置対応表、プレーン検索と正規表現検索
2. ヒットのハイライト、選択中ヒットの強調、ヒット一覧（文脈付き）、↑↓ キーでの移動とスクロール
3. インクリメンタル検索（デバウンス）

**完了条件**: タグをまたぐ文字列（例: `長<b>崎</b>`）がヒットする。「崎」で検索すると 﨑 と 崎+IVS もヒットする（異体字同一視が ON のとき）。

### Phase 6: 異体字の選択とコピー（F5）
1. 検索ヒットのうち AJ1 グループに属する文字に特別ハイライトを付ける（代表字と異体字で下線を変える）
2. サイドパネルに候補パネルを作る（字形、コードポイント、CID、分類バッジ）
3. ページ内ポップアップ: `caretPositionFromPoint` でクリック位置を判定し、拡張機能のページ（`web_accessible_resources`）を iframe で重ねて表示する
4. 字形の表示: body の `font-family` から明朝系かゴシック系かを判定し、Google Fonts から `text=` 付きで候補の文字だけを読み込む。読み込みに失敗したときの表示
5. コピー: 代表字は単独コードポイント、異体字は IVS シーケンス。`navigator.clipboard` → 失敗したら Offscreen Document。トースト通知

**完了条件**: https と http の両方のページで、ページ内ポップアップとサイドパネルの両方からコピーでき、貼り付けた結果のコードポイントが期待どおりになる（E2E テストでクリップボードを読んで検証する）。

**結果**: E2E テスト（`tests/e2e/variants.spec.ts`）で、http のページについて次を確認した。https のページは、Wikipedia などの実際のページを手で確かめる
- サイドパネルとページ内ポップアップの両方からコピーでき、代表字は単独コードポイント（U+845B）、異体字は IVS シーケンス（U+845B U+E0100）、侮 U+FA30 は U+4FAE U+E0101 になる
- 同一オリジンの iframe の中の文字、`default-src 'none'` の CSP のページでもポップアップを表示できる
- `navigator.clipboard` が使えないときの Offscreen Document でのコピー

### Phase 7: 品質の仕上げ
1. 性能: 大きなページ（Wikipedia の長い記事、青空文庫の長編）で計測し、分割処理と Range 数の上限を調整する
2. 境界ケース: `contenteditable`、SPA の画面遷移、注入できないページ（`chrome://` など）でのエラー表示
3. アクセシビリティ: キーボード操作、配色、スクリーンリーダー向けのラベル
4. `THIRD_PARTY_NOTICES.md` とデータのバージョン表示（設定画面の「このデータについて」）

**結果**
- 性能: 100 万文字のページでも、分析 188 ms・ハイライト 143 ms・検索 307 ms だったので、分割処理は入れなかった（spec 20 章「性能の計測」）。計測で、前の要求への応答が後から届いて古い結果が一瞬表示される問題が見つかり、要求に番号を付けて直した
- 境界ケース: 分析できない理由ごとの説明、SPA の画面の切り替えの検知、編集できる領域でカーソルを奪わないポップアップ（`tests/e2e/edge-cases.spec.ts`）。file:// のページは、テストの Chromium ではファイルへのアクセスが許可されているため E2E テストでは確かめられず、エラーの文言の判定を単体テストで確かめる
- アクセシビリティ: タブ・表の行・ヒット一覧・候補カードのキーボード操作と読み上げ用の名前、コントラスト比の調整（`tests/e2e/a11y.spec.ts`）
- データ: 設定画面の「このデータについて」。ライセンス表記をパッケージに入れ、拡張機能に含めている Preact と WXT を `THIRD_PARTY_NOTICES.md` に追記した

### Phase 8: 公開の準備（公開する場合）
1. `wxt zip` でパッケージを作る
2. Chrome Web Store の掲載情報: 単一用途の説明、各権限の理由、プライバシーへの対応（データを収集しないことを明記）、スクリーンショット
3. GitHub Actions: lint、単体テスト、E2E テスト、データ生成結果の差分チェック

**結果**
- パッケージ: `npm run zip` で `mojilytics-0.1.0-chrome.zip`（146 KB）。中身は manifest・スクリプト・HTML・CSS・アイコン・ライセンス表記のページだけで、ソースマップやテスト用のファイルは入らない（H）
- 掲載情報: `docs/store/listing.md` に説明文・単一用途・権限が必要な理由・データの使用の答えをまとめた。スクリーンショット 5 枚とプロモーション タイルは E2E テストの仕組みで作る（G）。プライバシーポリシーは `PRIVACY.md`
- GitHub Actions: `.github/workflows/ci.yml`（型チェック・単体テスト・zip の作成、E2E テスト）と `.github/workflows/data-check.yml`（原典データから作り直して `src/data` と比べる。データの生成に関わるファイルを変えたときと手動のときだけ）。lint は ESLint を入れず、TypeScript の型チェック（`npm run compile`）で代える
- E2E テストは、環境変数で Chromium を指定しなければ Playwright の Chromium 本体（`channel: "chromium"`、新しいヘッドレスモード）を使う。ヘッドレス専用のシェルでは拡張機能を読み込めないため
- プライバシーポリシー・サポートの URL と `PRIVACY.md` の連絡先は、このリポジトリの `PRIVACY.md` と Issues にした。GitHub リポジトリを公開した
- 2026年12月1日、版 1.0.0 を Chrome ウェブストアで一般公開した: https://chromewebstore.google.com/detail/mojilytics/epcmppfebmjfkbknhhleepkcfelpglmf
- 2026年12月6日、版 1.2.0 を一般公開した（12月5日に審査に提出）。主な変更: ハイライトの「教育外」（学年を指定すると、その学年までに習わない漢字）、ハイライトした分類の最初の字へのスクロール、漢字分類の表の折りたたみ、「再分析」ボタンでのハイライト・検索のリセット、「繰返し記号等」のハイライトの廃止、ヘッダーとフォントの見直し
- 2026年12月8日、版 1.3.0 を一般公開した（12月7日に審査に提出。1.2.1 は提出せず飛ばした）。主な変更: 範囲「本文」（既定）と「範囲を表示」、読み上げ専用の文字を数えないこと、ページの URL と処理時間のツールチップ化、内側でスクロールする箱（国会会議録など）での文字へのスクロールの修正。名前を「mojilytics - 文字種・漢字分類の分析」に変えた。掲載ページの URL は名前に合わせて変わったが、上の URL（ID の前が `mojilytics`）からも転送される
- 2026年12月11日、版 2.0.0 を一般公開した（12月10日に審査に提出）。主な変更: 姉妹版の wordlytics を統合し、単語・フレーズのタブ（日本語・英語の単語の出現頻度、複合語・用語辞書、表記ゆれ、共起語、ワードクラウド、ページ上のハイライト）を加えた。名前を「mojilytics - 文字・単語の分析」に変えた
- 2026年12月17日、版 2.2.0 を一般公開した（12月16日に審査に提出。zip は 0709dfd、`v2.2.0` のタグ。2.1.0 は提出せず飛ばした）。主な変更: PDF の分析（Chrome で開いた PDF。行・ページの境・表のセルで切れた語のつなぎ直し、ヘッダー・フッター・ページ番号を数えない）、PDF を mojilytics ビューアー（GitHub Pages の Web アプリ。ページ表示・テキスト表示、Word・Markdown・テキストのファイル）で開いてハイライト。掲載情報と画像でワードクラウドを前面に出し、入れて初めて開いたときのタブを単語（ワードクラウド）にし、アイコンを描き直した。権限は 2.0.0 と同じ
- 更新するときは、`package.json` の `version` を上げて `npm run zip` で作った zip を、ダッシュボードで**公開中のアイテム**を開いてその「パッケージ」にアップロードし、審査に送る。一覧の「新しいアイテム」からアップロードすると、別のアイテムの下書きができてしまう（ダッシュボードに削除はなく、「︙」の「アーカイブ…」で片付ける）

### Phase 9: 本文の分析と読み上げ専用の文字（F7。1.3.0）
jtp-wordlytics の Phase 17（2026-12-06）で入れた「本文」を、mojilytics にも入れた。

1. 抽出（`src/content/extract.ts`）: セグメントにブロックの入れ物（`block`）を持たせ、読み上げ専用の文字（切り抜き・1px の箱・字下げ・文字の大きさ 0）を数えないようにする（spec 3.1）。計算済みスタイルを要素ごとにキャッシュする
2. 本文の検出: 選び方（`src/core/main-content.ts`）とブロックの集計・切り出し（`src/content/main-content.ts`）は wordlytics のものをそのまま使う（spec 3.5）
3. Content Script: 範囲 `main` で本文を見つけて数え、見つからなければページ全体を数える（`mainNotFound`）。「範囲を表示」（`showMainArea`）で、数えた文字に色を付ける。ページの変更の検知は、見つけ直した本文を比べる
4. サイドパネル: 範囲の切り替えを「すべて｜本文｜選択部分」にし、既定を「本文」にする。総文字数に「（本文）」と、右端に「範囲を表示」。設定の名前を「非表示のテキストを含める」にする

**結果**（2026-12-06）
- wordlytics と違い、mojilytics の抽出はブロックの境界に改行を入れない。そのため「範囲を表示」の色は、セグメントごとに 1 つの Range にする（続いているセグメントをつなげると、間のルビや非表示の文字にも色が付く）
- 単体テスト: `tests/unit/main-content.test.ts`（wordlytics と同じ）。E2E テスト: `tests/e2e/main-content.spec.ts`（7 件。本文だけを数える・「すべて」と読み上げ専用の文字・設定で数える・検索のハイライトは本文の中だけ・「範囲を表示」・見つからないページ・本文の外の変更は知らせない）。フィクスチャー `tests/fixtures/main-content.html` は wordlytics と同じ。検索の件数の表示に `data-query` を付け、前の検索語の結果と見分けられるようにした
- 性能（E の生成したページ。分析の Content Script 内の時間、変更前 → 変更後）: 10 万文字 24 → 29 ms、100 万文字 205 → 271 ms、300 万文字 735 → 899 ms。読み上げ専用の文字の判定で祖先の `position` を読む分と、本文の検出の分が増えた
- 一覧の上を広くするため、ページの情報と総文字数を 3 行から 2 行にまとめた（2026-12-06。wordlytics と同じ。spec 4.3）。URL は説明のツールチップに、テキストノードの数と処理時間は総文字数の行のツールチップに移した。E2E テストは、URL を `page-title` の `data-url`、時間を `timing` の `title` で確かめるように直した。性能の計測（`perf.spec.ts`）も `timing` の `title` を読む
- 国会会議録のページで、一覧の字のクリック（検索）で最初の出現ではなく発言の中ほどが表示されていたのを直した（2026-12-06。wordlytics の Phase 17 と同じ。spec 7.2）。文書はスクロールせず内側の箱（`.mainPaneInner`）だけがスクロールし、発言全体が 1 つのテキストノードに入っている。`scrollIntoView` は要素の中央を出し、文字の位置での合わせ直しは文書（`window.scrollBy`）だけだったので効かなかった。`scrollToOffset`（`extract.ts`）で内側の箱も文字の位置で合わせ、分類のハイライトの「見えていればスクロールしない」判定も箱の見えている部分で行うようにした。スクロールは `behavior: "instant"` にした（ページの `scroll-behavior: smooth` で測り違えないように）。フィクスチャー `inner-scroll.html`（wordlytics のものに常用外の字を 1 つ加えた）で、直す前のコードでは箱が 1,380 px 動くことを確かめた

### wordlytics の統合（Phase 10〜16。2.0.0）
単語の出現頻度を分析する姉妹版の jtp-wordlytics（非公開のリポジトリ。ストアには出していない）を mojilytics に統合し、サイドパネルのタブを「文字種｜漢字分類｜単語｜フレーズ｜検索」にする（2026-12-09 に決定）。wordlytics は mojilytics から流用して作ったので作りは同じだが、抽出・Content Script・パネルにはそれぞれ別に手を入れてきた。Phase 9 のように、同じ修正を両方に入れる手間をなくす。

**方針**

| 項目 | 決定 | 理由 |
|------|------|------|
| ストア | 公開中のアイテム（`epcmppfebmjfkbknhhleepkcfelpglmf`）を 2.0.0 に更新する。wordlytics は単独では公開しない（wordlytics 1.0.0 は提出しない） | 利用者は別のアイテムに移せない。wordlytics は公開していないので、失うものがない |
| 名前 | 「mojilytics」を残し、副題を変える。「mojilytics - 文字・単語の分析」に決めた（Phase 15。spec Q48） | 今の利用者・リポジトリ・アイコン（「じ」）とつながる |
| リポジトリ | このリポジトリにまとめる。jtp-wordlytics は `d616fbe`（wordlytics 1.0.0）で止め、2.0.0 を公開したらアーカイブする。wordlytics の履歴はそちらに残す | ストアの掲載情報のホームページ・サポート・プライバシーポリシーの URL が、このリポジトリを指している |
| ブランチ | `integrate-wordlytics` で進め、フェーズごとにコミットする。main は公開中の 1.3.0 のまま残し、2.0.0 を出すときにマージする。1.3.0 のソースには `v1.3.0` のタグを付けた（`775f8c2`。1.3.0 の zip はこのコミットから作った） | 統合の途中でも、1.3 系の修正を main から出せるようにする |
| コードの基準 | mojilytics に、wordlytics の単語の解析を加える。mojilytics の今のテストは、パスも期待値も変えずに通るようにし、統合の間の回帰テストにする | 利用者の今の動作と、保存されている設定を守る |
| 権限 | 変えない。wordlytics の権限（`sidePanel`・`activeTab`・`scripting`・`storage`）は、すべて mojilytics の権限に含まれる | 権限を足すと、更新のときに利用者に確認が出て、承認するまで拡張機能が無効になる |
| 設定 | 項目を合わせる。両方とも `chrome.storage.sync` の `settings` に保存している。共通の項目（`includeRuby`・`includeHidden`・`panelSize`）は名前も意味も同じで、ほかの項目は重ならない。用語辞書は `chrome.storage.local` の別のキー | 1.3.0 で保存した設定が、そのまま読める |
| 単語の解析 | 解析 Worker は、単語かフレーズのタブを初めて開いたときに起動する。文字の分析は今と同じく Content Script ですぐに行う | 辞書を読み込んだ Worker は約 155MB で、初回は約 1 秒かかる（wordlytics の spec 15 章）。文字種・漢字分類・検索だけを使う人に、この負担をかけない |
| ハイライト | 2 系統にする。(1) 漢字分類（複数の色）、(2) 出現（検索のヒットと、単語・フレーズの出現。◀ ▶ で移る）。出現は最後に操作したもの 1 つだけにする。タブを切り替えても、どちらも消さない | 分類と出現は重ねて見たいが、出現が 2 つあると ◀ ▶ がどちらの移動か分からない |
| タブ | 文字種｜漢字分類｜単語｜フレーズ｜検索。共起語とワードクラウドは、wordlytics と同じく単語のタブの中に置く | |
| パッケージ | 約 156KB から約 17MB になる（kuromoji.js の辞書。gzip 済みで、それ以上縮まない） | 利用者は自動更新で一度だけダウンロードする |

**wordlytics のファイルの行き先**（wordlytics の `d616fbe` から持ち込む）

| wordlytics | 統合後 |
|------------|--------|
| `src/core/` の単語の処理（`analyze`・`ja-tokenizer`・`en-tokenizer`・`lang-split`・`pos`・`stopwords`・`token-table`・`text-utils`・`units`・`terms`・`phrases`・`aggregate`・`spelling`・`cooccur`・`cloud-layout`・`cloud-style`・`export`・`variants`） | `src/core/word/` に置く。wordlytics の `variants.ts`（異体字セレクタの処理と、解析の前に異体字を代表の字に置き換える対応表）は、mojilytics の `src/core/variants.ts`（AJ1 の異体字）とは別物 |
| `src/data/ja-variants.json`・`src/data/UNICODE-LICENSE.txt` | 持ち込まない。`ja-variants.json` は mojilytics の `src/data/jp-variants.json` とバイト単位で同じなので、それを読む。Unicode のライセンスは `THIRD_PARTY_NOTICES.md` にある |
| `src/core/main-content.ts`、`src/content/main-content.ts`・`highlight.ts`・`selection.ts`、`src/shared/inject-error.ts`、`entrypoints/sidepanel/connection.ts`、`entrypoints/background.ts` | 持ち込まない。違いはコメントと名前（wordlytics／mojilytics）だけか、mojilytics のほうにクリップボードの代わりの処理が加わっているだけなので、mojilytics のものを使う |
| `src/content/extract.ts` | wordlytics のもの（ブロックの境界に改行を入れ、改行をつめる要素の中のソースの改行を空白にする）を使い、1 つにする。文字の集計では、どのセグメントにも属さない境界の改行を数えない。属性名は `data-mojilytics-ui`、ハイライトの名前は `mojilytics-*` のまま |
| `src/content/occurrences.ts` | 持ち込み、検索のハイライト（`search-session.ts`）と同じ「出現」のハイライトにする（Phase 12） |
| `src/worker/`（`analyzer.ts`・`dict-loader.ts`）、`src/shared/term-store.ts` | そのまま持ち込む |
| `src/shared/messages.ts`・`settings.ts`、`entrypoints/content.ts` | 合わせて 1 つにする（Phase 11・12） |
| `entrypoints/sidepanel/` の `WordList.tsx`・`CooccurList.tsx`・`TermEditor.tsx`・`WordCloud.tsx`・`analyzer-client.ts` | そのまま持ち込む。`App.tsx`・`SettingsView.tsx`・`style.css`・`index.html` は合わせる（Phase 13） |
| `scripts/licenses-page.ts` | wordlytics のもの（同梱しているソフトウェアのライセンスの全文も載せられる）を使う |
| `wxt.config.ts`・`package.json` | 辞書のコピー（`build:publicAssets` で `dict/` へ）、解析器の版（`__ANALYZER_VERSIONS__`）、依存（`@patdx/kuromoji`・`wink-nlp`・`wink-eng-lite-web-model`）を加える |
| `tests/unit/` | `tests/unit/word/` に置く。`inject-error`・`licenses-page`・`main-content` のテストは 1 つにする |
| `tests/e2e/`・`tests/fixtures/` | `tests/e2e/word/`・`tests/fixtures/word/` に置く（フィクスチャーの名前が 7 つ重なる: `basic`・`editable`・`inner-scroll`・`large`・`main-content`・`selection`・`store-demo`）。重なっているテスト（`a11y`・`perf`・`edge-cases`・`main-content`・`store-screenshots`）と `fixtures.ts` は Phase 14 で 1 つにする |
| `.github/workflows/ci.yml` | wordlytics のもの（actions v7、`upload-artifact` の `include-hidden-files: true` と `if-no-files-found: error`）にする。`.output` は `.` で始まるフォルダーなので、upload-artifact v4.4 以降は指定しないと対象から外れる。mojilytics の今の設定では、zip がアップロードされていないおそれがある |
| `THIRD_PARTY_NOTICES.md`・`PRIVACY.md`・`docs/store/`・`README.md` | 合わせて書き直す（Phase 15） |

### Phase 10: 統合の準備と仕様
1. この節（方針とファイルの行き先）を書き、`integrate-wordlytics` ブランチと `v1.3.0` のタグを作る（2026-12-09 に済み。タグはまだ push していない）
2. spec.md に「wordlytics の統合」の章を書く（2026-12-09 に済み。spec 2.2 ほか）: タブ、ヘッダー（総文字数と語数）、ハイライトの 2 系統、解析 Worker の起動、設定画面の区切り、「再分析」で戻すもの・戻さないもの、メッセージの型。wordlytics の spec の中身を各章に入れるのは Phase 15

**完了条件**: 統合の仕様を spec.md に書いた。

**結果**（2026-12-09）
- spec.md に「12. wordlytics の統合」を書き、決定事項に Q15 を足した。中身は、構成の変わるところ・タブ・ヘッダーと語数・ハイライトの 2 系統・解析 Worker の起動・抽出・テキストの受け渡し・メッセージの型・設定画面・「再分析」ボタン
- 上の手順から変えたこと: 延べ語数・異なり語数は、ヘッダーではなく単語とフレーズのタブの中の先頭に出す（spec 18.1）。ヘッダーに置くと、タブを切り替えるたびにタブの位置が上下するため
- 書きながら決めたこと
  - 抽出を 1 つにすると、検索はブロックをまたぐ文字列（`<p>東京</p><p>都</p>` の「東京都」）に一致しなくなる（spec 3.3）。mojilytics のテストでこれに当たるものがあれば、Phase 11 で分かる
  - 「再分析」ボタンは、単語の解析中でも押せるようにする（spec 9.8。wordlytics は解析が終わるまで押せなかった）
  - 単語の出現のハイライトは、1.3.0 の検索のハイライトの名前（`mojilytics-search`）を使う。1.3.0 の E2E テストがこの名前を読むため（spec 11.3）
  - 「再分析」ボタンでは、単語の一覧の上の絞り込み（言語・文字列など）を戻さない。wordlytics 1.0.0 と同じ（spec 18.4）

### Phase 11: コードの持ち込みと共通部品の統一
1. 上の表のとおり、wordlytics のファイルを持ち込み、依存を加える。持ち込むコミットのメッセージに、wordlytics の元のコミット（`d616fbe`）を書く
2. 抽出を wordlytics の `extract.ts` にする。文字の集計に渡すのは、セグメントの範囲の文字だけにする。ソースの改行を空白にしても、空白・制御の数と文字の一覧が変わらないことを確かめる
3. 設定（`settings.ts`）の項目を合わせる。1.3.0 で保存した設定を読み込んで、値が変わらないことを単体テストで確かめる
4. `wxt.config.ts`: 辞書を `dict/` にコピーし、解析器の版を埋め込む。`licenses.html` に kuromoji.js・IPADIC・winkNLP と英語モデルのライセンスを加える

**完了条件**: mojilytics のテスト（単体・E2E）が、期待値を変えずにすべて通る。wordlytics の単体テストが `tests/unit/word/` で通る。`npm run zip` で作った zip に辞書が入る。

**結果**（2026-12-09）
- 持ち込んだもの: `src/core/word/`（18 ファイル）、`src/worker/`、`src/shared/term-store.ts`、`tests/unit/word/`（12 ファイルと `analyzers.ts`）、`scripts/licenses-page.ts` とそのテスト。依存は @patdx/kuromoji 1.0.4・wink-nlp 2.4.0・wink-eng-lite-web-model 1.8.1（wordlytics と同じ版）。書き換えたのは import だけ（`ja-variants.json` を `jp-variants.json` に、`@/src/core/…` を `@/src/core/word/…` に）
- まだ持ち込んでいないもの: `src/content/occurrences.ts`（Phase 12）、サイドパネルの部品と `analyzer-client.ts`（Phase 13）、E2E テストとフィクスチャー（Phase 13・14）。使うところを作るときに持ち込む。`messages.ts` には、Worker が使うパネルとの型（`PanelToWorker`・`WorkerToPanel`）だけを足した
- 抽出: mojilytics の `extract.ts` に、wordlytics のブロックの境界の改行とソースの改行の扱いを足した（wordlytics のものとの違いは、属性名と mojilytics にだけあるスクロールの関数だけ）。文字の集計はセグメントの範囲の文字だけを数える（`segmentText`）。検索は、一致の端にかかる境界の改行を除き、境界の改行だけの一致は数えない（`trimToSegments`）。spec 3.3 に、`<br>` をまたいでも一致しないこと、正規表現の `\s` と `.` の変化を書き足した
- 抽出の変更の確認: E2E テスト `tests/e2e/block-breaks.spec.ts`（2 件。フィクスチャー `block-breaks.html`）。ソースの改行・ブロックの境界・`<br>`・`pre` の改行があるページで、総文字数と空白の数が 1.3.0 と同じ数え方になること（境界の改行も数えると空白が 2 から 6 になる）と、検索の一致を確かめる
- 設定: 単語の項目を足した。`tests/unit/settings.test.ts`（3 件）で、1.3.0 で保存した設定が値を変えずに読め、足した項目が既定の値になることを確かめた
- ライセンス: `THIRD_PARTY_NOTICES.md` を合わせた（文字のデータ・ソフトウェア（解析器を足し、用途の列を加えた）・辞書のデータ（mecab-ipadic の許諾の条件））。Phase 15 の一部を先にした。`licenses.html` に、解析器・Preact・WXT のライセンスの全文が入る
- テスト: 単体テストは 23 ファイル・354 件がすべて通った（`tests/unit/word/` は 12 ファイル・164 件で、wordlytics で同じテストを走らせた数と同じ）。mojilytics の E2E テストは 65 件がすべて通った（性能の計測 3 件とストアの画像 1 件は、いつもどおり飛ばした）。テストのファイルは変えていない
- パッケージ: `npm run zip` で 15.63 MB（1.3.0 は約 156 KB）。`dict/` に辞書の 12 ファイルが入る。解析 Worker のバンドルは、パネルから起動するようにする Phase 13 から入る

### Phase 12: Content Script とメッセージ
1. ポートは 1 つにする。分析の応答に、文字の集計の結果と、抽出したテキスト（単語の解析に渡すもの）と抽出の番号（`extractionId`）を入れる。パネルは、Worker を起動するまでテキストを持っておく
2. メッセージの型（`messages.ts`）を合わせる: 文字の分析・漢字分類のハイライト・検索・異体字（mojilytics）と、単語の出現のハイライト・移動（wordlytics）
3. 出現のハイライト: 検索のヒットと単語・フレーズの出現を同じ名前のハイライトにし、片方を付けたらもう片方を消す。◀ ▶ の移動（検索のヒットの移動と `focusOccurrence`）も 1 つの仕組みにする。漢字分類のハイライトは別に残す
4. ページの変更の検知・選択範囲・本文の検出は、今のまま（両方とも同じ作り）

**完了条件**: mojilytics の E2E テストが通る。wordlytics のフィクスチャーで、抽出したテキストが wordlytics 1.0.0 と同じになる。

**結果**（2026-12-09）
- メッセージ（`messages.ts`）: 分析の応答（`analysis`）に `extractionId` と `text` を加えた。`highlightWord`・`focusOccurrence`（1.3.0 の `focusHit` に代えた）・`clearOccurrences` と、応答の `wordHighlighted` を足した（spec 19.1）
- 出現のハイライト: wordlytics の `occurrences.ts` は持ち込まず、`SearchSession` に `showOccurrences` を足した。検索のヒットと単語の出現が同じハイライト（`mojilytics-search`・`mojilytics-search-current`）・同じ移動とスクロールを使うので、片方を付けるともう片方が消える。異体字の特別ハイライトとポップアップは、単語の出現では消す
- `focusOccurrence` の番号: spec 19.1 で「出現の要求に 1 つの続き番号」と書いたが、移動のたびに番号を進めると、届く前の新しい検索の結果をパネルが捨ててしまう。そのため、移動には、表示している一覧を返した要求の番号を付け、Content Script は今の出現の番号と違えば無視することにした（spec 19.1 を直した）。パネルの検索の移動も、この形で送る
- E2E テスト `tests/e2e/occurrences.spec.ts`: Service Worker からポートをつなぎ、抽出の番号とテキスト、単語の出現と検索の入れ替わり、異体字の特別ハイライトの消え方、古い番号の移動と古い抽出の番号の要求を無視すること、出現を消しても漢字分類のハイライトが残ることを確かめる。番号の確認を外すと落ちることも確かめた
- 抽出したテキストの比較: wordlytics 1.0.0（`d616fbe`）と統合後の E2E 用のビルドを読み込み、Service Worker から Content Script を注入して返ってきた `text`・`scope`・`mainNotFound`・`textNodes` を比べた（使い捨てのスクリプトで、リポジトリには入れていない）。範囲「すべて」・「本文」、ルビと非表示を含める、の 3 通り。wordlytics の 21 のフィクスチャーはすべて同じ。mojilytics の 21 のフィクスチャーでは、拡張機能自身の UI の属性名（`data-mojilytics-ui`・`data-wordlytics-ui`）が違う `exclusions.html` だけが違った
- テスト: mojilytics の E2E テストは 68 件（Phase 11 の 2 件と、この 1 件を含む）がすべて通った。単体テストも 354 件が通った

### Phase 13: サイドパネル
1. タブ「文字種｜漢字分類｜単語｜フレーズ｜検索」（既定は文字種）。パネルの最小幅と、文字の大きさ「特大」でタブが収まるかを確かめ、収まらなければ折り返す
2. ヘッダーは 1.3.0 と同じ 3 行（ボタン・ページの説明・総文字数）で、どのタブでも同じにする。延べ語数・異なり語数は、単語とフレーズのタブの中の先頭に出す（spec 18.1）
3. 解析 Worker: 単語かフレーズのタブを初めて開いたときに起動し、辞書の読み込み中と解析中は進捗を出す。起動した後は、分析（再分析・範囲の切り替え・自動の数え直し）のたびに単語の解析もする
4. 単語・フレーズのタブ: wordlytics の一覧・共起語・ワードクラウド・用語辞書・コピーと CSV
5. 設定画面を区切る: 共通（自動分析・文字の大きさ・ルビ・非表示のテキスト）／文字（空白・ハイライトの色・検索の日本の異体字・字形の書体）／単語（機能語・数・表記ゆれ・用語辞書）／このデータについて（文字データと解析器の版、辞書の読み込み時間、ライセンス）
6. 「再分析」: 両方の「戻すもの」を合わせる。表示中のタブ・分析する範囲・設定は戻さない

**完了条件**: mojilytics の E2E テストと、`tests/e2e/word/` に移した wordlytics の E2E テスト（タブの名前などを直したもの）がすべて通る。

**結果**（2026-12-09）
- 持ち込んだ部品: `WordList.tsx`・`CooccurList.tsx`・`TermEditor.tsx`・`WordCloud.tsx` は import の行き先（`src/core/word/`）だけを直した。`analyzer-client.ts` は、`start()` を呼ぶまで Worker を作らないようにした（状態に `off` を足した）
- `App.tsx`: タブを 5 つにし、wordlytics の単語の状態（一覧の絞り込み・共起語・用語辞書・ハイライトした行）を足した。単語の解析の状態は文字の分析の状態とは別に持つ（`WordState`）。Worker の起動前に届いた分析の結果は最新の 1 つだけを持ち、起動したら解析する。単語の一覧は「最後に開いた単語かフレーズのタブ」（`listMode`）で持つので、文字のタブに移っても共起語の一覧やハイライトした行が残る
- 出現の番号: 検索・単語の出現・解除で 1 つの番号（`occurrenceSeq`）を使い、いま付けている出現が検索か単語か（`occurrenceOwner`）を覚える。単語の出現を付けているときは、空の検索を送らない（送ると Content Script が単語の出現も消すため）。単語の行で出現を付けたら検索語を空にし、検索で出現を付けたら単語の行の印を消す（spec 11.3）
- キー操作: ← → Esc は、出現の行を出しているタブだけで効く。文字の一覧から選んだ字は文字種・漢字分類のタブ、単語・フレーズの行はそのタブ（1.3.0 では、一覧から選んだ字の ← → が検索のタブでも効いていた）
- 延べ語数・異なり語数は単語・フレーズのタブの先頭に出し、解析の時間は延べ語数の行のツールチップと `data-testid="word-timing"` の data 属性に出す（総文字数の行の `timing` と分けた）。進み具合の文言は wordlytics と同じ「辞書を読み込んでいます…」「単語に分けています… 45%」にした（spec 9.8 を直した）
- 設定画面: 4 つの区切り（`h3`）の下に、今の見出し（`h4`）を並べた。解析器の版はビルドのときに埋め込んだ `__ANALYZER_VERSIONS__` を出すので、Worker を起動しなくても出る。チェックボックスにはすべて `data-testid="setting-<項目>"` を付けた
- CSS: wordlytics だけにある規則を末尾に足した。名前がぶつかったものは 2 つ: 一覧のコピーの結果の `.toast` が、異体字のカードの `.toast`（緑の帯）と同じ名前だったので `.list-toast` にした。文字種の表の割合の列の `.pct { min-width: 64px }` が単語の表の割合の列にもかかり、単語の列が 1 字ずつ折り返したので、`.stats-table .pct` に限った。ハイライトの行（`.pick-bar`）は両方で同じ中身だったので 1 つにした。ボタンのフォントをパネルにそろえる `button { font: inherit }`（wordlytics）は全体に効かせた
- タブの幅: タブの左右の余白を 10px から 6px、間を 4px から 2px にし、パネルの最小の幅（320px）でも文字の大きさ「標準」なら 1 行に収まるようにした。「大」「特大」では折り返す（横にはみ出さないことを E2E テストで確かめる）
- 縦の余白（実際のページで見て詰めた）: コピー・保存の結果の表示（`.list-toast`）は、wordlytics では空のときも 1 行分の高さを取っていて、一覧の上とクラウドの上に空きができていた。一覧の上に重ねて出すようにし、空のときは場所を取らないようにした（出しても一覧はずれない）。ほかに、ページの説明とタブの上（12px → 8px）、総文字数・延べ語数などの大きな数字の行の高さ、一覧の上の操作の行の間、漢字分類の節の見出しの上下、ハイライトの枠、設定の区切りと項目の見出しの余白を詰めた
- ワードクラウドの領域と文字の大きさ: wordlytics は、最も多い語を幅の 1/10（48px まで）、最も少ない語を 12px に固め、領域の高さを幅の 1.5 倍にしていた。広いパネルでは語の塊が中央に小さく固まって左右と下が空き、狭いパネルでは下が見えなかった。そこで次のようにした（`src/core/word/cloud-layout.ts`）
  - 領域の高さは、パネルで見えている高さ（クラウドの上端から画面の下端まで。下に 40px 残す）にし、幅の 0.5〜1.5 倍に収める。見えている高さに置けない語が残るときだけ、幅の 1.5 倍まで使う
  - 最も少ない語と最も多い語の大きさの比は 4 倍のまま（12px と 48px の比）、全体の倍率を、語の外接矩形の面積の合計が領域の 60% になるように決める。広い領域ほど、最も少ない語も大きくなる。最も少ない語は 12px より、最も多い語は 20px より小さくせず、最も多い語は幅の 1/8 より大きくしない（語が少ないとき）
  - らせんを領域の縦横比に合わせた楕円にし、縦長・横長の領域でも端まで語を置く。置けない語が出たら、倍率を 0.9 倍ずつ下げて（8 回まで）置き直す
  - すべて同じ回数の語は、wordlytics では 24px までにしていたが、ほかの語と同じく領域に合わせて大きくする
  - 100 語の配置は、幅 360〜1000px で 8〜24 ms（E2E のビルドで測った）
- 出力のファイル名: CSV・画像・用語辞書のファイル名の頭を `wordlytics-` から `mojilytics-` にした（単体テストも直した）
- `THIRD_PARTY_NOTICES.md`: Phase 11 で合わせたときに落としていた Unicode License v3 の全文を、文字のデータの節に戻した（wordlytics のライセンス表記の E2E テストで気づいた）
- E2E テスト: wordlytics の 13 のテストを `tests/e2e/word/`、フィクスチャーを `tests/fixtures/word/` に移した。`tests/e2e/word/fixtures.ts` の `openPanel` は、パネルを開いて単語のタブに切り替えて待つ。直したのは、ハイライトの名前（`wordlytics-hit` → `mojilytics-search` など）、パネルを開き直したときに単語のタブを開くこと、5 つのタブのキー操作、共起語の一覧からフレーズのタブに移ったときに出現の行を出さないこと、ライセンス表記のページの並び、LICENSE の著作者名（mojilytics の LICENSE は「kergee」、wordlytics は「kergee3」。mojilytics の「kergee」にそろえると決め、LICENSE は変えていない）。`store-screenshots.spec.ts` は、出力先が mojilytics のストアの画像と重なるので移さなかった（ストアの画像は Phase 15 で作り直す）
- 新しい E2E テスト `tests/e2e/word/integration.spec.ts`: 既定は文字種のタブで、単語かフレーズのタブを開くまで Worker を起動しないこと（`page.workers()` で数える）、起動した後は文字のタブで再分析しても単語を解析し直すこと、検索と単語の出現の入れ替わり、出現の行がそのタブにだけ出ること、漢字分類のハイライトとの重ね表示、「再分析」で戻すものと戻さないもの、タブの幅
- テスト: E2E テストは 149 件（mojilytics 68 件、移した wordlytics 77 件、新しい 4 件）がすべて通った（通常は実行しない性能・ストアの画像の 6 件を除く）。単体テストは 354 件が通った

### Phase 14: テストの統合・性能・アクセシビリティ
1. E2E テスト: 重なっているテスト（`a11y`・`perf`・`edge-cases`・`main-content`・`store-screenshots`）と `fixtures.ts` を 1 つにし、フィクスチャーを整理する。加えるもの: タブを切り替えてもハイライトが残ること、検索と単語の出現のハイライトが入れ替わること、単語かフレーズのタブを開くまで Worker を起動しないこと（この 3 つは Phase 13 で `tests/e2e/word/integration.spec.ts` に入れた）。`tests/e2e/word/` の性能のテストの手直し
2. 性能（`PERF=1`）: 文字の分析の Content Script 内の時間が、1.3.0（10 万文字 29 ms・100 万文字 271 ms）と同じくらいであること。単語のタブの初回（辞書の読み込みを含む）が 1 秒前後、タブの切り替えが 200 ms 以内であること。抽出したテキストをパネルに送る時間も測る
3. アクセシビリティ: 5 つのタブのキー操作（← → Home End）と読み上げ
4. 実際のページ（日本語版・英語版 Wikipedia、国会会議録、青空文庫）で、5 つのタブを通して確かめる

**完了条件**: テストがすべて通る。性能が上の目安を満たし、spec に記録した。

#### 結果（2026-12-09）
- `fixtures.ts`: 1 つにした（`tests/e2e/fixtures.ts`）。テスト用 HTML のサーバーは 1 つで、`tests/fixtures/` から返す。単語のテスト用は `tests/fixtures/word/` のまま置き、`"word/basic.html"` のように指定する（名前の重なる 7 つのうち、5 つは中身が違うため）。`openPanel` は文字種のタブ、`openWords` は単語のタブの結果まで待つ。`showWords`・`listedWords`・`countOf` もここに移した
- 重なっていたテストを 1 つにした
  - `a11y`: タブの ← → のテストは、5 つのタブを ← → Home End で通すもの（単語の側）だけにした。ライセンス表記のテストは 1 つにまとめた（IVD・解析器・IPADIC・Unicode License v3・Apache License・著作者名）。タブの領域の名前（選んでいるタブの名前）と、単語のタブを初めて開いたときの進み具合（`role="status"`）のテストを加えた
  - `edge-cases`: 分析できないページのテスト（同じもの）を 1 つにし、SPA・編集できる領域（文字と単語）・辞書の読み込みの失敗を並べた
  - `main-content`: 抽出は 1 つなので、文字のテスト（検索の件数）の後に、単語のタブの回数も確かめるようにした。単語の側にしかなかった「本文の単語をクリックすると本文の中だけをハイライトする」を加え、ほかの重なり（範囲を表示・本文が見つからない・変更の通知）は文字の側だけにした
  - `perf`: 文字（`large.html`、10 万・100 万・300 万文字）と単語（`word/large.html`、10 万・100 万文字）を 1 つのファイルで測る。実際のページ（`PERF_URLS`）は同じパネルで文字・単語の順に測る。単語のタブの初回は、パネルを開いてからではなく、単語のタブを押してから測るようにした（Worker はタブを開いたときに起動するため）。タブの切り替えと、抽出したテキストをパネルに送る時間を加えた
- フィクスチャー: `word/main-content.html`（コメントだけが違う）と `word/inner-scroll.html`（1 行だけ違い、テストに関わらない）を消し、`tests/fixtures/` のものを使う。`store-screenshots.spec.ts` は Phase 15 でストアの画像を作り直すときに合わせる
- E2E のテストの数: 155 → 146（重なりを除いた。140 が通り、6 は計測と画像の作成で、通常は飛ばす）
- 送る時間の計測のため、パネルは分析を頼んでから結果が届くまでの時間を、総文字数の行の `data-roundtrip-ms` に入れるようにした
- 性能（spec 20 章の「性能の計測（2.0.0）」）: 文字の分析は 10 万・100 万・300 万文字で 30・279・925 ms（1.3.0 は 29・271・899 ms）で、変わらない。テキストを送る時間は 100 万文字で 33 ms で、文字の結果の表示は遅れないので、Worker を起動する前もいつも送る（spec 19.2）。単語のタブの初回は 10 万文字前後のページで 0.86〜0.92 秒、タブの切り替えは 10 万文字で 22〜132 ms。30 万文字（青空文庫「吾輩は猫である」）では、フレーズのタブへの切り替えが 0.3〜0.4 秒かかる（一覧の行が多いため。wordlytics 1.0.0 と同じ）
- 実際のページ（日本語版 Wikipedia「日本」、英語版「Japan」、国会会議録の発言と会議録全体、青空文庫「吾輩は猫である」）で、5 つのタブを通して確かめた。どれも本文を見つけ、単語のハイライトの数とページのハイライトの数が合い、パネルにエラーは出なかった
  - 国会会議録の会議録全体の表示は、読み込み完了の後で本文を入れる（読み込み完了の時点では約 400 字、3 秒以内に約 4 万字）。拡張機能は読み込みから 3 秒以内の変化を自動で数え直すので正しく数えるが、性能の計測は数え直した後で測るようにした

### Phase 15: 文書と公開の準備
1. spec.md: wordlytics の spec の内容を各章に入れ、版を 2.0 にする。wordlytics の決定事項（Q1〜Q32）を、番号を付け直して入れる
2. この文書: 「動かし方」（辞書を含むビルド、単語のテスト）、技術スタック、ディレクトリ構成を直し、wordlytics の開発のコツ（Worker のデバッグ、位置の単位）を加える
3. `README.md`（機能の一覧）、`PRIVACY.md`（単語の解析も端末の中で行うこと、用語辞書を端末に保存すること）、`THIRD_PARTY_NOTICES.md`（kuromoji.js・IPADIC・winkNLP と英語モデル）、`CONTRIBUTING.md`
4. 掲載情報（`docs/store/listing.md`）: 名前の副題、概要、説明文（5 つのタブの節）、単一用途の説明（文字と単語の分析を 1 つの用途として書く）、審査のテスト手順。権限が必要な理由とデータの使用は変わらない
5. ストアの画像: スクリーンショット 5 枚（タブごとに 1 枚）とプロモーション タイル（G）
6. 版を 2.0.0 にし、`npm run zip` で zip を作る。CI を wordlytics の設定にする（上の表）

**完了条件**: CI が通り、2.0.0 の zip と掲載情報がそろう。

#### 結果（2026-12-09）
- spec.md を v2.0 にした（22 章）。wordlytics の spec の内容を各章に入れ、章を「文字（4〜8 章）→ 単語（9〜17 章）→ UI・メッセージ・非機能要件」の順に並べた。決定事項は Q1〜Q15 が mojilytics、Q16〜Q47 が wordlytics（wordlytics の Q1〜Q32 に 15 を足した）、Q48 から 2.0.0 の決定。文中の節の参照は、すべて実在の見出しを指すことをスクリプトで確かめた
- コードとテストのコメントにある spec の節番号（約 60 ファイル）と、単語のテストの名前にある節番号を v2.0 に合わせた
- この文書: 「動かし方」（辞書、単語のタブの確認、単語のテスト、性能の計測、ストアの画像、zip の大きさ）、技術スタック（kuromoji.js・winkNLP）、ディレクトリ構成（`src/core/word/`・`src/worker/`）、開発のコツ（位置の単位、Worker のデバッグ）を直した
- `README.md`（機能の一覧を 1 つにした）、`PRIVACY.md`（単語の解析も端末の中で行うこと、用語辞書を `chrome.storage.local` に保存すること、ファイルの保存。日付を 2026年12月9日にした）、`CONTRIBUTING.md`。`THIRD_PARTY_NOTICES.md` は Phase 11 で済んでいた
- 名前: 「mojilytics - 文字・単語の分析」（spec Q48）。概要は「ページの文字種・漢字分類と、日本語・英語の単語の出現頻度を分析します。異体字のコピー、フレーズ・共起語・ワードクラウドにも対応」（63 文字）
- 掲載情報（`docs/store/listing.md`）: 名前、概要、説明文（「単語とフレーズ」の節を加えた）、2.0.0 の変更点、単一用途の説明、`storage` の理由（用語辞書を加えた）、リモートコードの答え（辞書は拡張機能に含めること）、審査のテスト手順（単語・フレーズのタブを加えた。472 文字）
- ストアの画像: スクリーンショットを 5 枚（1 文字種、2 漢字分類、3 単語、4 フレーズ、5 検索と異体字）とプロモーション タイルを作り直した。単語とフレーズは `tests/fixtures/word/store-demo.html` を使う。1.3.0 の 3〜5 枚目（検索と異体字、ページのポップアップ、日本の異体字）は消し、ページのポップアップは 5 枚目に入れた
- 版を 2.0.0 にした（`package.json`・`package-lock.json`）。zip は 16.69MB（1.3.0 は 0.15MB。辞書の 12 ファイルを含むため）。マニフェストの権限は変えていない（`host_permissions` はなく、`<all_urls>` は任意の権限）
- CI: `ci.yml` を wordlytics のもの（actions を v7 にし、zip を `include-hidden-files: true` でアップロードする）にし、`data-check.yml` の actions も v7 にした。CI は main への push と pull request で動くので、このブランチでは `gh workflow run ci.yml --ref integrate-wordlytics` で動かした。2026-12-09 に fdc4643 で通った（型チェック・単体テスト・ビルドが 29 秒、E2E テストが 4 分 52 秒。zip がアップロードされた）
- 確かめたこと: 型チェックが通り、単体テストは 360、E2E テストは 140 が通った（6 は通常飛ばす）

#### 公開前の手直し（2026-12-10）
- 単語・フレーズのタブの「一覧｜クラウド」を「クラウド｜一覧」にし、既定をクラウドにした（spec 17 章・Q49）。操作の行の右寄り（コピー・CSV の左）から左端に移し、アイコンと区切り線を付けた。最後に選んだ表示は設定（`listView`）に保存する
- E2E テストは一覧を確かめるものが多いので、`showWords`（`openWords`）が「一覧」に切り替える。クラウドのまま確かめるときは `keepView: true` を渡す。既定と保存のテストを足した
- フレーズのクラウドは、日本語版 Wikipedia「地球温暖化」で長い語句も読める大きさに並ぶことを確かめ、単語のタブと表示を共有したままにした。単語のタブの初回の時間は変わらない（spec 20 章）
- 掲載情報（説明文・テスト手順）とスクリーンショットの 3・4 枚目を直した
- パネルを開いたとき、最後に表示していたタブから始めるようにした（spec 18.2・Q50）。タブは `chrome.storage.local` の `lastTab` に保存する（`src/shared/last-tab.ts`）。単語かフレーズのタブから始めるときは、最初の分析の前に解析 Worker を起動する。`PRIVACY.md` の「保存する情報」に加えた。E2E テストは 1 つの context の中で開き直すときだけ影響を受ける（新しい context は文字種から始まる）
- ワードクラウドの語の下線（ホバーの点線・ハイライト中の実線）を、CSS の `text-decoration` から SVG の線に変えた。Chrome は日本語の SVG の文字では下線を字の上に描くため、英語は下・日本語は上になっていた（spec 17 章）
- 確かめたこと: 型チェックが通り、単体テストは 363、E2E テストは 142 が通った（6 は通常飛ばす）
- スクリーンショットの 3 枚目（単語）と 4 枚目（フレーズ）を、一覧からワードクラウド（既定の表示）にした。クラウドの「学校」「学習の記録」をクリックしてページをハイライトした画面。1・2・5 枚目とプロモーション タイルは、作り直しても見た目が変わらなかったので前のまま
- CI: 2026-12-10 に d340810 で `gh workflow run ci.yml --ref integrate-wordlytics` を動かし、通った（型チェック・単体テスト・ビルドが 26 秒、E2E テストが 4 分 57 秒）

### Phase 16: 公開
1. ダッシュボードで**公開中のアイテム**（`epcmpp…`）を開き、その「パッケージ」に 2.0.0 の zip を上げる（「新しいアイテム」からではない。Phase 8 の結果）。掲載情報と画像を更新する
2. 審査に提出するとき、合格したらすぐに公開する設定をオフにして、公開の時期を自分で決められるようにする
3. 合格したら、`integrate-wordlytics` を main にマージして push し、`v2.0.0` のタグを付けてから公開する
4. 公開の記録を Phase 8 の結果に書く。jtp-wordlytics の README に mojilytics に統合したことを書いて、リポジトリをアーカイブする

**完了条件**: 2.0.0 が一般公開され、jtp-wordlytics をアーカイブした。

#### 結果
- 2026-12-10: 7302ba5 で作り直した 2.0.0 の zip（16.69MB）を、公開中のアイテムのパッケージに上げ、掲載情報と画像を更新して審査に提出した
- 2026-12-11: 審査に合格し、一般公開された（Phase 8 の結果に記録した）。`integrate-wordlytics` を main に fast-forward でマージして push し、zip を作った 7302ba5 に `v2.0.0` のタグを付けた（`v1.3.0` のタグも合わせて push した）
- jtp-wordlytics: README に mojilytics 2.0.0 に統合したことを書き、リポジトリをアーカイブした

### PDF とファイルの分析（Phase 17〜19。2.1.0・ファイルビューアー・2.2.0）
いまは、Chrome で PDF を開いて分析すると「(無題)・総文字数 0・本文らしい文章が見つからない」になる。PDF の表示は Chrome の内部の仕組みが受け持ち、拡張機能からはその中の文字を読めないため。PDF のほかにも、次のファイルは分析できない。

- Chrome が表示せずにダウンロードするファイル（`.docx`・`.epub`、`Content-Disposition: attachment` や `application/octet-stream` で返されるもの）
- Chrome が文字コードを取り違えるファイル（パソコンの中の Shift_JIS の `.txt` など）
- Markdown は分析できるが、整形されないので `#`・`*` などの記号も数える

Chrome がそのまま表示するテキストは、今でも分析できる。text/plain と text/markdown で返した `.txt`・`.md` は、Chrome が `<pre>` で表示し、文字種・単語のタブが使えた（2026-12-10。E2E の仕組みで確かめた）。パソコンの中のファイル（file://）は、「ファイルの URL へのアクセスを許可する」をオンにすれば同じように分析できる。

これを 3 段階で解決する（2026-12-10 に決定）。

1. **Phase 17（2.1.0）: パネルでの PDF のテキストの分析**。Chrome の PDF ビューアーで開いた PDF から、テキストを取り出して分析する。文字種・漢字分類・単語・フレーズ・検索の集計は使えるが、ページの中のハイライトと移動はできない
2. **Phase 18: ファイルビューアー（Web アプリ）**。ドラッグアンドドロップ・ファイルの選択・URL で開いたファイルを、普通の Web ページとして表示する。mojilytics は変えずに、今の Web ページと同じく分析・ハイライト・◀ ▶ の移動・選択部分の分析ができる。ストアの更新はない
3. **Phase 19（2.2.0）: ビューアーとのつなぎ込み**。Phase 17 の PDF のパネルに「ビューアーで開く」を出し、元のタブで読んだ PDF の中身をビューアーに渡す

**経緯**: 最初は、拡張機能の中のページ（`pdf-viewer.html`）に PDF のビューアーを作る計画だった（同じ日に決め、Web アプリに変えた）。拡張機能のページでは Content Script が動かないため、ビューアーのページが `analyze`・`highlight`・`search` などのメッセージに自分で答える必要があり、パネルとのつなぎ方も確かめる必要があった。Web アプリなら、ビューアーは普通の Web ページなので、mojilytics の Content Script がそのまま動く。独立した Web アプリを一度見送った理由は、ほとんどの PDF を URL で読めない（CORS）ことだった。Chrome で開いた PDF は、Phase 19 で元のタブの Content Script が読んで渡す（CORS に当たらず、Cookie も付く）。手元のファイルは、ドラッグアンドドロップかファイルの選択で開く。中継のサーバーは置かない。

**採らないこと**: パス（`C:\...`）の指定（Web ページからパスでファイルを読むことは、ブラウザーが許さない）。CORS を許さないサーバーのファイルを URL で直接読むこと（中継のサーバーが要り、「端末の中で処理する」約束を守れない）。

**共通の方針**

| 項目 | 決定 | 理由 |
|------|------|------|
| 取り込み（拡張機能） | Content Script が `fetch(location.href)` で PDF を読む。対象は、タブの文書の `document.contentType` が `application/pdf` のとき | PDF と同じ出どころからの読み込みなので CORS に当たらず、Cookie も付く。権限を足さない（足すと更新のときに利用者の承認が要る）。ビューアーの `<embed>` は DOM から見えないので、判定には使えない（試作） |
| 受け渡し（拡張機能） | Content Script からサイドパネルへ、port で base64 にして送る。大きさの上限を決め（案: 30MB）、超えたら知らせる。Phase 19 では、パネルが持っている中身をビューアーへ渡す | 拡張機能のメッセージの上限（64MB とされる。Phase 17 の手順 7 で確かめる）と、base64 で 4/3 倍になる分 |
| テキストの取り出し | pdf.js（`pdfjs-dist`、Apache-2.0）。拡張機能ではサイドパネルで使う（Worker は同梱し、`isEvalSupported: false`）。ビューアーも同じ版を使う。`getTextContent` は `disableNormalization: true`。CMap は日本語のもの（JIS・RKSJ・EUC・Adobe-Japan1 など）だけ入れる。pdf.js は PDF のときだけ読み込む | 拡張機能のページなら pdf.js の Worker を動かせる（Content Script からは拡張機能の Worker を作れない）。リモートコードにならない。入力の文字を正規化しない（spec 4.2）。パネルとビューアーで数が変わらないようにする |
| 行のつなぎ直し | PDF のテキストは見た目の行で切れているので、右端まで詰まった行を次の行とつなぐ。日本語どうしは何も挟まず、ほかは空白を挟む。ページの間は改行（ページをまたいで切れた行は、2.2.0 の提出前からつなぐ）。`src/core/pdf-text.ts` に置き、パネルとビューアーの両方が使う | つながないと「シス／テム」のように語が切れ、単語の分析が崩れる |
| ヘッダー・フッター | pdf.js は文字ごとにページと位置を返すので、「多くのページで、上下の端の同じ位置にある文字」（ページ番号は数字が変わるだけのもの）をヘッダー・フッターと見なせる。Phase 17 で入れる。数えるかどうかは決めること | 表示の仕方に関わらず、位置だけで判定できる |
| 分析 | 拡張機能では、文字の集計（`analyzeText`）と検索（`search`）は DOM に依存しない `src/core/` のもの、単語の解析は今の Worker を使う。ビューアーは分析をせず、表示だけを受け持つ（分析は mojilytics） | 新しい集計の処理を作らない |
| リポジトリ | このリポジトリに入れる。ビューアーは `viewer/` に置き、拡張機能とは別にビルドする。共通のコードは `src/core/`（`pdf-text.ts`）と `src/bridge/`（Phase 19 のメッセージの型） | 同じ修正を 2 つのリポジトリに入れる手間をなくす（wordlytics の統合と同じ理由）。ビューアーと拡張機能を組み合わせた E2E を 1 回で動かせる。Phase 19 の受け渡しを 1 つのコミットで両方変えられる |
| ブランチ | 2.0.0 を公開し、`integrate-wordlytics` を main にマージした後、main で進める | 今の main（1.3.0）で始めると、package.json などが統合のブランチと食い違う |

**対象外**: ページの中に埋め込まれた PDF（`<iframe>`・`<embed>`）、PDF の注釈・フォームの文字、縦書きの PDF のつなぎ直し（文字は数えるが、行のつなぎ直しは横書きだけ）。ビューアーの DOCX・EPUB は Phase 18 では扱わない（後で検討する）。

**試作の結果**（2026-12-09。リポジトリの外で、最小の拡張機能で試した）
- 対象: 「AI 時代の教育デジタル基盤の国家戦略に向けて」（ictconnect21.jp の `teigen2026_261027.pdf`。14 ページ、1.15MB）。手元のサーバー（キャッシュなし・あり）と実際の URL の 3 通りで、Chromium（新しいヘッドレスモード）で開いた
- 取り込み: Content Script の `fetch(location.href)` で 3 通りとも読めた（6〜22 ms）。base64 にして 1 回のメッセージで拡張機能のページへ送るのに約 120 ms
- 取り出し: 拡張機能のページの pdf.js 6.5（Worker を同梱、`isEvalSupported: false`）で 14 ページ・15,194 文字（空白を除く）を約 260 ms で取り出せた。CSP にも当たらなかった
- 文字の質: 部首の文字（⽇ など）・私用領域・U+FFFD は 0。普通と違う文字は ⚫・①〜④・※・【】 などの記号だけ。pdf.js の正規化（NBSP・合字・アラビア文字の表示形などを NFKC にする）を止めても、この PDF では結果が同じだった
- 行: 451 行のうち 295 行が、文や語の途中で切れていた。右端まで詰まった行をつなぐと 52 に減った（右端は、行の右端の最頻値で決める）。残りは主に表のセル・見出し・字下げした段落。表紙の中央寄せの 2 行が 1 行につながる誤りが 1 つあった
- 日本語と英数字の間に空白が入る（「AI 時代」「5 団体」）。空白は文字数に数えないので、文字の集計には響かない
- 確かめていないこと: 大きな PDF（数百ページ・数十 MB）の時間とメッセージの上限、縦書き・段組み、画像だけの PDF、パスワード付きの PDF、ログインが要るサイトの PDF

### Phase 17: PDF のテキストの分析（2.1.0）
Chrome の PDF ビューアーで開いた PDF を、パネルを開くだけで分析できるようにする。

| 項目 | 決定 |
|------|------|
| 取り出す場所 | サイドパネル。取り出したテキストを、文字の集計・検索・単語の解析に渡す |
| 範囲 | 「すべて」だけ。「本文」と「選択部分」は押せなくし、理由をツールチップに出す（PDF には本文を見分ける手がかりがなく、PDF の表示の中で選んだ範囲は拡張機能から読めない） |
| ハイライトと移動 | 使えない。漢字分類のハイライト、単語・フレーズの出現のハイライト、◀ ▶、ページの異体字のポップアップは出さない。検索は件数・前後の文脈・異体字の候補のコピーまで。ファイルビューアー（Phase 18）で開けば使えることを案内する（Phase 19 までは、PDF をダウンロードしてビューアーにドロップする案内） |
| ページの情報 | タイトルは PDF の `Title`、なければ URL のファイル名。総文字数の行に「PDF・n ページ」 |
| 文字のない PDF | 「この PDF には文字のデータがありません（画像だけの PDF など）」。パスワード付きの PDF は「パスワード付きの PDF は分析できません」 |
| パッケージ | 約 1MB 増える（pdf.js 0.14MB・Worker 0.38MB・日本語の CMap 約 0.4MB。zip での概算） |

**決めること**（spec を書くときに決める。2026-12-11 に決めた）
- ヘッダー・フッター・ページ番号を数えるか。設定にするか（案: 既定では数えず、設定で数えられる）。ビューアー（Phase 18）での扱いと合わせて決める → 案のとおり（spec Q51）
- 表の扱い。セルごとに行が切れ、つなぎ直しが効かない（試作で残った切れ目の多くは表） → できるだけつなぐ（spec Q52）
- 自動分析（設定の「自動分析」）が PDF のタブで動いたとき、PDF を読み直すか（案: URL が変わったときだけ） → 案のとおり（spec Q53）

**手順**
1. spec: PDF の節（3 章「テキスト抽出」に PDF からの取り出し・行のつなぎ直し・ヘッダーとフッター、18 章の UI（範囲・ハイライトを出さないこと・ページの情報・エラーの表示）、19 章のメッセージ、20 章の非機能要件（大きさの上限・性能・パッケージの大きさ））を書き、上の「決めること」を決定事項（Q51〜）に記録する
2. コア: `src/core/pdf-text.ts`（pdf.js のテキストの断片から、行をつなぎ直したテキストと、ヘッダー・フッターの印を作る純粋な関数。ビューアーも使うので、拡張機能の API に依存させない）と単体テスト。試作の PDF の断片（位置と文字）を小さく切り出してテストのデータにする
3. Content Script: PDF のページを判定し、分析の要求（`analyze`）に対して、文字の集計の代わりに PDF の中身を返す（メッセージの型を足す）。読めなかったとき（状態コード・大きさの上限）はエラーを返す
4. サイドパネル: pdf.js を動的に読み込み、テキストを取り出して文字の集計・検索・単語の解析に渡す。範囲・ハイライト・移動の UI を PDF のときだけ切り替える。取り出し中は進み具合（ページ数）を出す
5. 依存とビルド: `pdfjs-dist` を加え、Worker と日本語の CMap を拡張機能のファイルにコピーする（辞書と同じく `build:publicAssets`）。`THIRD_PARTY_NOTICES.md` とライセンス表記のページに pdf.js と CMap（Adobe の cmap-resources）を加える
6. テスト: E2E のフィクスチャーの PDF は、HTML のフィクスチャーを Playwright の `page.pdf()` で PDF にして作る案（バイナリをコミットせずに済む）。CI の Linux に日本語のフォントがなくて文字が取れない場合は、作った PDF をコミットする。文字のない PDF・パスワード付き・大きな PDF・ヘッダーとフッターのある PDF・PDF の後に普通のページへ移ったときも確かめる。このフィクスチャーは Phase 18 のビューアーのテストでも使う
7. 性能: 14 ページ・100 ページ・数百ページの PDF で、取り込み・送る・取り出し・集計の時間とメモリを測り、spec 20 章に書く。メッセージの大きさの上限も確かめる
8. 文書と公開: README・PRIVACY（PDF は表示中の URL から読み直し、端末の中で処理すること）・掲載情報（説明文・2.1.0 の変更点・審査のテスト手順）、必要ならストアの画像、2.1.0 の zip

**完了条件**: Web 上の PDF（上の提言など）を開いてパネルを開くと、文字種・漢字分類・単語・フレーズ・検索のタブが使え、CI が通り、2.1.0 の zip と掲載情報がそろう。

#### 結果
- 2026-12-11: spec に 3.6「PDF の分析」を書き、1・2・3.2・18〜22 章を直した（v2.1）。決めることを Q51〜Q53 に記録した
- コア（`src/core/pdf-text.ts`）: 断片をかけらにまとめ、ヘッダー・フッターを見分け、右端まで詰まった行を同じ列の次の行とつなぐ。単体テスト 25 件（`tests/unit/pdf-text.test.ts`）。試作の提言の PDF は見つからなかったので、実際の PDF 3 つ（日本学術会議の見解 49 ページ・文部科学省の説明資料 37 ページ・デジタル庁の教育 DX ロードマップ 35 ページ）と、E2E の生成した PDF で確かめた
  - つないだ後の行の数は 611・1,231・937（つなぐ前の断片の行から大きく減り、文の途中で切れた長い行は 0 になった）。ヘッダー・フッターは 42・28・24 行を見分けた
  - 実際の PDF で直したこと: スライドの PDF はページによって行送りが違うので、行送りをページごとに求める（見本が 3 つ未満なら PDF 全体の値）。約物を詰めた行（「保護」、「透明性」）は次の断片が前に重なるので、字 1 つ分までの重なりを許す。記号のフォント（Wingdings）の箇条書きの印は私用領域の文字なので、箇条書きの印に加える。字間を空けた行で pdf.js が入れる日本語の字の間の半角空白（「教 育 デ ータ」）を除く。「（C-２）」「３－１．」を番号の印に加える
  - **表**（Q52）: 列の右端を「左端が近い（文字の 0.3 倍以内）かけらの右端の最大」で求める。はじめは文字 1 つ分まで近いものを同じ列にしていて、本文より 4pt 右にある表のセル（セルの余白）が本文と同じ列になり、セルの中の「情報セキュ｜リティ対策」がつながらなかった（E2E で見つけた）。狭くすると、実際の PDF でも箱の中の箇条書き・縦に 1 字ずつ並べた見出し（「義務教育」）がつながった
  - **部首の文字**: Chrome の印刷で作った PDF では、「日」「大」「人」「長」などが部首の文字（⽇ U+2F47・⻑ U+2ED1 など）になっていた（フォントの対応表で漢字と部首が同じ字形を指すため）。「日常」が「常」に、「延長」が「延」「長」に分かれたので、康熙部首は NFKC、CJK 部首補助は Unicode の `EquivalentUnifiedIdeograph.txt` から作った表で漢字に戻す。実際の PDF 3 つでは、部首の文字は 1 字（⾝）だけだった
  - 残った誤り（spec 3.6 の「既知の制約」）: 図の中の別々のラベルや表の数値が、行送りの間隔で縦に並ぶとつながる（「興味・関心キャリアの方向性」「4.9% 2.7%」）。文の途中の「・」で始まる行はつながない
- Content Script（`src/content/pdf.ts`）: `document.contentType` で PDF のタブを判定し、`analyze` に PDF の中身（base64）を返す。パネルが同じ URL の PDF を持っていれば（`pdfCachedUrl`）、読み直さずに `pdfCached` を返す（Q53）
- サイドパネル: pdf.js を動的に読み込み（別のチャンク 444KB）、取り出したテキストを文字の集計・検索（`pdf-search.ts`。パネルの中で行う）・解析 Worker に渡す。範囲は「すべて」だけにし、ハイライトと移動の UI を出さない。単語を選ぶと件数だけを出す（共起語は使える）。設定「PDF のヘッダー・フッター・ページ番号を含める」（既定 オフ）を足した
  - ファイルビューアー（Phase 18）への案内は、ビューアーができてから出す
- 依存とビルド: `pdfjs-dist` 6.5.438。pdf.js 6 では `isEvalSupported` がなくなり、`eval` を使わない（取り除いた）。Worker を `pdf/pdf.worker.min.mjs` に、日本語の CMap 65 ファイルを `pdf/cmaps/` にコピーする。`THIRD_PARTY_NOTICES.md` とライセンス表記のページに PDF.js・Adobe の CMap・`EquivalentUnifiedIdeograph.txt` を加えた
- E2E（`tests/e2e/pdf.spec.ts`、5 件）: フィクスチャーの PDF は、`tests/fixtures/pdf/*.html` を Chromium の印刷（`page.pdf()`）で作る（コミットしない）。ヘッドレスの Chromium でも PDF ビューアーが開き、Content Script が PDF を読めた。CI の Linux には日本語のフォント（fonts-noto-cjk）を入れているので、文字を取れる。パスワード付きの PDF と大きすぎる PDF は、テストのサーバーが作る。確かめたこと: 元の HTML と総文字数が同じ、行をまたぐ語（コミュニケーション）とセルの中の語（セキュリティ）・部首の文字（日常）、範囲・漢字分類の注記・件数だけの選択・共起語・検索、ヘッダー・フッター（3 ページ・6 行）と設定の切り替え（PDF を読み直さないことをサーバーへの要求の数で確かめる。ルビの設定の変更も読み直さない。「再分析」は読み直す）、文字のない PDF・パスワード付き・31MB の PDF の表示、PDF から Web ページに移ると範囲が「本文」に戻ること
- 性能（spec 20 章の「性能の計測（2.1.0 の PDF）」）: 100 ページの PDF で、パネルを開いてから 1 秒前後。29MB の PDF（base64 で約 39MB）も 1 つのメッセージで届いた（受け渡し 277 ms）。上限の 30MB は変えない
- パッケージ: 2.1.0 の zip は 17.59MB（2.0.0 から 0.9MB 増えた）
- 2026-12-11: 65a253e でコミットし、CI が通った（Linux の E2E でも、印刷した PDF から日本語の文字を取り出せた）
- **2.1.0 はストアに出さない**（2026-12-11 に決定）: 1.1.1 から 2.0.0 まで 9 日で 4 回公開していて、2.0.0 は公開したばかり。PDF はパネルで数えられるがハイライトと移動ができないので、ファイルビューアー（Phase 18）と「ビューアーで開く」（Phase 19）まで入れてから出す。そのときは 2.2.0 にして 2.1.0 を飛ばす（1.1.2・1.2.1 と同じ）。途中で PDF だけ先に出すことになれば 2.1.0 のまま出す。2.0.0 に急ぎの修正が要るときは、`v2.0.0` のタグから枝を作って 2.0.1 を出すか、そのときの main を出すかを決める。ストアからリンクしている PRIVACY.md（main）には PDF のことが先に載るが、公開中の版より説明が多いだけなので、そのままにする
- テスト: 単体テスト 388 件、E2E 147 件がすべて通った（ほかに性能の計測とストアの画像の 10 件は、通常は飛ばす）。zip は 2026-12-11 に作った
- **file:// の PDF**（2026-12-11、実際の Chrome で見つけた）: Content Script の `XMLHttpRequest` で読む作りだったが、「PDF を読み込めませんでした。」になった。Content Script の要求はページの出どころ（`file://` の、ほかと共有しない出どころ）になり、同じファイルでも `fetch`・`XMLHttpRequest` が失敗する（Playwright で確かめた。拡張機能のページと Service Worker からは、ホストの権限があれば読める）。Content Script は `pdfLocal` を返し、パネルが読むようにした（`src/shared/pdf-fetch.ts`）。公開用のビルドではパネルに `file://` のホストの権限がないので、読めないときは任意の権限 `file:///*` を頼むボタンを出す（実際の Chrome では、アイコンのクリックの `activeTab` だけで読め、ボタンは出なかった）。E2E に file:// の PDF のテストを足した（E2E のビルドは全サイトの権限があるので、ボタンの経路は手で確かめる）
- **実際の Chrome での確認**（2026-12-11。E2E は全サイトの権限を付けたビルドで、アイコンのクリックの `activeTab` を通らないため、公開用のビルドを読み込んで手で確かめた）: Web 上の PDF と、パソコンの中の PDF（`file://`。「ファイルの URL へのアクセスを許可する」をオン。日本語と空白を含むファイル名）のタブで、アイコンを押して分析できた

### Phase 18: ファイルビューアー（Web アプリ）
ファイルを普通の Web ページとして表示する Web アプリを作り、GitHub Pages に置く。mojilytics は変えない。利用者はビューアーでファイルを開き、いつもどおりアイコンを押して分析する。手順 2 までは Phase 17 と並べて進められる（PDF の表示は Phase 17 の手順 2 の `pdf-text.ts` を待つ）。

| 項目 | 決定 | 理由 |
|------|------|------|
| 置き場所 | `viewer/`（`index.html`・`vite.config.ts`・`main.tsx`・`App.tsx`、`loaders/` に形式ごとの読み込み、`style.css`）。WXT とは別の Vite の設定でビルドし、拡張機能のパッケージには入れない。UI は拡張機能と同じ Preact | 共通の方針の「リポジトリ」 |
| 公開先 | GitHub Pages（`https://kergee3.github.io/jtp-mojilytics/`）。main への push で GitHub Actions（`.github/workflows/pages.yml`）がビルドして置く | リポジトリは公開なので無料で置ける。サーバーの処理は要らない |
| 開き方 | (1) ドラッグアンドドロップ、(2) ファイルの選択、(3) URL の入力。URL は `fetch` で読めるとき（CORS を許すサーバー）だけ開き、読めなければ「ダウンロードしてドロップしてください」と案内する。パスの入力欄は作らない | ブラウザーは Web ページにパスでファイルを読ませない。中継のサーバーは置かない |
| 形式 | テキスト（`.txt` など）・Markdown（`.md`）・PDF | Chrome で分析できないもののうち、多いもの。DOCX・EPUB は後で検討する |
| 文字コード | BOM を見て、なければ UTF-8（`TextDecoder` の `fatal: true`）で読み、失敗したら Shift_JIS・EUC-JP を試す。表示の上で手動でも選べる | パソコンの中の Shift_JIS のファイルを、Chrome は取り違えることがある |
| Markdown | 整形して表示する。HTML は DOMPurify で無害化する。元の文字のままの表示にも切り替えられる | `#`・`*`・リンクの URL などの記号を数えないため。ファイルの中の HTML でスクリプトを動かさない |
| PDF | 「テキスト表示」にする。`pdf-text.ts` でつなぎ直したテキストを、ページごとの区切りを付けて表示する。ヘッダー・フッターは本文とは別の要素に置く。ページの見た目どおりの表示（pdf.js の `PDFViewer`）は作らない | pdf.js の見た目どおりの表示は、見えているページの近くにしか文字の層を作らないので、mojilytics が一部のページしか数えない。文字の層は見た目の行で切れているので、語が切れる。テキスト表示なら全ページが DOM に入り、パネルの数（Phase 17）とも合う |
| 分析 | mojilytics の Content Script が、今の Web ページと同じく分析する。ビューアーは本文を `<main>` に置き、ファイル名を `<title>` にする | 拡張機能を変えずに、ハイライト・◀ ▶・選択部分の分析・異体字のポップアップが使える |
| 別のファイルを開いたとき | 表示を置き換える。mojilytics は今の仕組みで「ページが変更されました」と知らせる | |
| 端末の中で処理する | ファイルはサーバーに送らない。アクセス解析・外部のフォントや CDN を使わない（pdf.js の Worker・CMap もビューアーと同じ出どころに置く） | mojilytics のプライバシーポリシーと同じ約束にする |
| 依存 | `pdfjs-dist`（Phase 17 と同じ版）、Markdown の整形の部品、DOMPurify | |

**決めること**（2026-12-11 に決めた）
- ビューアーの名前と見た目 → 「mojilytics ビューアー」。拡張機能と同じアイコンと色を使い、mojilytics の一部と分かるようにする
- Markdown の整形の部品 → marked（MIT）。HTML は DOMPurify（Apache-2.0 と MPL-2.0 の選択）で無害化する
- PDF のヘッダー・フッターの置き方 → 本文（`<main>`）の外に置く。mojilytics の「本文」では数えず、「すべて」では数える（Phase 17 のパネルの既定と同じく、本文の数はヘッダー・フッターを含まない）
- 大きなファイルの上限 → 設けない（手順 8 の計測で決めた。viewer-spec 5 章）
- spec の置き場所 → `docs/viewer-spec.md` に分ける（拡張機能の spec.md とは別のものとして公開・更新するため）

**手順**
1. 雛形: `viewer/` と、package.json の `viewer:dev`・`viewer:build`、tsconfig、Pages のワークフロー。ドロップしたテキストを表示し、mojilytics で分析できることを確かめて、Pages に置く。2 章のディレクトリ構成に `viewer/` を加える
2. テキスト: 文字コードの判定と手動の切り替え。単体テスト（UTF-8・BOM 付き・Shift_JIS・EUC-JP）
3. spec: ビューアーの仕様（開き方・形式・文字コード・Markdown・PDF のテキスト表示・プライバシー）と、上の「決めること」の決定
4. Markdown: 整形・無害化・元の文字のままの表示
5. PDF: `pdf-text.ts` を使ったテキスト表示、Worker と日本語の CMap をビューアーのファイルにコピーする、読み込みの進み具合、文字のない PDF・パスワード付きの PDF の表示
6. URL の入力: CORS を許すサーバーから読む、読めないときの案内
7. テスト: E2E（`tests/e2e/viewer/`）。テスト用のサーバーがビルドしたビューアーを返し、ファイルを選んで開いた後、今の `openPanel` で分析・ハイライト・◀ ▶ を確かめる。CI でビューアーのビルドと E2E を動かす
8. 性能: 数百ページの PDF のテキスト表示の時間と、mojilytics の抽出の時間を測る
9. 文書と公開: README（ビューアーの節）・PRIVACY（ビューアーの節。ファイルを送らないこと）、ビューアーのライセンス表記のページ（pdf.js・CMap・Markdown の部品・DOMPurify・Preact）

**完了条件**: Pages のビューアーで、テキスト（UTF-8・Shift_JIS）・Markdown・PDF をドロップして開くと表示され、mojilytics の 5 つのタブとハイライト・◀ ▶ の移動・選択部分の分析が使え、CI が通る。

#### 結果（2026-12-11）
- 仕様書: [viewer-spec.md](viewer-spec.md)（v0.1）。上の「決めること」の決定を 8 章に記録した
- 手順 1（雛形）: `viewer/`（Vite 8 の設定、`index.html` の CSP、ツールバー、ウィンドウ全体へのドロップ）、`npm run viewer:dev`・`viewer:build`（出力は `.output/viewer`）、`.github/workflows/pages.yml`。ツールバーなどには `data-mojilytics-ui` を付け、mojilytics の「すべて」でもファイルの文字だけを数える。E2E のテスト用サーバーが `/viewer/` でビルドを返し、`npm run test:e2e` がビューアーもビルドする。Pages は 2026-12-11 に gh で有効にした（Source は GitHub Actions）。最初の公開は、このワークフローを main に push したとき
- 手順 2（テキスト）: `viewer/loaders/text.ts` の文字コードの判定（BOM → 厳密な UTF-8 → Shift_JIS・EUC-JP の日本語らしさで選ぶ）と、ツールバーでの手動の切り替え・読めない文字の警告。単体テスト 5 件（`tests/unit/viewer-text.test.ts`）、E2E 3 件（`tests/e2e/viewer/text.spec.ts`: Shift_JIS のファイルを選んで自動判定し、mojilytics で本文 15 文字・検索のハイライト・単語を確かめる。文字コードの切り替えと警告。ドロップ）
- 手順 4（Markdown）: `viewer/loaders/markdown.ts`。marked 18.4.1（MIT）と DOMPurify 3.5.1（MPL-2.0 か Apache-2.0）を dependencies に足した（拡張機能のパッケージには入らない。ビューアーの JS は 18KB から 109KB、gzip で 39KB）。日本語の文字どうしの間のソフト改行を取り除き（`pdf-text.ts` の `JA` を export した）、外部・相対パスの画像は「［画像: …］」（数えない）にする。単体テスト 5 件（`tests/unit/viewer-markdown.test.ts`）、E2E 2 件（`tests/e2e/viewer/markdown.spec.ts`: 整形・無害化・改行・コード・「元の文字」、mojilytics で語がつながり記号を数えないこと、切り替えの後の再分析）
- 手順 5（PDF）: `viewer/loaders/pdf.ts`。pdf.js での取り出しを `entrypoints/sidepanel/pdf-reader.ts` から `src/shared/pdf-read.ts` に移して共有し（Worker と CMap の URL を引数で渡す。パネルの `pdf-reader.ts` は `chrome.runtime.getURL` を渡すだけにした）、Worker と日本語の CMap の一覧を `scripts/pdfjs-assets.ts` にして `wxt.config.ts` と `viewer/vite.config.ts` で共有した。`buildPdfText` がページごとのヘッダー・フッターの行（`headerFooter`）も返すようにした。mojilytics の本文は `<main>` ではなく文章の重みで決まる（spec 3.5）ので、ヘッダー・フッターはページの中ではなく `<main>` の後ろの欄にまとめた。E2E 4 件（`tests/e2e/viewer/pdf.spec.ts`: 「本文」の数がパネルの PDF の分析と同じで、「すべて」はヘッダー・フッターの 39 字を足した数。出現の ◀ ▶ とハイライト、検索、文字のない PDF・パスワード付きの PDF、拡張子が違う PDF）。テスト用の PDF に、本文の長い `long-header-footer` を足した（`header-footer` は本文が 200 字未満で、mojilytics が本文を見つけられない）
- 手順 6（URL）: `viewer/loaders/url.ts`。ツールバーの入力欄から `fetch`（Cookie は送らない）で読み、形式は拡張子・`Content-Type`・中身で決める。CORS で断られたときは、ダウンロードしてドロップする案内を出し、表示中のファイルは残す。Web ページ（`text/html`）は、そのページを mojilytics で分析するよう案内する。手元で動かすために CSP の `connect-src` に `http:` を足した。テスト用サーバーは `?cors=1` で CORS を許すヘッダーを付け、`.md`・`.txt` を `text/markdown`・`text/plain` で返す（`tests/fixtures/files/`）。単体テスト 2 件（`tests/unit/viewer-url.test.ts`）、E2E 2 件（`tests/e2e/viewer/url.spec.ts`）。手元のビルドで、GitHub の raw ファイルの README.md は開け、文部科学省のトップ（CORS を許さない）は案内が出ることを確かめた
- 手順 8（性能）: `tests/e2e/viewer/perf.spec.ts`（`PERF=1` のときだけ動く。拡張機能の計測の部品は `tests/e2e/perf-helpers.ts` に分けた）。PDF 1,000 ページ（約 141 万字）は表示まで 2.7 秒、mojilytics のパネルは 0.9 秒。テキスト 300 万字は表示まで 1.8 秒、パネルは 1.0 秒。100MB の PDF でもビューアーのメモリーは 4MB（中身を写さずに pdf.js の Worker に移すようにした）。結果から、ファイルの大きさの上限は設けないことにした（viewer-spec 5 章・V-Q7）。最初の計測で 29MB の PDF のメモリーが 418MB と出たのは、Playwright の `setInputFiles` に中身を渡すと base64 の文字列でページに送るためで、一時ファイルを選ぶ形に直した
- 手順 9（文書）: README に「mojilytics ビューアー」の節、PRIVACY に「ファイルビューアー」の節（ファイルを送らない・保存しない、URL の読み込みは直接で Cookie を送らない、外部と通信しない、GitHub Pages のアクセスの記録は GitHub が扱う）を足した。ライセンス表記は `viewer/NOTICES.md` と各ライセンスの全文から、ビルドのときにビューアーの `licenses.html` を作る（`scripts/licenses-page.ts` に題名と目次の文言を渡せるようにし、pdf.js と CMap のライセンスの読み込みを `scripts/pdfjs-assets.ts` で拡張機能と共有した）。ビューアーの下にフッター（ライセンス表記・プライバシーポリシー・ストア・GitHub）を置いた。THIRD_PARTY_NOTICES.md からは `viewer/NOTICES.md` を指す
- 公開と確認: 94e44cc（手順 1〜5）と ca7e7cb（手順 6・8・9）を main に push し、Pages への公開と CI が通った。単体テスト 400 件、E2E 160 件（計測の 20 件は `PERF=1` のときだけ）
- **実際の Chrome での確認**（2026-12-11）: Pages のビューアーにテキスト・Markdown・PDF を開き、拡張機能を入れた普段の Chrome でアイコンを押して分析できた。これで完了条件を満たした

### Phase 19: ビューアーとのつなぎ込み（2.2.0）
Chrome で開いた PDF を、パネルのボタンからビューアーで開き直せるようにする。PDF の中身は Phase 17 で元のタブの Content Script が読んだものを渡すので、ログインが要るサイトの PDF も開ける。

| 項目 | 決定 | 理由 |
|------|------|------|
| 開き方 | Phase 17 の PDF のパネルに「ビューアーで開く」を出す。押すとビューアーのタブを開き、PDF の中身を渡す。Chrome の PDF ビューアーで開いた PDF を、自動でビューアーに開き直すことはしない | 利用者が選んだときだけ開き直す（2026-12-11 に決定） |
| 受け渡し | Content Script を通して渡す。パネルはビューアーのタブに、分析と同じく Content Script を注入して port でつなぎ、PDF の中身を送る。Content Script はそれを `window.postMessage`（相手の出どころを指定する）でビューアーのページに渡す。`externally_connectable` は使わない | ビューアーは拡張機能の ID を知らなくてよいので、開発版・ストア版・フォークのどれでもそのまま動き、manifest の `key` も URL での ID の受け渡しも要らない。manifest にビューアーの出どころを書かないので、ビューアーを足しても拡張機能の manifest は変わらない。ビューアーが URL を読み直さないので CORS に当たらない |
| ビューアーの登録 | 拡張機能に、使えるビューアーの一覧（`src/bridge/viewers.ts`。名前・URL・扱える形式・受け渡しの版）を置く。最初は「mojilytics ビューアー」だけ。2 つ以上になったら、設定でどれを使うかを選べるようにする | 将来、別のビューアーを足して選べるようにする（2026-12-11 の方針）。形式ごとに使えるビューアーを絞れる |
| ビューアーであることの確かめ | ビューアーは `<meta name="mojilytics-viewer" content="受け渡しの版">` を持つ。Content Script は、ページがこれを持ち、URL が一覧のビューアーと合うときだけ渡す | 同じ出どころ（`kergee3.github.io`）の別のページに渡さない。版が合わないときは渡さずに知らせる |
| メッセージの型 | `src/bridge/` に置き、拡張機能とビューアーの両方が使う。型に版を付け、合わないときはどちらにも分かるように知らせる | Pages のビューアーとストアの拡張機能は、更新の時期がずれる |
| 取り違えの防止 | 開くときの URL に一度だけ使う番号を付け（`#handoff=…`）、受け渡しのメッセージにも同じ番号を入れる。ビューアーは受け取ったら URL から番号を消す。番号があるのに届かない（拡張機能がない・再読み込みした）ときは、パネルからもう一度開くよう案内する | |
| 新しいタブの分析 | ボタンで開いたタブは `activeTab` の対象にならないので、ボタンを押したときに、ビューアーの出どころだけを `optional_host_permissions`（今の `<all_urls>` の一部）で求める（初めての 1 回だけ）。受け渡しの注入も同じ権限で動く | 宣言済みの任意の権限なので、更新のときに利用者の承認は要らない。ホストの権限はパスで絞れず、`kergee3.github.io` 全体になる |

**決めること**（2026-12-11 に決めた）
- Chrome の PDF ビューアーで開いたときに、自動でビューアーに開き直すか → しない。Phase 17 の分析を出し、ボタンで開き直す
- 開発版の拡張機能（ID がストアのものと違う）とビューアーのつなぎ方 → ID を使わない。Content Script を通して渡す（上の「受け渡し」）。将来、別のビューアーを足して選べるようにすることを考えて決めた（manifest の `key` で ID を固定する案は、ストア版と開発版を同時に入れられず、ビューアーごとに `externally_connectable` を書き足す必要もある）
- ビューアーが受け取る PDF を取り違えない仕組み → 一度だけ使う番号（上の「取り違えの防止」）
- 上の 3 つは spec の Q54〜Q56 と viewer-spec の V-Q8 に記録した（手順 2）

**手順**
1. 試作: パネルからビューアーのタブに 30MB の PDF を渡せること（パネル → Content Script は port で base64、Content Script → ページは `postMessage` で `ArrayBuffer` を移す）、権限を求めてからタブを開く流れ（`permissions.request` はボタンを押した処理の中で呼ぶ）、新しいタブで分析できること
2. spec: つなぎ込みの節と、上の「決めること」の決定
3. `src/bridge/` のメッセージの型とビューアーの一覧（E2E では、テスト用のサーバーのビューアーを一覧に加える）
4. サイドパネル: 「ビューアーで開く」、ビューアーの出どころの権限、タブを開いて中身を渡す
5. ビューアー: 拡張機能から受け取って表示する。拡張機能がない・版が合わないときの表示
6. テスト: E2E で、PDF のフィクスチャーを開き、「ビューアーで開く」から分析とハイライトまで
7. 文書と公開: README・PRIVACY（ビューアーに渡すこと）・掲載情報（説明文・2.2.0 の変更点・審査のテスト手順）、2.2.0 の zip

**完了条件**: Web 上の PDF（ログインが要るものを含む）を Chrome で開き、パネルの「ビューアーで開く」でビューアーに表示され、mojilytics の 5 つのタブとハイライト・移動が使え、CI が通り、2.2.0 の zip と掲載情報がそろう。

#### 結果（2026-12-11）
- 手順 1（試作）: 使い捨ての E2E（コミットしていない）で、拡張機能のページから、ビューアーのタブに注入した Content Script へ port で base64 を送り、Content Script が `window.postMessage` で `ArrayBuffer` を移してビューアーのページに渡した。ビューアーはそれを開いて表示し、そのタブをパネルで分析できた
  - 29MB の PDF（base64 で約 40MB）: base64 にする 101 ms、port での受け渡し 387 ms、Content Script での戻し 523 ms、ページへの `postMessage` は 1 ms 未満（写さずに移り、Content Script の側は空になる）。合わせて約 1 秒。14 ページの PDF（110KB）は合わせて 10 ms 未満
  - ページが受け取るメッセージの `e.origin` はページの出どころで、`e.source` はページの `window`（Content Script からの `postMessage` は、ページの中のスクリプトからのものと見分けられない。ビューアーの中で動くのは自分のスクリプトだけ（CSP）なので、番号の確かめで足りる）
  - パネルはウィンドウに対して開く（`sidePanel.open({ windowId })`）ので、ボタンで開いた新しいタブに切り替わると、パネルはそのタブを分析しにいく（`tabs.onActivated`）。分析より先に受け渡しを済ませ、ビューアーが表示し終えてから分析する（先に分析すると、ようこその画面を数えた後に「ページが変更されました」になる）
  - パネルは、取り出したテキストだけを持ち、PDF の中身は持っていない（pdf.js に渡した `ArrayBuffer` は Worker に移る）。「ビューアーで開く」のために、表示中の PDF の base64 の文字列（届いたメッセージのもの。最大約 40MB）を残す。パソコンの中の PDF（パネルが読む）は、pdf.js に渡す前に base64 にしておく
  - 権限を求める画面（`permissions.request`）は自動のテストでは押せないので、手順 4 のボタンを作ってから実際の Chrome で確かめる。manifest は変えない（`<all_urls>` の任意の権限はすでにある）ので、更新のときの承認の心配はない
- 手順 2（spec）: spec.md を v2.2 にし、3.7「ビューアーで開く」（流れ・渡すもの・確かめること・受け渡しの約束・ビューアーの一覧・エラーの表示）を書き、1 章（F19）・2 章（ビューアーの一覧・権限）・18.1（ボタン）・19.1（`handoff`・`handoffResult`）・20 章（PDF の中身を持つ・プライバシー）・22 章を直した。決めたことは Q54（自動で開き直さない）・Q55（Content Script を通して渡す）・Q56（ビューアーの一覧と受け渡しの約束）、採らなかった案に `externally_connectable`・テキストを渡す案・元のタブで読み直す案を記録した。viewer-spec.md を v0.2 にし、4.5「mojilytics から受け取る」（V6）・7 章・V-Q8 を足した。テスト用のサーバーのポートが毎回変わるので、開発と E2E のビルドだけ `chrome.storage.local` の `viewerUrlOverride` でビューアーの URL を差し替えられるようにする
- 手順 3（型と一覧）: `src/bridge/handoff.ts`（受け渡しの版 `HANDOFF_PROTOCOLS`・ビューアーの印 `mojilytics-viewer`・`#handoff=` の番号・ページとのメッセージの型と形の確かめ・渡すファイル名）と `src/bridge/viewers.ts`（ビューアーの一覧・形式と版で選ぶ `viewersFor`・タブの URL の確かめ・求めるホストの権限・URL の差し替えのキー `viewerUrlOverride`）。拡張機能の API に依存しないので、ビューアーのビルドにも入る。パネルと Content Script のメッセージに `handoff`・`handoffResult` を足した（`src/shared/messages.ts`）。受け渡しの版は、パネルではなく Content Script がビューアーの印を見て選ぶ（spec 19.1 を合わせた）。単体テスト 8 件（`tests/unit/bridge.test.ts`）
- 手順 4（パネル）: PDF の注記に「ビューアーで開くと使えます。」と「ビューアーで開く」ボタンを足した。押すと、ビューアーの出どころの権限を求め（`await` より前）、元のタブの右隣に `#handoff=番号` を付けたビューアーを開く。パネルは開いたタブを番号で見分け（読み込み中は `pendingUrl`）、読み込みが終わるのを待って Content Script に `handoff` を送り、`handoffResult` が `shown` なら分析する。Content Script（`src/content/handoff.ts`）は印と番号と版を確かめて `postMessage` で渡し、ビューアーの返事を最大 60 秒待つ。パネルは PDF の中身を base64 で持つようにした（パソコンの中の PDF は pdf.js に渡す前に変換する）。base64 の変換を `src/shared/base64.ts` にまとめた。タブに固定したパネル（E2E）は、開いたタブに対象を移す（`retargetFixedTab`）。仮の E2E（ビューアーの印と受け取りをテストで足したもの。コミットしていない）で、渡したビューアーのタブの「本文」の数が PDF のパネルの数（253）と同じこと、印のないページには渡さず「ビューアーを開けませんでした」と出ることを確かめた。E2E 全体（162 件）が通った。権限を求める画面は、手順 5 のビューアーを Pages に置いてから実際の Chrome で確かめる
- 手順 5（ビューアー）: `index.html` に印 `<meta name="mojilytics-viewer" content="1">` を置き、`viewer/loaders/handoff.ts` と `App.tsx` で受け取るようにした。URL に `#handoff=番号` があれば「mojilytics から PDF を受け取っています…」と出して待ち、番号の合うものが届いたら URL から番号を消して、ファイルを選んだときと同じ `open()` で開き（`open()` が開いた結果を返すようにした）、描き終えてから返事をする。開けなかったとき・扱えない版のときは理由を返す。30 秒届かなければ案内を出し、待っている間にほかのファイルを開いたら待つのをやめる。印の版と `HANDOFF_PROTOCOLS` が同じことを単体テストに足した（9 件）。仮の E2E（コミットしていない）で、本物のビューアーが受け取って表示し、パネルの「本文」の数が PDF のパネルと同じこと、届かないときの案内（時計を進めて確かめた）、待っている間にファイルを選んだときを確かめた。ビューアーと PDF の既存の E2E（18 件）も通った
- 手順 6（テスト）: `tests/e2e/viewer/handoff.spec.ts`（5 件）。ビューアーの URL は `viewerUrlOverride` でテスト用サーバーのビューアーに差し替える。(1) Web 上の PDF をボタンでビューアーに渡し、元のタブの右隣に開くこと・URL の番号が消えること・パネルの「本文」の数が PDF のパネルと同じで「ページが変更されました」が出ないこと・単語の出現のハイライトと ◀ ▶、(2) パソコンの中の PDF（パネルが読んで base64 にしたもの）も渡せて、検索のハイライトが付くこと、(3) Web ページのパネルにはボタンがないこと、印のないページ・版の合わないビューアー（`tests/fixtures/handoff/old-viewer.html`）・開けなかったと返すビューアー（`failing-viewer.html`）では理由を出し、開いたタブは閉じないこと、(4) ビューアーで番号があるのに届かないときの案内（時計を進める）、(5) 番号の違うものを受け取らないこと・待っている間にファイルを選んだら待つのをやめること。E2E 全体は 165 件が通った（計測の 20 件は `PERF=1` のときだけ）。Content Script がビューアーの返事を待つ 60 秒の時間切れは、テストに時間がかかるので E2E では確かめていない
- 公開と実際の Chrome での確認（2026-12-11）: 8e80e5e（手順 1〜6）を main に push し、Pages への公開と CI が通った（公開中のビューアーに印の meta が入った）。公開用のビルド（`.output/chrome-mv3`）を読み込んだ普段の Chrome で、Web 上の PDF のパネルの「ビューアーで開く」を押すと、kergee3.github.io の権限を求める画面が出て、許可するとビューアーが右隣に開いて分析され、ハイライトと移動が使えた
- 手順 7（文書と公開の準備）: 版を 2.2.0 にした（`package.json`・`package-lock.json`）。README（PDF の「ビューアーで開く」、ビューアーの節に mojilytics から受け取ること、2.1.0 を公開していないこと）、PRIVACY（PDF をビューアーのタブに渡すこと、任意の権限 `https://kergee3.github.io/*` の使いみち、ビューアーが受け取るもの）、掲載情報（2.1.0 を 2.2.0 にまとめたこと、説明文の PDF とビューアーの節、2.2.0 の変更点、任意のホストの権限の理由、プライバシー、審査のテスト手順に「ビューアーで開く」を加えて 496 文字）を直した。spec の版の歴史に、2.1.0 を公開せず 2.2.0 に含めたことを書いた。ストアの画像は撮り直していない。2.2.0 の zip は 17.59MB（2.0.0 から 0.9MB 増えた。ビューアーは拡張機能に入らない）。manifest の権限は 2.0.0 と同じ（`host_permissions`・`externally_connectable` はない）で、公開用のビルドには `viewerUrlOverride` を読む処理が入らないことを確かめた
- 2.2.0 の提出前の修正（2026-12-12）: 学習指導要領の PDF（文部科学省、337 ページ）をビューアーで Chrome の PDF ビューアーと比べ、2 つの問題が見つかった。spec 3.6 の「読む順」「読めないフォント」
  - **見出しの位置**: この PDF はフォントごとにまとめて描いていて、本文（11pt）の後に章の見出し（13pt）、最後に題名（20pt）を描く。8 ページでは「第二章　義務教育」「第四章　小学校」「学校教育法（抄）」がページの最後になっていた。かけらを、横に重なってはっきり下にあるかけらの前に入れるようにした。はじめはかけらを 1 つずつ動かしていたが、表の下の「備考」を先に描いた表のページでは、表の一部だけが注記の前に移って元より悪くなり、日本学術会議の見解の名簿のページでは、見分けられなかったページ番号（ii）を先に描いていたため、名簿の右の列だけが動いて左の列と入れ替わった。入れる所がはっきりしないとき・正しい前後が入れ替わるときは、ページを描いた順のままにした
  - **文字化け**: 題名の右の「昭和二十二年三月三十一日法律第二十六号…」のフォント（Zen Old Mincho の CFF のサブセット、Identity）に ToUnicode がなく、pdf.js も MuPDF も字の番号を文字にしていた（U+0749 など）。同じ書体の TrueType のサブセットの ToUnicode と番号が同じで、借りれば字は分かるが、字を描く順がでたらめで文にならず、pdf.js の公開の API ではほかのフォントの対応表も読めない。読めないフォントを見分けて除くことにした
  - 確かめたこと: 学習指導要領の PDF では、変わったのは見出し・題名が本文の前に移ったページ（目次の逆順も直った）と、化けた字（148 字）を除いたページだけで、表のページは元のまま。ほかの実際の PDF 3 つ（デジタル庁の教育 DX ロードマップの概要・日本学術会議の見解 2 つ）では、題名と説明が一覧の前に来たページ、図の題名が図の位置に来たページだけが変わった。組み立ての時間は 337 ページで 60 ms から約 120 ms になった。単体テストに 6 件足した（31 件）
- 2.2.0 の提出前の追加（2026-12-12）: **PDF の表を表の形にする**。学習指導要領の別表（授業時数）が、ビューアーで「国」「語会数科活楽図画工作家」「306」のようなばらばらの行になっていた（表を列ごと・字ごとに描くため）。パネルでも分析するよう決めた（パネルとビューアーで同じテキストにし、単語の分析も揃える）。spec 3.6 の「表」、viewer-spec 4.4
  - やり方: pdf.js の描画命令（`getOperatorList`）から縦横の罫線を集め（`src/shared/pdf-read.ts`）、交わる線のまとまりごとに格子を組み、線のないマスをまとめて結合セルにし、断片をセルに振り分ける（`src/core/pdf-table.ts`）。表は 1 つのかけらとして読む順に入れ、テキストではセルを 1 行ずつにし、ビューアーは `<table>` で描く
  - 試作で、本文を囲む枠・見出しの飾り線（学習指導要領で 246 個）、棒グラフ・工程表・構成図（デジタル庁の資料）も罫線のまとまりとして見つかったので、文字の入ったセルの数と広がり・空のセルの割合・結合の多さで外した。残ったのは、学習指導要領 6・デジタル庁 2・日本学術会議 7 で、横向きのページ（学習指導要領の 194 ページ。文字を 90° 回して描く）の 3 つ以外はすべて本物の表。横向きのページは行と列が入れ替わり、題名がセルに入ったので、回した文字のある表は外した
  - Chrome の印刷で作った PDF は、ページ全体を切り抜く四角（描かない `endPath`）を最初に置く。はじめはこれも線にしていて、表が本文ごと 1 つのセルになった。描く命令（stroke・fill）の形だけを使う
  - 時間: 読み込み（取り出し）は、学習指導要領（337 ページ）で 2.8 秒から 4.3 秒、日本学術会議の見解（49 ページ）で 0.76 秒から 1.09 秒、写真の多いパンフレット 2 つで 0.38 秒から 0.73 秒・0.28 秒から 1.07 秒（描画の命令を作るときに画像も読むため）。組み立ては 337 ページで約 150 ms。表を探すページを前もって絞る案は、パンフレットでは文字の箱が横に並ぶので効かず、採らなかった
  - テスト: 単体テストに 4 件（表の形・結合セル・またぐ断片とセルの中の行・表にしないもの）、E2E に 1 件（`tests/fixtures/pdf/table.html` を印刷した PDF を、パネルで分析し、ビューアーで表の形と同じ数を確かめる）
- 2.2.0 の提出前の修正（2026-12-12）: **目次の行をつながない**。学習 e ポータル標準モデルの PDF（ICT CONNECT 21、158 ページ）の目次で、「4. 概要 ……… 17」と次の「4.1 本モデルの位置づけ ……… 17」が 1 行につながっていた。目次の行は点線で右端まで詰まっているので、右端まで詰まった行（本文の折り返し）に見える。次の行が「1.」「2.」なら箇条書きの番号とみなしてつながないが、「4.1」「Ⅰ.」は番号とみなさないのでつながっていた。点線（4 つ以上）と頁番号で終わる行は、次の行とつながないようにした（spec 3.6 の 6）。学習指導要領・日本学術会議の見解 2 つの目次も同じくつながっていて、直った。ほかの行は変わらなかった。この PDF では表を 82 個見分け、見た限りすべて本物の表（改訂履歴・組織の一覧・利用者の区分など）だった。単体テストに 1 件足した（36 件）
- 2.2.0 の提出前の追加（2026-12-13）: **PDF の図をビューアーに表示する**。学習 e ポータル標準モデルの PDF の「図 1-1 各システムの連携概要」が、ビューアーでは図の題だけになっていた。図はページに貼られた 1 枚の画像で、図の中の文字も画像の一部なので、文字の取り出しでは何も出ない。表の罫線のために取っている描画の命令（`getOperatorList`）から画像の置き場所も集め（読み込みの時間は変わらない）、`src/core/pdf-figure.ts` で図にする（背景を外し、接する画像をまとめ、小さな画像と多くのページの同じ位置の画像を外す）。図は本文の並び（`blocks`）にだけ入れ、テキストには足さないので、パネルとビューアーの数は変わらない。ビューアーは PDF を開いたままにし、図が画面に入る少し前に、その部分だけを pdf.js で描いて `<img>` にする（`viewer/PdfFigure.tsx`。1 つ 0.1〜0.2 秒）。日本学術会議の見解の図 8 つは JPEG 2000 の画像で、真っ白になったので、ビューアーにだけ pdf.js の画像の復号の WebAssembly（`openjpeg.wasm`・`jbig2.wasm`、約 320KB）を置いた（ライセンス表記に OpenJPEG と PDFium の JBIG2 の復号を足した）。復号は Worker の中なので、ページの CSP は変えていない。JPEG 2000 の画像の多い PDF は、読み込みが少し延びる（その見解で 0.85 秒 → 1.3 秒。ヘッドレスの Chromium）。実際の PDF の図: 学習 e ポータル標準モデル 7、日本学術会議の見解 9・6、広島県の観光資料 31、復興の取組事例 4（24 枚の帯を 4 つにまとめた）、デジタル庁の資料 3（アイコンの集まりとロゴ）、学習指導要領 0。図を入れても、どの PDF のテキストも 1 字も変わらなかった。図形（線・塗り）で描いた図は見分けない（その PDF の塗りの多いページは表のセルの色付けで、表と分けられない）。単体テストに 4 件（置く所・まとめと外すもの・ロゴ・表との順）、E2E に 1 件（`tests/fixtures/pdf/figure.html` を印刷した PDF で、図が本文の間に出て、図の部分だけを描き、アイコンは描かず、数がパネルと同じ）
- 2.2.0 の提出前の追加（2026-12-13）: **PDF の書体をビューアーに反映する**。太字・斜体・下線・字の大きさと、明朝・ゴシック・等幅の別を、語ごとに反映する（字の形は使わず、端末のフォントで描く。色は、色の付いた帯の上の白い字が見えなくなるので入れない）。pdf.js の既定ではフォントの名前が返らず、太字・斜体も分からなかった。`fontExtraProperties` を付けると PostScript の名前（`Meiryo-Bold`・`HiraKakuPro-W6`・`MS-Mincho` など）が返り、読み込みの時間は変わらなかった（学習 e ポータル標準モデル 2.20 秒 → 2.21 秒、学習指導要領 4.27 秒 → 4.34 秒。測るたびのばらつきの範囲）。名前で分からない太字（文字を縁取りした Word の明朝の太字。日本学術会議の見解の表の見出し 166 字）は、描画の命令の文字の並びと突き合わせて見つける。下線は、ゆるい条件では表のセルの下の罫線ばかり拾った（学習指導要領で 350 字）ので、線の両端が字の範囲の中にあり、縦の線に接しないものに絞った（手元の PDF には本物の下線がほとんどなく、音楽の記号の線を 2 字拾う）。書体は `src/core/pdf-style.ts` で付け、`pdf-text.ts` がかけら・後始末・つなぎ直し・セルの行で字ごとに引き継ぐ。後始末は同じ正規表現で同じ所を置き換えるので、8 つの PDF すべてで、テキスト・行・セルは書体を付けないときと 1 字も変わらなかった（組み立ての時間は 1.5 倍ほど。学習指導要領で 0.15 秒 → 0.22 秒）。書体はビューアーのときだけ付け、拡張機能のパネルは今までと同じ。ビューアーは行を `<p>` のまま、違う所を `<b>`・`<i>`・`<u>`・`<span>` で包む（`viewer/PdfLine.tsx`。インラインの要素なので数は変わらない）。大きさは本文に対する比（0.75〜2.5 倍）。単体テストに 6 件（`tests/unit/pdf-style.test.ts`。フォントの名前・字ごとの引き継ぎ・縁取りの太字・下線と下線にしない線・表のセル）、E2E に 1 件（`tests/fixtures/pdf/styles.html` を印刷した PDF で、太字・斜体・下線・大きさ・明朝が出て、数がパネルと同じ）
- 2.2.0 の提出前の追加（2026-12-13）: **PDF のページの区切りを変える**。「n ページ」の見出しをやめ、2 ページ目から、破線の中央にページ番号（数字だけ）を出す。番号は CSS の生成内容で描き、区切りはテキストを持たない（`user-select: none`）ので、ページをまたいで選んでコピーしても、区切りと番号は入らず、前後の文だけが入る。読み上げでは「n ページ」と読む（`aria-label`）。番号は本文の書体（明朝など）によらず、画面の文字と同じゴシックで出す。E2E の「PDF をページごとのテキストにし…」に、区切りが 2 ページ目からであることと、ページをまたいでコピーした中身を足した
- 2.2.0 の提出前の追加（2026-12-13）: **ビューアーでリンクをたどれるようにする**（PDF と Markdown）。PDF は Link の注釈を集め（`pdf-read.ts`。ビューアーのときだけ）、範囲に入る字に書体と同じくリンクを付けて引き継ぐ（`pdf-style.ts`・`pdf-text.ts`。テキストは変わらない）。注釈のない所に書かれた URL もリンクにする（Chrome の PDF のビューアーと同じ）。同じ PDF のページへのリンクは、行・表の上端を返し、ビューアーが行き先の行までスクロールする（`viewer/links.ts`）。実際の PDF で、学習 e ポータル標準モデル（Web のページ 79・文の中の URL 140・ページの中 154）・学習指導要領（目次 24）・日本学術会議の見解（目次と脚注 144・文の中の URL 71）をリンクにし、目次から見出しへ移れることを確かめた。テキスト・行・セルは 5 つの PDF で 1 字も変わらなかった。行き先の行の選び方: 最初は「上端が行き先 + 10pt より下で、いちばん上の行」にした。Chrome で印刷した E2E の PDF で、見出しの 1 つ前の段落に移ったので、余裕を 2pt に狭めたところ、今度は日本学術会議の見解の脚注で 1 つ後の脚注に移った（Word は行き先を行の上端の 4pt ほど下に置く）。Chrome の印刷は、ページの中へのリンクの行き先を上の余白（50px）の分だけ上にずらして書くことが分かったので、10pt に戻し、E2E の PDF は上の余白を 0 にして印刷する（`tests/e2e/fixtures.ts` の `PDF_OPTIONS`）。Markdown は、`#` のリンクを新しいタブで開いていて、見出しにも id がなく、ページの中へのリンクが使えなかった。見出しに GitHub と同じ作り方の id（前に `user-content-`）を付け、`#` のリンクは同じタブでスクロールする。相対パスのリンクは、URL で開いたファイルならその URL を基準にし、手元のファイルではリンクにしない。ビューアーの URL の `#` は mojilytics からの受け渡しに使うので、どちらもクリックを受けてスクロールし、`#` は変えない。単体テストに 9 件（`tests/unit/pdf-link.test.ts` の 7 件と、見出しの id の 2 件）、E2E に 3 件（`tests/fixtures/pdf/links.html` を印刷した PDF と、Markdown の 2 件）
- 2.2.0 の提出前の追加（2026-12-13）: **ビューアーで貼り付けて開く**（viewer-spec 4.6・V-Q9）。入力欄の外の Ctrl+V（`paste` イベント）と、ツールバーの「貼り付けて開く」（`navigator.clipboard.read`）で、クリップボードの内容を開く。画像ではないファイルはドロップと同じく開き、文字は Markdown らしければ整形し、段落・見出し・表などのある HTML なら書式付き（「書式あり／文字だけ」を切り替える）、どちらでもなければテキストにする（`viewer/loaders/paste.ts`）。HTML の無害化は Markdown と共通にした（`markdown.ts` の `cleanHtml`。Word の HTML は段落の途中で改行するので、日本語どうしの改行の取り除きがそのまま効く）。コピー元の見た目の属性（`class`・`width`・`bgcolor` など）は持ち込まず、`<main>` は `<div>` にする。作るときに分かったこと: `navigator.clipboard.write` で書いた HTML は Chrome が無害化し、相対パスを書いたページの URL で絶対 URL に直す（Web ページから Chrome でコピーしたものも同じ）。Word などほかのアプリからの HTML はそのまま届くので、ビューアーの無害化の E2E は中身を付けた `paste` イベントで確かめる。`class` を DOMPurify の `FORBID_ATTR` で外すと、無害化の途中で画像の代わりに入れた表示のクラスまで外れるので、無害化の後で外す。テスト: 単体テストに 5 件（Markdown らしさの判定・名前）、E2E に 4 件（`tests/e2e/viewer/paste.spec.ts`: Ctrl+V の文字と mojilytics の分析、Word に近い HTML の再現と無害化と切り替え、Markdown とエディターの HTML、「貼り付けて開く」と入力欄の中の Ctrl+V と空のとき）
- 2.2.0 の提出前の追加（2026-12-13）: **ビューアーの戻る・進むとページ番号**（viewer-spec 3.2・V-Q10）。ページの中へのリンクとページ番号で移動する前の位置を覚え、ツールバーの ← → とキーボードの ← →（入力欄の中と、ほかのキーとの組み合わせは除く）で戻る・進む（`viewer/history.ts`）。ブラウザーの履歴は使わない。位置はツールバーの下端にある要素とそのずれで覚える。PDF はツールバーを「PDF・[ 3 ] / 120 ページ」にし、スクロールに合わせて今のページの番号を出し、番号を入れて Enter で移動する。作るときに分かったこと: 短い最後のページは先頭をツールバーの下まで動かせず、番号で移動しても前のページの番号になったので、いちばん下までスクロールしたときは最後のページとした。テスト: 単体テストに 5 件（履歴・番号の入力・位置の探し方）、E2E に 2 件（`tests/e2e/viewer/navigation.spec.ts`。PDF のリンク・番号での移動と戻る・進む、Markdown と表示の切り替え・テキスト）。E2E の `pdf-info` は「/ 3 ページ」の部分にした
- 2.2.0 の提出前の修正（2026-12-13）: **「ビューアーで開く」の後に 0 文字と「ページが変更されました」が出る**。学習指導要領の PDF（337 ページ）を実際の Chrome でビューアーで開くと、パネルが総文字数 0（本文が見つからない）を出し、表示し終えると「ページが変更されました」になった。ビューアーは PDF を受け取るとすぐ URL の `#handoff=番号` を消す（`history.replaceState`）が、Chrome はこれも `tabs.onUpdated` の `status: "loading"`→`"complete"` として知らせる（使い捨ての E2E で確かめた）。パネルはその完了で分析し直し、受け渡しの分析をやめて、PDF を読み込んでいる途中のページ（ツールバーだけ）を数えていた。小さな PDF では分析の前に表示し終えるので気付かなかった。E2E のパネルはタブに固定（`?tabId=`）していて、タブの見張りを使わないので、テストでも出なかった。直し方: PDF を渡して返事を待っているタブは、読み込みの完了で分析し直さない（`viewer-handoff.ts` の `reanalyzeOnUpdate`。単体テスト 3 件）。ビューアーが番号を消す時期は変えない（返事の後にすると、返事と URL の書き換えのどちらが先にパネルに届くかで、2 回分析することがある）
- 2.2.0 の提出前の修正（2026-12-13）: **行の終わりで切れた URL をつなぐ**。PSE 相互運用標準 V6 の PDF（ICT CONNECT 21）の図の説明で、2 行に切れた URL（「…/the-ngdle-」「we-are-the-architects」）が、Chrome の PDF のビューアーでは 1 つのリンクになるのに、mojilytics ビューアーでは前半だけのリンク（行き先が違う）になっていた。図の説明は中央に寄せてあり、右端まで詰まっておらず、行の間も本文より広いので、つなぎ直しの条件に入らなかった。URL の途中らしい字（`-` `_` `=` `&` `#` `%` `~`、記号か数字の続く `/`）で終わる行は、左端・右端を見ずに次の行と何も挟まずにつなぐ（`pdf-text.ts` の `urlContinues`。spec 3.6）。最初は `/` で終わればつないでいたが、日本学術会議の見解の脚注・参考文献で、URL の後の脚注の番号（「22」）・文献の番号（「[25]Liang」）・次の URL までつながったので、次の行がこれらで始まるときはつながない。手元の 11 の PDF でつなぎ方の違いを比べ、変わったのは PSE の 2 つの版（各 11 行）・日本学術会議の見解の 2 つ（6 行・2 行）で、すべて切れた URL を正しくつないだもの。ほかの PDF は 1 字も変わらない。単体テストに 2 件（`tests/unit/pdf-link.test.ts`）
- 2.2.0 の提出前の修正（2026-12-13）: **画像のファイルを文字として開かない・図をコピーする**。PSE 相互運用標準 V6 の PDF をビューアーで開き、図を別のビューアーのウィンドウにドラッグすると、図の PNG（blob の URL の名前のファイル）が渡り、文字として開いて字がすべて化けた。ビューアーは PDF でないファイルをすべて文字として開いていた。文字でないファイルを MIME タイプ・先頭のバイト列・制御文字の割合で見分け、開かずに理由を示し、表示中のファイルを残す（`viewer/loaders/binary.ts`。viewer-spec 4 章）。制御文字の割合の上限は、最初 10% にしたが、でたらめなバイト列（圧縮したデータ）がちょうど 10% ほどなので 5% にした。リポジトリの文字のファイル・画像・PDF をすべて正しく見分けた。同じ画面の中で図をドラッグしてドロップしても開かない（`dragstart` から `dragend` まで、ドロップを受けない）。図には「コピー」のボタンを付け、`navigator.clipboard.write` で PNG をコピーする（viewer-spec 4.4）。単体テストに 3 件（`tests/unit/viewer-binary.test.ts`）、E2E に 1 件（コピーした画像の大きさ・同じ画面へのドロップ・ほかから来た画像）
- 2.2.0 の提出前の追加（2026-12-13）: **手元の Markdown の相対パスの画像を表示する**（viewer-spec 4.2・V-Q11）。自分のノートの Markdown（`../png/…` の画像）をビューアーで開くと、画像が「［画像: …］」になっていた。Web ページは開いたファイルの隣を読めないので、「画像のフォルダーを選ぶ」で選んだフォルダーから探す（`viewer/loaders/local-images.ts`）。フォルダーの中に開いたファイルと同じ名前・大きさの Markdown があれば、その場所から相対パスをたどり、なければパスの後ろが多く一致する同じ名前の画像にする（png と png-headers に同じ名前の画像があるため）。選んだフォルダーはタブを閉じるまで覚え、次の Markdown は選び直さずに表示する。実際のノートのフォルダーで、19 本の Markdown の画像 52 個がすべて見つかった。単体テストに 4 件（`tests/unit/viewer-local-images.test.ts`）、E2E に 1 件（`showDirectoryPicker` を差し替えて、選ぶ・見つからない画像・次の Markdown）
- 2.2.0 の提出前の追加（2026-12-13）: **大きな PDF を読めた分から表示する**（viewer-spec 4.4 の「読み込み」）。学習指導要領の PDF（337 ページ）は、全ページを読み終えるまで（約 4 秒）何も出なかった。時間のほとんどは pdf.js の取り出しで、ヘッダー・フッターの見分けや本文の字の大きさは PDF 全体で決めるので、読めたページまでを仮に組み立てて先に出し、読み終えたら全体で組み立て直す（`readPdfText` の `onPage`、`loadPdf` の `onPartial`）。途中の表示は `data-mojilytics-ui` を付けて数えさせない（パネルは読み終えるまで待つ。利用者と決めた）。作るときに分かったこと: 最初はページを読むごとの進み具合の更新で、表示中の全ページを描き直していて、読み終えるまでが 4.0 秒 → 6.0 秒に延びた。本文を `memo` で分けて 4.55 秒、途中の表示の間を倍にしていき、残りが 1 秒以内なら出さないようにして 4.1 秒（変える前と同じ範囲）になった。最初の表示は 0.4 秒。E2E に 1 件（300 ページの生成した PDF で、途中の表示・印・読み終えた後）。性能の計測（`perf.spec.ts`）は、最初の表示と読み終えるまでを分けて記録する
- 2.2.0 の提出前の追加（2026-12-13）: **ビューアーで別のファイルを開いたら自動で数え直す**（spec 20 章の「動的ページ」・viewer-spec 3.1）。中学校学習指導要領の PDF を分析した後、同じビューアーのタブで小学校の PDF を開くと、パネルに「ページが変更されました」が出て、再分析を押すまで中学校の結果のままだった（今までの決まりどおりの動き）。利用者と決めて、ビューアーで別のファイルを開いたときだけ自動で数え直すことにした。ビューアーは `<main>` に表示しているファイルの番号（`data-mojilytics-document`）と PDF の読み込み中の印（`data-mojilytics-loading`）を付け、Content Script は変更を検知したときに、読み込み中なら待ち、番号が変わって表示し終えていれば、読み込み直後の数え直しと同じ道で数え直す（ハイライトと検索も付け直す）。読み込み中にパネルを開いたときも、読み終えたら数え直す。同じファイルのままの表示の切り替え・選択部分の分析・開けなかったとき（何も表示していない）は今までどおり知らせる。公開中の拡張機能（2.0.0）は印を見ないので、ビューアーだけ先に公開しても今までと同じ。単体テストに 1 件（`viewerOpenedAnother`）、E2E に 1 件（テキストから別のテキスト、さらに 300 ページの PDF を開き、知らせを出さずに数え直し、検索を付け直す）
- 2.2.0 の提出前の追加（2026-12-14）: **パソコンの中の Markdown を、相対パスの画像と一緒にビューアーで開く**（spec 3.7・Q57・viewer-spec 4.2・4.5・V-Q12）。利用者から「ビューアーにフルパス（`"C:\…\kanji-digital-1.md"`）で指定した Markdown は、パスから画像を探して表示してほしい」と頼まれた。ビューアー（Web ページ）はパスでファイルを読めないので、利用者と決めて、拡張機能を通すことにした: `file://` で開いた Markdown のパネルにも「ビューアーで開く」を出し、パネルが Markdown と相対パスの画像を読んで（`readLocalMarkdown`。画像の探し方は `src/bridge/markdown-images.ts`）、受け渡しの約束に `images` を足して渡す。受け渡しの版は 1 のまま（2.2.0 は未公開で、版 1 を使う拡張機能はまだない。知らないビューアーは画像を無視する）。画像の src は Markdown に書いたままと、ビューアーが HTML にした後（`%xx`）で違うので、区切り・`%xx`・大文字と小文字・`./` を除いて比べる（`imageKey`）。ビューアーの URL の入力欄にパスを入れたときは、「URL が正しくありません」の代わりに開き方を案内する（`isLocalPath`）。受け渡しの文言（待っている間・届かない・失敗）は「PDF」を「ファイル」にした。実際のノート（`kanji-digital-1.md`。`../png/` の画像 3 個）で、ボタンを押してから表示し終えて分析するまで約 0.5 秒、3 個とも表示した。単体テストに 6 件（`tests/unit/markdown-images.test.ts` ほか）、E2E に 2 件（`file://` の Markdown を渡し、`../` と同じフォルダーの画像を表示し、ない画像だけを示す。パスを入れたときの案内）
- 2.2.0 の提出前の追加（2026-12-14）: **選んだ画像のフォルダーを覚える**（viewer-spec 4.2・V-Q13）。ビューアーの「ファイルを開く」で Markdown を開くと、毎回フォルダーを選ぶ必要があった（利用者の要望）。ブラウザーはファイルの場所を教えないので、選んだフォルダーを指すものを IndexedDB に覚え（`viewer/loaders/folder-store.ts`）、「ファイルを開く」を `showOpenFilePicker` に、ドロップで `getAsFileSystemHandle` を使うようにして、開いたファイルが覚えたフォルダーの中にあれば（`resolve`）、その場所から相対パスをたどって画像を読む。ブラウザーを起動し直した後は読み取りの許可が要るので、「画像を表示」のボタンで求める（ファイルを選ぶ画面を閉じると、ボタンを押した操作は使い切られていて、すぐには求められない）。フォルダーを選ぶ画面は、開いた Markdown のフォルダーから始める（`startIn`）。E2E に 1 件（ブラウザーの中のファイル置き場（OPFS）に本物のフォルダーを作って選ぶ画面を差し替え、ページを開き直した後も選ばずに表示すること、許可が要るときのボタン）
- 2.2.0 の提出前の変更（2026-12-14）: **ビューアーの URL の入力欄を取りやめた**（viewer-spec 4.3・V-Q14）。利用者がノートの記事の URL と行政のサイトの PDF の URL を入れて、どちらも「このサーバーのファイルは直接読めません」になった（どちらも CORS の許可を返さない。記事は Web ページでもある）。中継のサーバーを置かないので、読めるのは CORS を許すサーバーのファイルだけで、URL は Chrome に任せる（Web ページは直接分析、Web 上の PDF は「ビューアーで開く」）方が混乱がないと利用者と決めた。`viewer/loaders/url.ts`・入力欄・URL を基準にした Markdown の相対パスのリンク（`renderMarkdown` の `base`）・テスト（`url.spec.ts`・`viewer-url.test.ts`・`tests/fixtures/files/`・テスト用サーバーの `?cors=1`）を外し、CSP の `connect-src` から `https:`・`http:` を外した。ようこその画面は、Web 上の PDF とパソコンの中の Markdown を「ビューアーで開く」で開けることを案内する。あわせて、プライバシーポリシー（`PRIVACY.md`）に、パソコンの中の Markdown の受け渡しと、覚えた画像のフォルダー（IndexedDB）を書き足した（「何も保存しません」が合わなくなっていた）
- 2.2.0 の提出前の追加（2026-12-15）: **Word の文書（Phase 20）と PDF のページ表示（Phase 21）を 2.2.0 に入れる**（利用者の依頼）。どちらもビューアー（Web アプリ）の機能で、GitHub Pages には push のときに出ている。拡張機能の動きは変わらない（Phase 21 で PDF の組み立てに字の位置の追跡を足したが、取り出す文字は同じ）。掲載情報の説明文（「ビューアーで開く」は元のページの見た目で開くこと、ビューアーが Word の文書も開くこと）と 2.2.0 の変更点、PRIVACY（ビューアーが覚える表示の設定に、文字の大きさと PDF の表示を足した）を直し、zip を作り直した。ストアの画像は拡張機能のパネルを撮ったものなので、撮り直さない
- 2.2.0 の提出前の変更（2026-12-15）: **ビューアーのメニュー**（viewer-spec 3.1・V-Q23。利用者の要望）。ツールバーの左端を mojilytics のアイコンのメニューにした（`viewer/AppMenu.tsx`）。名前は、ファイルを開く前だけアイコンの右に「mojilytics ビューアー」と出す（開いた後は読み上げだけ）。「ファイルを開く」「貼り付けて開く」のボタンをやめてメニューに移し、「このアプリについて」（ダイアログ。ストアへのリンク付き）・ライセンス表記・プライバシーポリシー・ストアへのリンクを並べた。ページの下のリンク（フッター）は、ファイルの中身と紛れるのでなくした（ソースコードへのリンクはどこにも出さない）。キーは Chrome のショートカットと重ならないよう、メニューは Alt+M、ファイルを開くは Alt+O にした（Ctrl+O は Chrome の「ファイルを開く」。Mac は Ctrl+Option）。キーとメニューの外のクリックは、描くのと同時に受け始める（`useLayoutEffect`。描いた後に付けると、開いた直後のキーやクリックを取りこぼし、E2E がときどき落ちた）。E2E に 3 件（`tests/e2e/viewer/menu.spec.ts`: キーでの操作と項目、Alt+O と Ctrl+O、このアプリについて）。ライセンス表記・貼り付け・Markdown のテストはメニューを通すようにし、メニューと「このアプリについて」を数えないことも確かめる
- 2.2.0 の提出前の変更（2026-12-15）: **ビューアーのツールバーの並びをそろえる**（viewer-spec 3.1・3.3・3.4・V-Q24。利用者の要望）。形式によって、表示の切り替えの名前（「整形｜元」「書式あり｜文字だけ」「ページ｜テキスト」）と、戻る・進むの有無が違い、右端も文字のボタン（「字」「幅」）と PDF のアイコン（拡大・合わせ方）の 2 通りあった。どの形式でも「開いたもの・表示・移動」の順に並べ、Markdown の名前を「書式あり｜文字だけ」にし、戻る・進むはファイルを開いたらいつも出す（使えないときは押せない）。右端は、どの表示でも「−」「割合の欄」「+」（`viewer/PercentControl.tsx`）と幅のアイコンのボタンにした。ページ表示ではページの拡大と合わせ方（「ページに合わせる」「幅に合わせる」を 2 つ並べ、選んでいるものを押された形に）、ほかの表示では文字サイズ（標準に対する割合。80〜200%。前の「大」「特大」は 115%・130% として読む）と表示幅（標準・広い・最大のアイコン）。テキスト系の表示の Ctrl + + − 0 はブラウザーに任せたまま。単体テストに 2 件（`tests/unit/viewer-text-size.test.ts`）、E2E は文字サイズのテストを書き直し（割合の欄・範囲・前の版の設定）、戻る・進む・合わせ方のテストを直した
- 2.2.0 の提出前の追加（2026-12-15）: **PDF のページをまたいで切れた語をつなぐ**（spec 3.6 の 8・3.3・Q61・viewer-spec 4.4・4.8。利用者の依頼）。教育 DX 5 団体の提言 2026（14 ページ）で、3 ページの終わりの「…運用的な実現可能」と 4 ページの頭の「性に即して…」が別の語になっていた。パネルはページの間に改行を入れ、ビューアーはページごとの `<section>` と行ごとの `<p>` で、どちらも抽出の区切りになる。ページの中のつなぎ直し（右端まで詰まった行と、同じ列のすぐ下の行）は、行の間が 1 行分以内という条件で、ページをまたぐ組には効かなかった。ページの本文の並びの最後の行と次のページの最初の行が、ページの中と同じ条件（字の大きさ・左端・箇条書きと番号・目次の行・右端）を満たし、何も挟まずにつなぐ組（日本語どうし・英単語の途中のハイフン）なら、テキストではページの間に何も入れない（`pdf-text.ts` の `continuesAcrossPages`。条件はページの中と共通の `wrapsTo` にした）。右端は、最初はページの中と同じく列の行の右端の最大にしたが、1 行だけのページどうし・短い行ばかりのページ（単体テストの「春の行事です。」「同じ本文の行」）で、短い行を右端まで詰まった行とみなしてつないだ。スライドの PDF で語を誤ってつなぐおそれがあるので、ページの本文の左の余白と同じだけ右を空けた所を右端にした（左右の余白の違う文書では見落とす）。ビューアーは表示をページごとのまま、次のページの最初の行（テキスト表示の `<p>`、ページ表示の文字の層の `<text>`）に `data-mojilytics-continues` を付け、拡張機能の抽出（`src/content/extract.ts`）はその属性の付いたブロックに入るときに境界の改行を入れない（ページ表示の間の `<canvas>`・`<svg>` の改行も入れない）。結果: その提言で 4 か所（実現可能｜性・自由度を｜確保・充実させる｜こと・行政事務標｜準文字）、文部科学省の CBT の仕様書案（31 ページ）で 10 か所（開｜発・達成すべ｜き・機｜能・受け｜入れる など）をつなぎ、どれも正しい組だった。つながなかった境（句点で終わる行・箇条書き・見出し・表の終わり）にも、つなぐべき組はなかった。手元のほかの 3 つの PDF（2 ページずつ）は変わらない。テスト: 単体テストに 8 件（`tests/unit/pdf-text.test.ts` の「ページをまたいだ行」。前からの「ページをまたいではつながない」は、短い行の後の改行を確かめるものに直した）、E2E に 1 件（`tests/fixtures/pdf/cross-page.html`。40 字の行がすべて「実現可能」で終わり「性」で始まる段落を 2 ページに印刷し、パネル・テキスト表示・ページ表示のどれでも「実現可能性」が 59 件で、ページをまたいだ一致も 1 つの範囲でハイライトする）とページ表示の数の比べに cross-page.pdf を足した。作るときに気付いたこと: ビューアーでテキスト表示からページ表示に切り替えた後、パネルの検索のタブで同じ語を検索し直しても、ハイライトの範囲が切り替える前のテキスト表示（画面から外れた `<p>`）に残った（今回の変更とは別。次の項目で直した）
- 2.2.0 の提出前の修正（2026-12-15）: **表示を切り替えた後、ハイライトが前の表示に残る**（spec 20 章の「動的ページ」・Q62・viewer-page-view.md 3.9。利用者の依頼）。ビューアーで PDF のテキスト表示からページ表示に切り替えると、検索のハイライトがページの上の字に付かず、検索し直しても、範囲が画面から外れた前の表示の `<p>` を指したままだった。文字種のハイライトも同じ。Content Script の変更の監視は、抽出し直した文字が前と同じなら何もせずに監視を続ける。2 つの表示は同じ文字になるように作ってあるので、切り替えても抽出の結果（テキストノード）が古いまま残っていた。設計書 3.9 は、切り替えで `data-mojilytics-document` を変えて「知らせずに数え直す」としていたが、文字が同じだとその手前で戻るので、数え直しには届いていなかった（数は同じなので、E2E の数の比べでは気付かなかった）。文字が同じでテキストノードが入れ替わったときは、数え直さず知らせも出さずに、抽出の結果を差し替えて、ハイライト（文字種・本文の範囲・検索のヒットと今のヒット・異体字の印・単語の出現）を新しいノードに付け直すようにした（`entrypoints/content.ts` の `rebind`、`Highlighter.reapply`・`SearchSession.rebind`）。位置は連結文字列の位置なので、パネルの結果（`extractionId`）もそのまま使える。テスト: E2E に 1 件（`tests/e2e/viewer/page-view.spec.ts`。basic.pdf の教育漢字と検索のハイライトが、ページ表示とテキスト表示を行き来しても、同じ文字のまま新しい表示に付く）。ページをまたいだ語の E2E は、テキスト表示で検索してから切り替え、検索し直さずにハイライトが文字の層に付くことを確かめる形に戻した。どちらも、この修正を外すと失敗することを確かめた
- 2.2.0 の提出前の修正（2026-12-16）: **ワードクラウドの下の空きを詰める**（spec 17 章の「配置」。利用者の指摘）。サイドパネルの下に、クラウドの後の空きが 70〜90px（画面の px）あった。原因は 2 つ: (1) 描く領域の高さを、凡例のない配色でも見えている高さから 40px 引いていた（凡例と余白のため）。(2) 置いた語の上下に合わせて切り詰めるので、らせんの上下の端まで語が届かない分（領域の 5〜15%）が空いた。直し方: (1) 引く高さを、クラウドの枠の下にあるもの（凡例）と `<main>` の下の余白（12px）に 2px を足した分にし、凡例が出たり消えたりしたら測り直す（`WordCloud.tsx` の `cloudArea`）。(2) すべての語を置けていて、切り詰めた高さが領域の 97% より低ければ、語を大きくして置き直す（`cloud-layout.ts`。1 回に 1.15 倍まで、4 回まで。置けない語が出たか低くなったら、その手前との中間で試す。最も多い語が幅の 1/8 に達していれば、ほかの語だけを大きくし、最も多い語との比は 2.5 倍まで）。提言の PDF（教育 DX 5 団体、14 ページ）で、下の空きはカラフルの配色で 66〜86px → 20〜34px（パネルの下の余白 12px を含む）。100 語の配置の時間は、直す前も後も 12〜56 ms（測るたびのばらつきの範囲）。テスト: 単体テストに 1 件（100 語で、切り詰めた高さが領域の 95% より高く、最も多い語は幅の 1/8 まで）、E2E に 1 件（`tests/fixtures/word/cloud-fill.html`。幅 460・600px で、カラフルはクラウドの下、品詞は凡例の下の空きが 48px より少なく、パネルがスクロールしない）。どちらも、直す前のコードでは失敗することを確かめた。語が少ない（40 語ほど）と、最も多い語の上限と比の下限で、領域の 80% ほどまでしか埋まらない（そのままにした）
- 2.2.0 の提出前の変更（2026-12-16）: **選んでいるタブの上端の帯を外す**（spec 18.2。利用者の指摘）。2026-12-15 にタブをフォルダーの見出しの形にしたとき、選んでいるタブの上端にアクセントの色の 3px の帯（`inset` の `box-shadow`）を付けたが、影のように目立ちすぎた。選んでいるタブは、背景をパネルと同じにして中身とつなげ、太字にするだけで見分けられる
- 2.2.0 の提出前の変更（2026-12-16）: **ストアの掲載情報でワードクラウドを前面に出す**（利用者の指示。よく使われそうなのはワードクラウドなので）。概要（manifest の `description`）と説明文をワードクラウドから書き始め、説明文の節の順を、ワードクラウド → 単語とフレーズ → … → 文字種・漢字分類にした。スクリーンショットは単語・フレーズのクラウドを 1・2 枚目にし、パネルを 520px に広げて撮り、プロモーション タイルにクラウドを入れた。フレーズのタブは 2 回以上のものだけになった（Q58）ので、デモのページ（`tests/fixtures/word/store-demo.html`）に段落を足した
- 2.2.0 の提出前の変更（2026-12-16）: **アイコンを描き直す**（spec 9 章。利用者の指示）。「じ」とメガネの濁点の構成は保ち、紺の線・丸メガネ（レンズに薄い青と光の筋）・生成りの台にした。5 つの候補から選んだ。手描きの元絵（`source.png`）と Pillow のスクリプト（`make-icons.py`）をやめ、`scripts/icons/make-icons.mjs` の SVG を Playwright の Chromium で PNG にする（`npm run icons`）。ストアのプロモーション タイルも作り直した
- 2.2.0 の提出前の変更（2026-12-16）: **入れて初めて開いたときは、単語のタブ（ワードクラウド）から始める**（spec 18.2・Q63。利用者の指示）。`src/shared/last-tab.ts` の `DEFAULT_TAB` を文字種から単語にした。前の版から更新した人は、タブを切り替えたことがないと `lastTab` がなく、更新すると単語のタブに変わってしまうので、バックグラウンドの `runtime.onInstalled`（reason が `update`）で、`lastTab` がなければ文字種を保存する（`keepTabOnUpdate`）。E2E テストの多くは文字種のタブから始まるものとして書いてあるので、`tests/e2e/fixtures.ts` でブラウザーを起動したときに `lastTab` を文字種にしておき、初めて開いたときのテスト（`word/integration.spec.ts`）だけ消してから開く。審査のテスト手順もワードクラウドから始めた
- 2.2.0 の提出前の変更（2026-12-16）: **語をクリックしても、ワードクラウドの下が切れないようにする**（spec 17 章）。同じ日にクラウドの下の余白を詰めた（上の項目）ので、語をクリックして「出現」の行が出ると、狭いパネルでは約 60px 下が切れ、パネルがスクロールしていた。ストアの画像を撮り直して見つけた。配置し直さずに、減った分だけ SVG を縮める（`fitHeightOf`）。枠の ResizeObserver は、幅が変わったときだけ配置し直すようにした（縮めると枠の高さが変わるので）

### Phase 20: Word の文書をビューアーで開く（ビューアーだけ。2026-12-14）
ビューアーの「ファイルを開く」・ドロップ（と、Ctrl+V で貼り付けたファイル）で、Word の文書（.docx）を開けるようにする（viewer-spec 4.7・V9）。拡張機能は変えない。2.2.0 の説明文に書く（Phase 19 の「2.2.0 の提出前の追加（2026-12-15）」）。

**決めたこと**（2026-12-14。利用者と決めた。viewer-spec V-Q15〜V-Q17）

| 項目 | 決定 | 理由 |
|------|------|------|
| 組み立て | ZIP を fflate（MIT）で展開し、XML から自分で HTML を組み立てる。変換のライブラリ（mammoth.js など）は使わない | 段落番号・ルビ・脚注・ヘッダーとフッター・テキストボックスを、mojilytics の数え方に合わせて置ける。fflate は小さく、データの生成で使っていた（devDependencies から dependencies に移した） |
| 段落番号・箇条書きの記号 | Word と同じ書式で作り、本文の文字として数える | Word からコピーして貼り付けたときと数が合う。「第１条」のような番号は `<ol>` では作れない |
| 脚注・文末脚注 | 本文の最後（`<main>` の中） | 著者が書いた本文。PDF の脚注も本文として数える |
| ヘッダー・フッター | `<main>` の外の欄に、種類ごとに 1 つ | PDF と同じく「本文」では数えず「すべて」で数える |
| コメント・変更履歴 | コメントは表示しない。変更履歴はすべて反映した後の文書 | 文書の本文だけを数える |
| 開けないもの | 古い Word の文書（.doc）・パスワード付きの文書・壊れた文書は、理由を出して開かない。Excel・PowerPoint の ZIP は今までどおり文字でないファイル | Word で保存し直せば開ける |

**手順と結果**

1. `viewer/loaders/docx-format.ts`（DOM に依存しない部品）: 形式の見分け（`wordFormat`）、番号の書式（`formatNumber`。数字・ローマ数字・アルファベット・囲み数字・漢数字・大字・アイウエオ・イロハ・十干・十二支など）、番号の文字列（`numberLabel`）、記号フォントの字の置き換え（`symbolText`・`bulletText`）
2. `viewer/loaders/docx.ts`: 展開と組み立て。スタイル（見出し・文字の書式・番号）・段落番号の続き方・表の結合・ルビ・リンク（ブックマーク・HYPERLINK のフィールド）・画像（`blob:` の URL）・テキストボックス（`mc:AlternateContent` は片方だけ）・数式・脚注・ヘッダーとフッター・「文字だけ」の文字。名前で分からない ZIP は `[Content_Types].xml` だけを展開して決める（`isDocxPackage`）。Word の文書を開いたときだけ読み込む（約 10KB（gzip））
3. `App.tsx`: `kind: "docx"` の文書。ツールバーに「書式あり・文字だけ」、戻る・進む（書式ありのとき）。本文は `<article class="markdown-body docx-body">`、ヘッダー・フッターは `<aside>`。画像の URL は別のファイルを開いたら捨てる。ようこその画面・文字でないファイル・貼り付けの文言に「Word（.docx）」を加えた
4. テスト: 単体テストに 15 件（`tests/unit/viewer-docx.test.ts`。形式の見分け・番号の書式・記号フォント）、E2E に 5 件（`tests/e2e/viewer/docx.spec.ts`。docx はテストの中で fflate で組み立てる。組み立て・目次のリンクと戻る・mojilytics の数（段落番号を数え、ヘッダー・フッターは「すべて」だけ）・名前のない ZIP と Excel の ZIP・開けない文書）。性能の計測に Word の文書 100 万字を加えた（viewer-spec 5 章。表示まで 1.5 秒）
5. 実際の Word（Microsoft 365 の Word 16）で作った文書（見出し・段落番号・箇条書き・結合セルの表・脚注・文末脚注・ヘッダーとフッターのページ番号・目次・テキストボックス・ルビ・リンク）を開いて、表示と数を確かめた
6. 文書: viewer-spec（v0.3。V9・4.7・V-Q15〜V-Q17・5 章の計測・7 章）、README、PRIVACY.md、`viewer/NOTICES.md` とライセンス表記のページ（fflate）
7. 修正（2026-12-14。push の後の CI）: **「ビューアーで開く」の受け渡しを取りこぼす**。CI（Linux）で、パソコンの中の Markdown を渡す E2E が「mojilytics からファイルを受け取っています…」のまま止まった（2 回続けて。手元の Windows では起きない）。拡張機能はタブの読み込みの完了で 1 回だけ渡すが、ビューアーは画面の `useEffect`（描いた後に動く）で待ち始めていたので、それより遅れると取りこぼす。Phase 19 からあった競争で、この変更で起動の時間が変わり表に出た。ビューアーは `handoff.ts` を読み込んだときから受け取り、待ち始める前に届いたものを取っておくようにした（viewer-spec 4.5。拡張機能は変えない）。E2E に、画面が待ち始める前（`DOMContentLoaded`）に渡すものを足した（直す前は失敗する）
8. 追加（2026-12-14）: **表示の幅を選ぶ**（viewer-spec 3.3・V-Q18）。本文の最大幅は 48em（672px。1 行 48 文字）で決まっていて、広い画面でも広がらなかった。利用者と決めて、今までの幅を「標準」にし、「広い」（72em）と「画面幅」（最大幅なし）を選べるようにした。ツールバーの右端に 3 つのボタンを置き、選んだ幅を `localStorage` に覚える（`viewer/width.ts`）。覚えた幅は描く前（`main.tsx`）に当て、幅を変えたときは、ツールバーの下にあった段落の同じあたりにスクロールし直す。本文の上下の案内・後ろの欄・フッターも同じ幅にした（CSS の `--content-width`）。E2E に 2 件（`tests/e2e/viewer/width.spec.ts`。3 つの幅と開き直したときに覚えていること、幅を変えても同じ段落を読み続けられること）
9. 修正（2026-12-14）: **PDF の記号フォントの箇条書きの印が豆腐になる**（spec 3.6 の「記号フォントの字」）。Word から作った PDF（利用者の手元の 8 ページの資料）をビューアーで開くと、箇条書きの印が豆腐（□）になった。印は Wingdings の字で、pdf.js が私用領域の字（U+F09F）として返していた（パネルでも私用領域の字として数えていた）。Word の文書の記号フォントの表（`docx-format.ts` の `symbolText`）を `src/core/symbol-font.ts` に移して共通にし、`pdf-read.ts` で、フォントの名前を見て私用領域の字（U+F000〜U+F0FF）を普通の字にする。フォントの名前のために `fontExtraProperties` をいつも付ける（Phase 19 の計測で読み込みの時間は変わらない）。描いた文字の並び（縁取りの太字の見分け）も同じく置き換える。行のつなぎ直しは私用領域の字を箇条書きの印としていたので、置き換えた後の印（❑・➢・✓ など）も箇条書きの印に加えた。拡張機能のパネルも同じ取り出しを使うので、パネルとビューアーの数は揃ったまま（2.2.0 に入る）。その PDF で、印 21 個が「•」、3 個が「➢」になり、私用領域の字は 0。単体テストに 4 件（`tests/unit/symbol-font.test.ts` の 3 件と、`pdf-text.test.ts` の 1 件）
10. 修正（2026-12-14）: **PDF の空白が豆腐になる**（spec 3.6 の「制御文字」）。文部科学省の小学校学習指導要領解説 総則編（271 ページ）をビューアーで開くと、まえがきの「①　教育基本法…」の空白と、「平成29年７月」「文部科学省初等中等教育局長」「髙橋道和」の間の行が豆腐になった。フォント ZenOMNR の文字の対応表が空白の字を U+0007（制御文字）にしていて、文書全体で 158 個の断片にあった（パネルでも文字に数えていた）。`pdf-text.ts` の組み立てで、読めないフォントを見分けた後に、制御文字を半角の空白にする（見分けには制御文字を使うので、その後にする）。空白だけの断片は空白の印になり、制御文字だけの行は消える。同じ PDF の目次で、右に揃えた 1 桁のページ番号が点線から文字 2.3 つ分離れていて、別のかけらになり、1 つの行「1 1 1 2 5 5 6 7 8 8 9」に集まっていた。点線で終わるかけらは、文字 8 つ分まで続きとみなすようにした。直した後、その PDF の制御文字は 0、「① 教育基本法…」と目次の各行の番号が元の行に戻った。パネルとビューアーの数は揃ったまま（2.2.0 に入る）。単体テストに 4 件（`pdf-text.test.ts`。直す前は 3 件が失敗し、段組みのかけらを分けたままにする 1 件は通る）
11. 修正（2026-12-14）: **PDF の縦書きの見出しのある表が表にならない**（spec 3.6 の「表」）。小学校学習指導要領解説 総則編の 67 ページの授業時数の表（別表第１。8 行 × 16 列）が表にならず、セルの字が 1 つずつの行と「35 35 70 35 980」のような数字の行になった。罫線の格子は正しく組めていて、原因は 2 つ。(1) 縦書きの見出し「外国語」の字の間の空白の字（U+0007）だけが回した文字で、「回した文字がない」の条件で外れた。空白だけの断片は見ないようにした。(2) pdf.js の縦書きの断片は y が上端で height が下へ伸びる長さだが、横書きと同じく上端より上を中心にしていたので、長い見出し「特別の教科である道徳の授業時数」などが表の外になった。縦書きの断片は真ん中を中心にする。あわせて、字ごとに x が 0.02pt ずれた「外国語」が「国語外」になったので、縦書きのセルの行は x の差が字の幅の半分までを同じ行にした。ビューアーでは、縦書きの見出しが列の長さ（91pt）の大きさの字になり、横書きの長い見出しで列が広がって数字が 1 桁ずつ折り返したので、縦書きの字の大きさを width にし、縦書きだけのセルに印（`vertical`）を付けて縦書きで描く。直した後、その PDF の表は 32 → 33（増えたのは別表第１だけ）で、ほかの表の中身は、183 ページの表のセルの制御文字が空白になった（10 の修正）ほかは変わらない。226・240・242 ページの表の「小学校」「中学校」のセルも縦書きで描く。単体テストに 1 件（`pdf-text.test.ts`。直す前は失敗する）
12. 変更（2026-12-14）: **ツールバーの整理**（viewer-spec 3.1・3.3・V-Q19）。名前を「ビューアー」だけにし（見出しの読み上げとタブの題名は「mojilytics ビューアー」のまま）、「ファイルを開く」「貼り付けて開く」と戻る・進むのボタンを、線で描く SVG のアイコン（`viewer/icons.tsx`）とツールチップ（`data-tip`）にした。戻る・進むは、細い矢印の文字（← →）を半透明にしていたので見えにくかった。アイコンは太さ 2 の線にし、押せないときだけ薄くする。ファイル名は、場所が足りないとき、ほかの操作を次の行に送る前に縮み、真ん中を「…」にして始めと終わり（拡張子と、その前の 6 文字）を残す（`viewer/file-name.ts`。CSS だけでは真ん中を切れないので、始めと終わりを別の要素にして、始めだけを `text-overflow` で切る）。表示の幅は「表示幅 [標準｜広い｜最大]」にした（「画面幅」→「最大」）。ボタンの名前は `aria-label` に置き、`data-testid` は変えないので、E2E テストはそのまま。単体テストに 1 件（`tests/unit/viewer-file-name.test.ts`）
13. 追加（2026-12-14）: **文字サイズを選ぶ**（viewer-spec 3.4・V11・V-Q20）。ツールバーの表示幅の左に「文字サイズ [小｜標準｜大｜特大]」（12・14・16・18px）を置き、本文と後ろの欄の文字の大きさを変える。`<html data-text-size>` で CSS の `--text-size` を変え、`<main>` の文字の大きさにする。本文の中で px で決めていた大きさ（ページの区切りの番号・PDF の表・図を描けないときの案内・後ろの欄）は、本文に対する比にした。表示の幅は `48em` から `calc(48 * var(--text-size))` にし、文字サイズを変えても 1 行の字数を保ち、上下の案内・後ろの欄も本文と同じ幅にそろえた（後ろの欄は 13px の 48em で 624px だったのが、本文と同じ 672px になった）。覚える仕組みは表示の幅と共通にした（`viewer/view-choice.ts`）。大きさを変えたときも、表示の幅と同じく読んでいた段落を保つ。E2E テストに 2 件（`tests/e2e/viewer/text-size.spec.ts`）
14. 変更（2026-12-14）: **ツールバーを 1 行に収める**（viewer-spec 3.1・3.4）。利用者の要望で、文字サイズを「字 [標準｜大｜特大]」（「小」を外した。覚えていた「小」は標準に戻る）、表示幅を「幅 [標準｜広い｜最大]」にし、切り替えのボタン（「整形｜元の文字」「書式あり｜文字だけ」も同じ）の左右の余白を 10px から 6px にした。あわせて、項目の間を 12px から 8px、ツールバーの左右の余白を 16px から 12px にし、PDF のページ番号の前の「PDF・」と、文字コードの欄の見出し（読み上げとツールチップには残す）を画面から外した。2 行になる幅は、PDF で 920px → 840px、Markdown で 1010px → 930px、テキストで 680px、何も開いていないときは 560px でも 1 行
15. 変更（2026-12-14）: **Markdown の表示の切り替え**（viewer-spec 3.1・4.2）。利用者の要望で、「整形｜元の文字」を「整形｜元」にし、戻る・進むの前に置いた。ボタンの名前が短くなったので、それぞれにツールチップで説明を出す（`ViewSwitch` の `titles`）。並びをそろえるため、貼り付けた内容・Word の文書の「書式あり｜文字だけ」も戻る・進むの前にした（「元」「文字だけ」にすると戻る・進むが消えるので、前に置くと切り替えのボタンが動かない）。Markdown で 2 行になる幅は 930px → 890px
16. 追加（2026-12-14）: **線で描いた図を図として描く**（spec 3.6 の「線で描いた図」・viewer-spec 4.4）。文部科学省の CBT の仕様書案（意見招請用。31 ページ）の 4 ページの工程表（罫線の格子の上に矢印と説明を描いた Excel の図）が、年・月・工程の名前・矢印の説明のばらばらの行（「2028」「2027」「６」「５」…）になった。格子はマスの多くが空なので表にならず、図は画像でないので図にもならなかった。罫線の線分のまとまりのうち、大きく、内側に縦横の線があり、文字のあるマスが半分未満で、文字の少ないもの（かけらの面積が 15% 未満・平均 12 字以下）を線で描いた図にし（`findDrawnFigures`）、中のかけらを図の 1 つのかけらにまとめた。図の中の文字は、図を行に分ける横線ごとに、縦に続くかけらをつないで左から並べ（「プロジェクト管理支援事業」「開発した機能の引き渡し」）、テキストに残す。ビューアーは図を描き、その上に透明な字を重ねる（選べる・検索できる・数える）。あわせて、描画の命令の切り抜き（clip）をたどり、線分と画像の切り抜きの外の部分を除いた（工程表の矢印が切り抜きの外のページの端まで伸びていて、図の外枠と行の横線の見分けを狂わせた。5 ページの構成図の 2 枚の画面の画像も、切り抜いた部分だけの 2 つの図になった）。最初は文章を入れた枠の多い表（総則編の付録の 236・248 ページ）も図になったので、文字の量の条件を足した。直した後、総則編（271 ページ）と手元の PDF 1 つのテキスト・表・図は変わらず、CBT の仕様書案は空白を除く字の数が同じ（28,873 字）。凡例の「・黄色枠部分」「：本調達の範囲」はタブで揃えた字の間が字の 2.75 個分あり、別の行のまま（段組みの列と見分けられない）。単体テストに 3 件（`pdf-text.test.ts`）、E2E テストに 1 件（`tests/e2e/viewer/pdf.spec.ts` の schedule.pdf。`tests/fixtures/pdf/schedule.html`）
17. 追加（2026-12-14）: **横に置いた図を図として描く**（spec 3.6 の「横に置いた図」・viewer-spec 4.4）。利用者の要望。CBT の仕様書案の 5 ページの構成図（縦長のページに横向きに置いた図。字を 90 度回し、角の丸い枠・塗った箱・画像・グラデーションで描いたもの）が、回した字の断片ごとのばらばらの行（「MEXCBT」「の全体像」…）と、2 枚の画面の画像の図になった。回した字は、断片の幅が字の向きの長さなので、本文の組み立てでは 1 断片ずつの行になる。取り出しで、4 分の 1 回しの字に向き（`turn`）を付け、描いた形の外枠（`shapes`）を集めるようにした。回した字の断片を近いものでまとめ、接する形と画像を足していった範囲を図にする（`findTurnedFigures`）。図の中の断片は、字が横になるよう座標を回してから本文と同じ組み立てでかけらにし（`turnedPiece`）、ビューアーは回した透明な字で重ねる。あわせて、図の中の縦に続くかけらは、折り返した行（最後の行のほかが右端まで詰まっている）だけをつなぐようにした（構成図の「ログイン」「問題情報確認」「テスト割当」「結果確認」が 1 行になったため）。そのため、工程表の「開発した」「機能の引き渡し」は 2 行になった（1 行目の短い改行）。直した後、総則編（271 ページ。回した字は表の中の 2 つだけ）と手元の PDF 1 つは変わらず、CBT の仕様書案は空白を除く字の数が同じ。単体テストに 2 件（`pdf-text.test.ts`）、E2E テストに 1 件（`tests/e2e/viewer/pdf.spec.ts` の turned.pdf。`tests/fixtures/pdf/turned.html`）

### Phase 21: PDF のページ表示（ビューアーだけ。2026-12-15）
PDF を元のページの見た目（Chrome の PDF ビューアーと同じ程度）で表示し、その上で mojilytics のハイライトと出現への移動を使えるようにする（viewer-spec 4.8・V12。設計は [viewer-page-view.md](viewer-page-view.md)）。今までの表示は「テキスト表示」として残し、ツールバーで切り替える。拡張機能の動きは変えない（PDF の組み立てに字の位置の追跡を足すが、取り出す文字は同じ）。2.2.0 に入れる（Phase 19 の「2.2.0 の提出前の追加（2026-12-15）」）。2 段階で作った（段階 1 は手順 1〜8、段階 2 は手順 9〜12）。

**経緯**: 利用者が Chrome の PDF ビューアーで開いた PDF を mojilytics のパネルで分析し、ページの中のハイライトと出現への移動ができない理由を尋ねた。Chrome の PDF ビューアーは文字を `<embed>` の中で描いていて DOM にはなく、拡張機能はビューアーの中に入れない（パネルは pdf.js で読み直して数えるので、数えた文字と画面の位置が結び付かない）。その上で、ビューアーにページの見た目の表示を作る設計を求められた。注釈・描画、保存・ダウンロード・印刷、2 ページ表示、プレゼンテーションは要らない。

**決めたこと**（2026-12-15。利用者と決めた。viewer-spec V-Q21・V-Q22。どれも設計書の案のとおり）

| 項目 | 決定 | 理由 |
|------|------|------|
| 文字の層 | pdf.js の文字の層は使わず、SVG の `<text>`（行。ブロック）と `<tspan>`（断片。インライン）で自分で作る。字は透明（`fill: transparent`） | HTML の透明な字は mojilytics の検索のハイライト（`color`）で黒く描かれ、絶対配置の要素は mojilytics のブロックになって語が切れる。SVG なら拡張機能を変えずにテキスト表示と同じ数になり、ハイライトは背景だけ描かれる（設計書 2 章の試作で確かめた） |
| 初めの表示 | 何も覚えていなければページ表示。後は最後に選んだ表示を覚える（`localStorage`） | Chrome の PDF ビューアーから来た人が、同じ見た目のまま使える |
| 文字のない PDF | ページ表示ではページを描き、「分析できない」案内を出す。テキスト表示は今までどおりの理由 | 見るだけなら使える |
| 異体字の印 | ページ表示では出さない（拡張機能は変えない） | 字の間に印を差し込むと、ページの字の位置が崩れる |
| 作り方 | 2 段階。段階 1 は表示・文字の層・リンク・ヘッダーとフッター・拡大と合わせ方・切り替え。段階 2 は回転・サイドバー（縮小版・しおり）・Ctrl + ホイール | 段階 1 で数とハイライトの仕組みを確かめてから広げる |

**手順と結果**

1. `src/core/pdf-text.ts`: 位置の追跡（オプション `positions`。`styles` と一緒に使う）。書体の追跡に相乗りし、断片の書体に元の断片（`src`）を付けて字ごとに引き継ぎ、行・セルの行・図の中のまとまり・ヘッダーとフッターの行に、同じ断片の字の続き（`places`）を付ける。テキストは変わらない（オプションを付けても付けなくても同じ文字）。`src/shared/pdf-read.ts`: 回した字の向き（`angle`）・ページの `/Rotate`・ページ全体を描く `renderPage`（注釈の見た目も描く）。拡張機能のパネルは `positions` を付けないので、速さも数も変わらない
2. `viewer/pdf-text-layer.ts`（DOM に依存しない部品）: 行を断片ごとの `<tspan>` に分け（`lineSpans`）、断片の幅を端末のフォントで測った字の幅の比で分けて字ごとの x（縦書きは y）を決める（`placeGlyphs`）。組み立てで消えた字・足した字は断片の文字と突き合わせて飛ばす・前の字の後に置く。字の大きさは PDF の字の大きさにし、断片ごとの字間で字の箱を次の字まで広げる（同じ語のハイライトに隙間ができない）。回転の座標の変換
3. `viewer/PdfPages.tsx`: ページごとに canvas（画面に近いページだけ、画面の真ん中に近い順に 1 枚ずつ描き、遠くなったら捨てる）・SVG の文字の層・リンク（透明な `<a>`。`data-mojilytics-ui`）。ヘッダー・フッターは `<main>` の外の欄（`<aside>`）に同じ大きさのページを重ね、テキスト表示と同じく「すべて」だけで数える。`.pv-page` に `content-visibility: auto`。文字の層は canvas に乗算（`mix-blend-mode: multiply`）で重ねる（mojilytics のハイライトの不透明な背景が、canvas の字を隠さない）
4. `viewer/pdf-view.ts`・`App.tsx`: ツールバーに「ページ｜テキスト」の切り替えと拡大（−・拡大率の入力・+・ページに合わせる / 幅に合わせる）。ページ表示では字・幅を隠す。切り替え・拡大で読んでいたページの同じ割合の所を保つ。切り替えでは戻る・進むの履歴を消す。ページの中へのリンクはページと上端へ移動する。`data-mojilytics-document` を表示ごとに変え、切り替えで「ページが変更されました」を出さずに数え直させる。PDF は図や文字がなくても開いたままにする
5. テスト: 単体テストに 14 件（`tests/unit/viewer-page-view.test.ts`。位置の追跡・字の位置と字間・行の分け方・回転・拡大）、E2E に 13 件（`tests/e2e/viewer/page-view.spec.ts`。7 つの PDF でテキスト表示と同じ数、出現への移動とハイライト（ハイライトの所でページの絵の字が見えることを、画面の画素で確かめる）、拡大で数え直さない、拡大の操作とページ番号、ヘッダー・フッターの位置と数、リンクと戻る、文字のない PDF、コピーで行が分かれる）。既存の E2E はテキスト表示のまま動くよう、テストの初めにテキスト表示を覚えさせる（`tests/e2e/fixtures.ts`。覚えていないときだけ）。性能の計測にページ表示を加えた（`perf.spec.ts`）。単体テスト 513 件、E2E 206 件（23 件は飛ばす。性能の計測を含む）が通る
6. 計測（viewer-spec 5 章・設計書 8 章）: 1,000 ページで、表示まで 374 ms、読み終えるまで 7,996 ms（テキスト表示は 5,139 ms）、DOM の要素 185,367、パネルの結果まで 2,459 ms（テキスト表示の 2.7 倍）、再分析 1,891 ms（5.5 倍。目標の 3 倍を超える）、切り替え 2.2 秒・1.2 秒、拡大 0.9 秒。`content-visibility: auto` を付ける前は、切り替え 9.6 秒・拡大 8.7 秒だった。再分析・読み込みの時間とメモリー（586MB）は段階 2 で見直す
7. 利用者の手元の PDF（技術的整理と考察。図のページを含む）で、ハイライトの位置がページの字と重なることを確かめた。その後、利用者が実際に使うと、ハイライトがページの字を塗りつぶして読めなかった（mojilytics の検索のハイライトの背景は不透明。確かめたときは半透明の色で試していた）。文字の層を乗算で重ねて直し、あわせて欧文の字の箱の間の隙間を字間でなくした（上の 2・3）
8. 文書: viewer-spec（v0.4。V12・4.8・5 章の計測・V-Q21・V-Q22）、README、設計書（決めたこと・計測・作るときに変えた所）
9. 段階 2（2026-12-15）: **回転と拡大の操作**。ツールバーの「左に回す」と Ctrl + `[`・`]` で全ページを 90° ずつ回す（文字の層は `<g transform>` だけを変え、数え直さない）。ページ表示では Ctrl + ホイール・ピンチ・Ctrl + `+`・`-`・`0` でページの拡大を変える（ブラウザーの拡大の代わり。ホイールはポインターの下の場所を動かさない。`wheelZoom`）。拡大・回転・サイドバーの開閉で戻す位置は、描き直さなかったときは次のフレームで捨てる（後でスクロールしたときに戻さない）
10. 段階 2: **サイドバー**（`viewer/PdfSidebar.tsx`）。ツールバーの「サイドバー」で左に 200px の欄を開き、ページの縮小版（欄の中で見えているものの近くだけを描き、遠くなったら捨てる）としおり（`PdfPageRenderer.outline()`。`getOutline` の行き先をリンクと同じく解く）で移動する（戻るで戻れる）。テキスト表示でも使う（行き先の行・表・図へ。`links.ts` の `pdfTarget`）。欄に `data-mojilytics-ui` を付け、数えない
11. 段階 2: **性能の見直し**（設計書 8 章）。段階 1 の 1,000 ページは、断片ごとの `<tspan>` でテキストノードがテキスト表示の約 28 倍（175,147 個）になり、mojilytics の再分析が 5.5 倍だった。続く断片を字の大きさ・回転・字間が同じなら 1 つの `<tspan>` にまとめ（`joinSpans`）、1 つにまとまった行は `<text>` に位置を付けた。テキストノードはテキスト表示と同じ 6,143 個になり、パネル 926 ms・再分析 352 ms（テキスト表示は 918 ms・356 ms）。読み込みの途中は文字の層を置かず（途中の表示のたびに全ページの文字の層を作り直していた）、読み終えるまでが 7,996 ms から 5,504 ms（テキスト表示は 5,283 ms）、JS ヒープが 586MB から 198MB になった。拡大の時間は計り方を直した（切り替えの直後の数え直しと重なり、タブが後ろにあった）。100 ページで 91 ms、1,000 ページで 79 ms
12. テスト: 単体テストに 3 件（Ctrl + ホイールの拡大率、断片のまとめ方）、E2E に 3 件（回転とハイライト、Ctrl + ホイールでポインターの下を動かさないことと Ctrl + `+`・`-`・`0`、サイドバーの縮小版・しおり・テキスト表示・数えないこと）。E2E の links.pdf に見出しからしおりを付けた（`page.pdf()` の `outline`。Chrome はタグ付きの PDF にだけ付けるので `tagged` も）。単体テスト 515 件、E2E 209 件（23 件は飛ばす）が通る。文書: viewer-spec（V12・4.8・5 章）、README、設計書（3.2・4 章・8 章・11 章・13 章）
13. 変更（2026-12-15）: 利用者の要望で、表示の切り替えのボタンを「ページ｜テキスト」の順にした
14. 修正（2026-12-15）: **ページ表示で字をドラッグで選べない**（利用者が見つけた）。リンクの層（`.pv-links`）がページ全体を覆って文字の層より上にあり、リンクのあるページでは、どこを押してもリンクの層がポインターを受けていた（コピーのテストはスクリプトで選んでいたので気付かなかった）。リンクの層は文字の層の下に置き、層そのものはポインターを通す。目次の行のように字がリンクの中にあっても選べるよう、字の上で字を選ばずにクリックしたときは、その位置のリンクを押したことにし、ポインターを載せたときも指の形とリンクの印を出す（Chrome の PDF ビューアーと同じ）。選んだ字の色は、乗算で重ねても下の字が読める明るい青にした。E2E に 1 件（マウスのドラッグで普通の字とリンクの字を選んでコピーし、選ばずにクリックするとリンクをたどる。直す前の重ね方では失敗する）
15. 確かめ（2026-12-15）: **ブラウザーのページ内検索（Ctrl + F）**（設計書の 5 章・9 章で残っていた確かめ）。直す所はなかった。Chrome の検索バーを Windows のキー入力で開き、利用者の手元の PDF で、文字の層の字が見つかり、印がページの絵の字の上に付いて字が読め、Enter で遠いページの出現へ移動することを確かめた。E2E に 1 件（`window.find` で、見た目の行をまたぐ語・遠いページの字・ヘッダーとフッターの字が見つかり、数がテキスト表示と同じ）
16. 修正（2026-12-15）: **CI で Ctrl + ホイールのテストが落ちる**。テキスト表示に切り替えた直後の Ctrl + ホイールを、ページ表示のリスナーが受けて止めていた（Preact は描いた後にリスナーを外すので、遅いマシンではその前にイベントが来る）。手元では通っていた。キーとホイールのリスナーで、描いた後の表示（`latest`）がページ表示かを確かめるようにした。E2E は、切り替えのボタンを押して描き直した直後（リスナーを外す前）にイベントを送るようにし、直す前は毎回失敗することを確かめた

### 2.2.0 の公開後の修正（2.2.1）

1. 修正（2026-12-18）: **ストア版で、パソコンの中の PDF が分析できず「アイコンをクリック」と案内される**（利用者が見つけた）。原因は、ストアから入れた拡張機能では「ファイルの URL へのアクセスを許可する」が既定でオフだったこと（パッケージ化せずに読み込んだ拡張機能と、E2E の Chromium では既定でオン。これまでの確かめはどれもオンだった）。オンにすると分析できた。オフのときは、すべてのサイトを許可していても file:// のタブの URL が拡張機能から見えず、注入のエラーも `Cannot access contents of the page.`（URL がない）になるので、file:// の判定に当たらず「権限がない」と判定されていた。パネルは `chrome.extension.isAllowedFileSchemeAccess()` でオフを見分け、判定を見直す（`refineForFileAccess`。spec 20 章）: すべてのサイトを許可していれば file:// の案内、許可していなければ権限がないときの案内に file:// の説明を足す。どちらも「mojilytics の詳細を開く」ボタンで `chrome://extensions/?id=…` を開く。すべてのサイトを許可済みなら、その許可のボタンを出さない（前は許可済みでも出ていた）。単体テストに 4 件。E2E の拡張機能は設定がオンなので、この経路は手で確かめる。README に設定が要ることを書いた。版を 2.2.1 に上げ、ストアの掲載情報（`docs/store/listing.md`）の説明文と変更点にも書いた（ストアにはまだ出していない）

## 4. 開発のコツ

- **コマンド**: `npm run build` / `npm test` / `npm run compile`（型チェック）。使い方は冒頭の「[動かし方](#動かし方)」を参照
- **Windows で Vitest が失敗する場合**: 「動かし方」の B を参照（ドライブ名を大文字の `C:` にする）
- **TypeScript 7** は `@types/*` を自動で読み込まないため、`tsconfig.json` の `types` に `chrome` を指定している

- **サイドパネルのテスト**: Playwright ではサイドパネルを直接操作しにくい。`chrome-extension://<id>/sidepanel.html?tabId=<n>` を通常のタブとして開けるようにしておくと、E2E テストと手動デバッグが楽になる
- **Content Script のデバッグ**: DevTools の Console で実行コンテキストを拡張機能に切り替えると、`CSS.highlights` などの状態を確認できる
- **データの更新**: IVD と Unihan の新版が出たら `scripts/build-data` を再実行し、生成された JSON の差分をレビューしてからコミットする
- **正規化の禁止**: 入力テキストや検索語に `normalize()` をかけない（spec 4.2 補足）。検索の正規化は独自の対応表で行う。単語の解析器に渡す前の置き換えは、長さを変えないもの（spec 9.4）か、位置の対応表を作るもの（spec 9.3 の IVS）に限る
- **位置の単位**: 連結文字列上の位置はすべて UTF-16 単位。解析器が返す位置は使わず、表記を順に照合して求める
- **Worker のデバッグ**: サイドパネルの DevTools（パネルの上で右クリック →「検証」）の Sources に Worker が表示される。Worker は単語かフレーズのタブを初めて開いたときに起動する（spec 9.8）
- **wordlytics から持ち込んだコード**: `src/core/word/`・`src/worker/`・`tests/*/word/` のコメントにある「Phase n」は jtp-wordlytics のフェーズ（jtp-wordlytics の `docs/development.md`）。コメントの spec の節番号は、v2.0 の spec に合わせて直した（Phase 15）
