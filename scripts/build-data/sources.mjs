// 原典データの取得元。バージョンを固定し、更新するときはここを変えて data:fetch → data:build を再実行する。
export const SOURCES = {
  unihan: {
    file: "Unihan.zip",
    url: "https://www.unicode.org/Public/18.0.0/ucd/Unihan.zip",
    version: "Unicode 18.0.0",
    license: "Unicode License v3",
  },
  ivd: {
    file: "IVD_Sequences.txt",
    url: "https://www.unicode.org/ivd/data/2026-08-03/IVD_Sequences.txt",
    version: "IVD 2026-08-03",
    license: "Unicode License v3",
  },
  cmap: {
    file: "UniJIS2004-UTF32-H",
    url: "https://raw.githubusercontent.com/adobe-type-tools/cmap-resources/fbc57bbc41d47e2e7ca49988106e110d551f59e1/Adobe-Japan1-7/CMap/UniJIS2004-UTF32-H",
    version: "Adobe-Japan1-7 (cmap-resources fbc57bb)",
    license: "BSD-3-Clause",
  },
  // 学年別漢字配当表（平成10年告示・平成20年告示と同じ 1,006 字）。平成29年告示の変更は build.mjs で適用する
  haitou: {
    file: "mext-haitou-h10.htm",
    url: "https://www.mext.go.jp/a_menu/shotou/cs/1319951.htm",
    version: "文部科学省 学年別漢字配当表（平成10年告示）",
    license: "告示（著作権法第13条により権利の目的とならない）",
  },
};
