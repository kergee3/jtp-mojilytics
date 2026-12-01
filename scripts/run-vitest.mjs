// 単体テスト（vitest）を、Windows のドライブ文字を大文字にそろえたカレントディレクトリで起動する（npm test から使う）。
//
// VS Code などでフォルダーを c:\ で開くと、カレントディレクトリのドライブ文字が小文字になる。すると vitest の
// ワーカーは file:///c:/… から、テストファイルの import "vitest" は file:///C:/… から読み込まれ、Node は別の
// モジュールとして扱う。テストファイルの describe が初期化されていない方を使うため、すべてのファイルが
// 「Cannot read properties of undefined (reading 'config')」で失敗する（vitest 5.1.2 で確認）。
// Windows 以外ではパスを変えないので、そのまま vitest を起動するのと同じ。

import { spawnSync } from "node:child_process";
import { join } from "node:path";

const cwd = process.cwd().replace(/^[a-z](?=:)/, (d) => d.toUpperCase());
const cli = join(cwd, "node_modules", "vitest", "vitest.mjs");
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
