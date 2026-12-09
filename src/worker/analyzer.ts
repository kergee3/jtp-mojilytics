// 解析 Worker（spec 2 章・9.8）。サイドパネルが起動し、kuromoji.js の辞書と winkNLP の英語モデルを読み込んで持つ。
// 辞書とモデルはパネルを開いている間だけメモリに置く（パネルを閉じると Worker ごと解放される）。
//
// 解析はブロックの区切りで進め（analyzeSteps）、進捗を送るたびにイベントループに戻って次のメッセージを受け取る。
// 新しい要求が来ていたら、古い要求の解析は打ち切る。

import { TokenizerBuilder } from "@patdx/kuromoji";
import winkNLP from "wink-nlp";
import model from "wink-eng-lite-web-model";
import { gzipDictionaryLoader } from "./dict-loader";
import { analyzeSteps, type Analyzers } from "@/src/core/word/analyze";
import { transferables } from "@/src/core/word/token-table";
import type { PanelToWorker, WorkerToPanel } from "@/src/shared/messages";

/** ビルドのときに wxt.config.ts の define で埋め込む、解析器とモデルの版 */
declare const __ANALYZER_VERSIONS__: Record<string, string>;

const post = (msg: WorkerToPanel, transfer: Transferable[] = []) => self.postMessage(msg, { transfer });

let ready: Promise<Analyzers> | null = null;
/** 最新の解析の要求の番号。これと違う番号の解析は打ち切る */
let latestSeq = -1;

async function init(dictUrl: string): Promise<Analyzers> {
  const t0 = performance.now();
  const [ja, en] = await Promise.all([
    new TokenizerBuilder({ loader: gzipDictionaryLoader(dictUrl) }).build(),
    Promise.resolve().then(() => winkNLP(model)),
  ]);
  post({ type: "ready", versions: __ANALYZER_VERSIONS__, loadMs: Math.round(performance.now() - t0) });
  return { ja, en };
}

/** イベントループに戻り、届いているメッセージ（新しい要求）を受け取れるようにする */
const yieldToEvents = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function analyze(seq: number, extractionId: number, text: string): Promise<void> {
  // 辞書を読み込めなかったときは、そのことを init の error で知らせているので、ここでは何も送らない
  const analyzers = await ready!.catch(() => null);
  if (!analyzers || seq !== latestSeq) return;
  const t0 = performance.now();
  const steps = analyzeSteps(text, analyzers, extractionId);
  for (;;) {
    const r = steps.next();
    if (r.done) {
      post({ type: "result", seq, table: r.value, elapsedMs: Math.round(performance.now() - t0) }, transferables(r.value));
      return;
    }
    post({ type: "progress", seq, done: r.value.done, total: r.value.total });
    await yieldToEvents();
    if (seq !== latestSeq) return; // 新しい要求が来たので打ち切る
  }
}

self.onmessage = (e: MessageEvent<PanelToWorker>) => {
  const msg = e.data;
  switch (msg.type) {
    case "init":
      // 2 回目以降の init は、最初の読み込みを使い回す
      ready ??= init(msg.dictUrl).catch((err: unknown) => {
        ready = null; // 「再読み込み」で読み込み直せるようにする
        post({ type: "error", message: `辞書を読み込めませんでした: ${err instanceof Error ? err.message : String(err)}` });
        throw err;
      });
      ready.catch(() => {});
      break;
    case "analyze":
      latestSeq = msg.seq;
      if (!ready) {
        post({ type: "error", seq: msg.seq, message: "辞書を読み込んでいません" });
        break;
      }
      analyze(msg.seq, msg.extractionId, msg.text).catch((err: unknown) => {
        post({ type: "error", seq: msg.seq, message: `解析に失敗しました: ${err instanceof Error ? err.message : String(err)}` });
      });
      break;
  }
};
