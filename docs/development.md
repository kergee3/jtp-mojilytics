# mojilytics 開発手順

仕様は [spec.md](spec.md) を参照。

## 動かし方

### 準備（初回だけ）
Node.js 22 以上が必要。ターミナル（PowerShell）で次を実行する。
```powershell
cd C:\chrome-ext\jtp-mojilytics
npm install
```

### A. 拡張機能を Chrome に読み込んで試す

1. **ビルドする**
   ```powershell
   cd C:\chrome-ext\jtp-mojilytics
   npm run build
   ```
   最後に `✔ Finished` と表示されれば成功。拡張機能は `.output\chrome-mv3` フォルダに作られる
2. **拡張機能の管理画面を開く**: Chrome のアドレスバーに `chrome://extensions` と入力する
3. **デベロッパーモードを有効にする**: 画面右上の「デベロッパー モード」をオンにする
4. **拡張機能を読み込む**
   1. 左上の「パッケージ化されていない拡張機能を読み込む」をクリックする
   2. フォルダを選ぶ画面のアドレス欄に `C:\chrome-ext\jtp-mojilytics\.output\chrome-mv3` を貼り付けて移動し、「フォルダーの選択」を押す
   3. 一覧に「mojilytics」のカードが表示されれば完了
5. **アイコンをツールバーに固定する**: ツールバーのパズルのアイコン（拡張機能）をクリックし、mojilytics の横のピンをクリックする
6. **動作を確認する**
   1. 普通の Web ページを開く（例: `https://ja.wikipedia.org/wiki/葛飾区`）
   2. ツールバーの mojilytics のアイコンをクリックすると、右側にサイドパネルが開く
   3. 次の内容が表示されれば正常
      - ページのタイトルと URL
      - 「字形表示の書体」（Noto Sans JP か Noto Serif JP）と「body の font-family」
      - 「検索」タブで「葛」と入力すると、ページの「葛」が黄色くハイライトされ、サイドパネルに代表字と異体字の候補が表示される。2 つの字形の形が違って見える（Google Fonts から字形を読み込むため、インターネットへの接続が必要）
      - ページ上で、赤い下線の付いた「葛」をクリックすると、文字の近くに候補のポップアップが開く。候補をクリックするとコピーされる

補足
- `chrome://` で始まるページや Chrome Web Store のページではエラーが表示される。Chrome の制限によるもので、想定どおり
- サイドパネルを開いたまま別のタブに移ると「このタブはまだ分析できません」と表示される。そのタブでツールバーのアイコンをクリックすると分析する（アイコンをクリックしたタブにしか、ページを読む権限 `activeTab` が付与されないため）。ページを再読み込み・移動したときも同じ
- 毎回アイコンをクリックしたくない場合は、パネルの「すべてのサイトで自動分析を許可」を押して権限を許可すると、タブの切り替えやページの読み込みのたびに自動で分析する（任意）
- コードを変更したら `npm run build` を実行し、`chrome://extensions` の mojilytics のカードにある再読み込みボタン（↻）を押す。そのあと対象のページも再読み込みする

### B. 単体テストを実行する

```powershell
npm test
```
`Tests  171 passed (171)` のように、すべて passed と表示されれば成功（テストの件数は開発が進むと増える）。特定のファイルだけ実行するときは `npm test -- tests/unit/search.test.ts` のように指定する。

補足（ドライブ名の大文字・小文字）
- VS Code のターミナルは `c:\chrome-ext\jtp-mojilytics` のように、ドライブ名が小文字の状態で開くことがある。この状態で Vitest を直接起動する（`npx vitest run`）と、Vitest が `file:///c:/…` と `file:///C:/…` の 2 つのモジュールとして二重に読み込まれ、すべてのファイルが `Cannot read properties of undefined (reading 'config')` というエラーになる（Vitest 5.1.2 で確認）
- `npm test` は `scripts/run-vitest.mjs` を通して、ドライブ名を大文字にそろえてから Vitest を起動するので、どちらの状態でも動く。Vitest を直接起動するときは、先に `cd C:\chrome-ext\jtp-mojilytics` で大文字のパスに移動する

### C. 文字データを作り直す（原典データを更新するときだけ）
```powershell
npm run data:fetch   # 原典データを data\raw\ にダウンロード
npm run data:build   # src\data\*.json を生成し、字数を検証
```
取得元と版は `scripts/build-data/sources.mjs` で固定している。

