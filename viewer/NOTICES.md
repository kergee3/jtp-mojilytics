# Third-party notices（mojilytics ビューアー）

mojilytics ビューアー（ファイルビューアーの Web アプリ。[docs/viewer-spec.md](https://github.com/kergee3/jtp-mojilytics/blob/main/docs/viewer-spec.md)）に含めているソフトウェアと、そのライセンスです。ビルドのときに、ライセンスの全文と合わせてビューアーの `licenses.html` にします（`viewer/vite.config.ts`）。拡張機能のものは [THIRD_PARTY_NOTICES.md](https://github.com/kergee3/jtp-mojilytics/blob/main/THIRD_PARTY_NOTICES.md) にあります。

## ビューアーに含めているソフトウェア

| ソフトウェア | 用途 | ライセンス |
|-------------|------|-----------|
| [PDF.js](https://mozilla.github.io/pdf.js/)（pdfjs-dist） | PDF の文字の取り出し | Apache License 2.0, Copyright 2024 Mozilla Foundation |
| [Adobe CMap](https://github.com/adobe-type-tools/cmap-resources)（pdfjs-dist に含まれる日本語の CMap、`pdf/cmaps/*.bcmap`） | PDF の日本語の文字コードの変換 | BSD 3-Clause License, Copyright 1990-2009 Adobe Systems Incorporated |
| [marked](https://marked.js.org/) | Markdown の整形 | MIT License, Copyright (c) 2018+, MarkedJS, Copyright (c) 2011-2018, Christopher Jeffrey。元にした Markdown（Markdown.pl）は BSD 3-Clause License, Copyright © 2004, John Gruber |
| [DOMPurify](https://github.com/cure53/DOMPurify) | Markdown の中の HTML の無害化 | Apache License 2.0 と Mozilla Public License 2.0 から Apache License 2.0 を選ぶ, (c) Cure53 and other contributors |
| [Preact](https://preactjs.com/) | 画面の UI | MIT License, Copyright (c) 2015-present Jason Miller |

ビューアーのアイコンは、拡張機能と同じもの（この拡張機能のライセンスに従う）です。
