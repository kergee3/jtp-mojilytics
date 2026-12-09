# Third-party notices

mojilytics には、次のデータ・ソフトウェア・辞書を含めています。ソフトウェアのライセンスの全文は、拡張機能に入れているライセンス表記のページ（`licenses.html`。設定の「このデータについて」から開く）にも載せています。

## 文字のデータ

`src/data/` の文字データは、次の資料から `scripts/build-data/` で生成しています。

| 資料 | 版 | ライセンス |
|------|----|-----------|
| Unicode Han Database (Unihan) — `kJis0`, `kJIS0213`, `kJoyoKanji`, `kJinmeiyoKanji`, `kJapaneseNewVariant`, `kJapaneseOldVariant` | Unicode 18.0.0 | [Unicode License v3](https://www.unicode.org/license.txt) |
| Ideographic Variation Database (`IVD_Sequences.txt`, Adobe-Japan1 collection) | 2026-08-03 | [Unicode License v3](https://www.unicode.org/license.txt) |
| Adobe CMap `UniJIS2004-UTF32-H` (Adobe-Japan1-7, [cmap-resources](https://github.com/adobe-type-tools/cmap-resources)) | fbc57bb | BSD-3-Clause, Copyright © Adobe |
| 文部科学省「学年別漢字配当表」（平成10年告示）と「小学校学習指導要領（平成29年告示）解説 国語編」 | — | 告示（著作権法第13条） |

字形の表示には Google Fonts の [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) / [Noto Serif JP](https://fonts.google.com/noto/specimen/Noto+Serif+JP)（SIL Open Font License 1.1）を実行時に読み込みます。

## 拡張機能に含めているソフトウェア

| ソフトウェア | 用途 | ライセンス |
|-------------|------|-----------|
| [@patdx/kuromoji](https://github.com/patdx/kuromoji.js)（[kuromoji.js](https://github.com/takuyaa/kuromoji.js) のフォーク） | 日本語の形態素解析 | Apache License 2.0, Copyright 2014 Takuya Asano, Copyright 2010-2014 Atilika Inc. and contributors |
| [winkNLP](https://winkjs.org/wink-nlp/)（wink-nlp） | 英語の単語分割・品詞・見出し語 | MIT License, Copyright (c) 2017-25 GRAYPE Systems Private Limited |
| [wink-eng-lite-web-model](https://github.com/winkjs/wink-eng-lite-web-model) | winkNLP の英語モデル | MIT License, Copyright (c) 2017-20 GRAYPE Systems Private Limited |
| [Preact](https://preactjs.com/) | サイドパネルの UI | MIT License, Copyright (c) 2015-present Jason Miller |
| [WXT](https://wxt.dev/)（実行時の小さな補助コード） | 拡張機能の枠組み | MIT License, Copyright (c) Aaron Klinker |

MIT License の全文: https://opensource.org/license/mit

## 辞書のデータ

日本語の解析には、kuromoji.js に含まれる mecab-ipadic-2.7.0-20070801 の辞書（`dict/*.dat.gz`）を使っています。mecab-ipadic の著作権表示と許諾の条件は次のとおりです（kuromoji.js の `NOTICE.md` から転記）。

### mecab-ipadic-2.7.0-20070801

```
Copyright 2000, 2001, 2002, 2003 Nara Institute of Science
and Technology.  All Rights Reserved.

Use, reproduction, and distribution of this software is permitted.
Any copy of this software, whether in its original form or modified,
must include both the above copyright notice and the following
paragraphs.

Nara Institute of Science and Technology (NAIST),
the copyright holders, disclaims all warranties with regard to this
software, including all implied warranties of merchantability and
fitness, in no event shall NAIST be liable for
any special, indirect or consequential damages or any damages
whatsoever resulting from loss of use, data or profits, whether in an
action of contract, negligence or other tortuous action, arising out
of or in connection with the use or performance of this software.

A large portion of the dictionary entries
originate from ICOT Free Software.  The following conditions for ICOT
Free Software applies to the current dictionary as well.

Each User may also freely distribute the Program, whether in its
original form or modified, to any third party or parties, PROVIDED
that the provisions of Section 3 ("NO WARRANTY") will ALWAYS appear
on, or be attached to, the Program, which is distributed substantially
in the same form as set out herein and that such intended
distribution, if actually made, will neither violate or otherwise
contravene any of the laws and regulations of the countries having
jurisdiction over the User or the intended distribution itself.

NO WARRANTY

The program was produced on an experimental basis in the course of the
research and development conducted during the project and is provided
to users as so produced on an experimental basis.  Accordingly, the
program is provided without any warranty whatsoever, whether express,
implied, statutory or otherwise.  The term "warranty" used herein
includes, but is not limited to, any warranty of the quality,
performance, merchantability and fitness for a particular purpose of
the program and the nonexistence of any infringement or violation of
any right of any third party.

Each user of the program will agree and understand, and be deemed to
have agreed and understood, that there is no warranty whatsoever for
the program and, accordingly, the entire risk arising from or
otherwise connected with the program is assumed by the user.

Therefore, neither ICOT, the copyright holder, or any other
organization that participated in or was otherwise related to the
development of the program and their respective officials, directors,
officers and other employees shall be held liable for any and all
damages, including, without limitation, general, special, incidental
and consequential damages, arising out of or otherwise in connection
with the use or inability to use the program or any product, material
or result produced or otherwise obtained by using the program,
regardless of whether they have been advised of, or otherwise had
knowledge of, the possibility of such damages at any time during the
project or thereafter.  Each user will be deemed to have agreed to the
foregoing by his or her commencement of use of the program.  The term
"use" as used herein includes, but is not limited to, the use,
modification, copying and distribution of the program and the
production of secondary products from the program.

In the case where the program, whether in its original form or
modified, was distributed or delivered to or received by a user from
any person, organization or entity other than ICOT, unless it makes or
grants independently of ICOT any specific warranty to the user in
writing, such person, organization or entity, will also be exempted
from and not be held liable to the user for any such damages as noted
above as far as the program is concerned.
```