### D. E2E テストを実行する
拡張機能を読み込んだ Chromium で、`tests/fixtures/` のテスト用 HTML を分析し、サイドパネルに表示された文字数を確かめる。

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
   cd C:\chrome-ext\jtp-mojilytics
   npm run test:e2e
   ```
   テスト用のビルド（`.output\chrome-mv3-e2e`）を作ってから Playwright を実行する。`38 passed` のように、すべて passed と表示されれば成功（テストの件数は開発が進むと増える）。`4 skipped` は性能の計測（E）とストアの画像（G）で、通常は実行しない

### E. 性能を計測する（任意）
大きなページ（10 万・100 万・300 万文字）で、分析・ハイライト・検索にかかる時間を表示する。先に D の準備（ブラウザーとテスト用のビルド）をしておく。
```powershell
cd C:\chrome-ext\jtp-mojilytics
$env:PERF = "1"
npx playwright test tests/e2e/perf.spec.ts --reporter=line
```
実際のページも計測するときは、`$env:PERF_URLS = "https://…,https://…"` のように URL をカンマ区切りで指定する（インターネットへの接続が必要）。計測した結果は spec の 10 章に記録している

テスト用のビルドには、ツールバーのアイコンをクリックしなくても注入できるよう、全サイトへのアクセス権限を付けている。**Chrome に読み込んで使うのは A の通常のビルド（`.output\chrome-mv3`）にする。**

### F. アイコンを作り直す（元絵を変えるときだけ）
元絵 `scripts\icons\source.png`（白地に黒の絵）を差し替えて、スクリプトを実行する。`public\icon\` の 16・32・48・128px の PNG を作り直す。Python と Pillow（`pip install pillow`）が必要
```powershell
cd C:\chrome-ext\jtp-mojilytics
python scripts/icons/make-icons.py
npm run build
```
WXT が `public\icon\<サイズ>.png` を見つけて manifest の `icons` に登録する。作り方（薄緑の角丸の台、小さいサイズで線を太らせる、128px の余白）はスクリプトの先頭に書いてある

### G. Chrome ウェブストアの画像を作り直す（画面を変えたとき）
スクリーンショット（1280×800、5 枚）と小さいプロモーション タイル（440×280）を `docs\store\` に作り直す。デモ用のページ `tests/fixtures/store-demo.html`（架空の文章）を分析し、左にページ、右にサイドパネルを並べた画像にする。先に D の準備をしておく。字形の表示に Google Fonts を使うので、インターネットへの接続が必要
```powershell
cd C:\chrome-ext\jtp-mojilytics
npx wxt build --mode e2e
$env:STORE_SHOTS = "1"
npx playwright test tests/e2e/store-screenshots.spec.ts
Remove-Item Env:STORE_SHOTS
```
掲載情報の下書き（説明文、権限が必要な理由、データの使用）は `docs\store\listing.md`、プライバシーポリシーは `PRIVACY.md`

### H. 公開用のパッケージを作る
```powershell
cd C:\chrome-ext\jtp-mojilytics
npm run zip
```
`.output\mojilytics-<版>-chrome.zip` ができる。これを Chrome ウェブストアのデベロッパー ダッシュボードにアップロードする。版は `package.json` の `version` で決まる

## 1. 技術スタック

| 項目 | 採用 | 理由 |
|------|------|------|
| 言語 | TypeScript | 文字コード処理の型安全性 |
| ビルド | [WXT](https://wxt.dev/)（Vite ベースの拡張機能フレームワーク） | MV3 の manifest 生成、HMR、複数のエントリポイント（サイドパネル・Content Script・Offscreen）を扱える。代わりに Vite + CRXJS でもよい |
| UI | Preact + CSS Modules | サイドパネルを軽量に保つ |
| 単体テスト | Vitest | 文字分類・検索などの純粋関数 |
| E2E テスト | Playwright（`--load-extension` で拡張機能を読み込む） | 抽出・ハイライト・コピー |
| データ生成 | Node.js スクリプト（`scripts/build-data/`） | 原典データ → JSON |
| Lint / 整形 | ESLint + Prettier | |

## 2. ディレクトリ構成（予定）

```
jtp-mojilytics/
├─ docs/                      仕様・開発手順
├─ scripts/build-data/        データ生成スクリプト
│   ├─ fetch.ts               原典データのダウンロード（data/raw/ へ。git 管理外）
│   ├─ build-kanji-classes.ts 教育・常用・JIS 水準 → kanji-classes.json
│   └─ build-aj1-variants.ts  IVD + CMap → aj1-variants.json
├─ scripts/icons/             アイコンの元絵（source.png）と生成スクリプト
├─ .github/workflows/         GitHub Actions（CI、データ生成の差分チェック）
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
│   │   └─ search.ts          正規化と位置対応表、照合
│   ├─ data/                  生成済み JSON（コミットする）
│   └─ shared/messages.ts     サイドパネル ↔ Content Script のメッセージ型
├─ entrypoints/               WXT のエントリポイント
│   ├─ background.ts
│   ├─ content/               抽出・ハイライト・ページ内ポップアップ
│   ├─ sidepanel/             UI
│   └─ offscreen/             クリップボード用
├─ tests/
│   ├─ unit/
│   ├─ fixtures/              テスト用 HTML（ルビ、Shadow DOM、iframe、絵文字など）
│   └─ e2e/
├─ docs/store/                Chrome ウェブストアの掲載情報の下書きと画像
├─ PRIVACY.md                 プライバシーポリシー
├─ CONTRIBUTING.md            Issues の受け付け方（対応は可能な範囲で）と、pull request を受け付けないこと
└─ THIRD_PARTY_NOTICES.md
```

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
- 性能: 100 万文字のページでも、分析 188 ms・ハイライト 143 ms・検索 307 ms だったので、分割処理は入れなかった（spec 10 章「性能の計測」）。計測で、前の要求への応答が後から届いて古い結果が一瞬表示される問題が見つかり、要求に番号を付けて直した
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

## 4. 開発のコツ

- **コマンド**: `npm run build` / `npm test` / `npm run compile`（型チェック）。使い方は冒頭の「[動かし方](#動かし方)」を参照
- **Windows で Vitest が失敗する場合**: 「動かし方」の B を参照（ドライブ名を大文字の `C:` にする）
- **TypeScript 7** は `@types/*` を自動で読み込まないため、`tsconfig.json` の `types` に `chrome` を指定している

- **サイドパネルのテスト**: Playwright ではサイドパネルを直接操作しにくい。`chrome-extension://<id>/sidepanel.html?tabId=<n>` を通常のタブとして開けるようにしておくと、E2E テストと手動デバッグが楽になる
- **Content Script のデバッグ**: DevTools の Console で実行コンテキストを拡張機能に切り替えると、`CSS.highlights` などの状態を確認できる
- **データの更新**: IVD と Unihan の新版が出たら `scripts/build-data` を再実行し、生成された JSON の差分をレビューしてからコミットする
- **正規化の禁止**: 入力テキストや検索語に `normalize()` をかけない（spec 4.2 補足）。検索の正規化は独自の対応表で行う
