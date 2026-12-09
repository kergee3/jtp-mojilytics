// 解析 Worker の起動とやり取り（spec 12.5）。wordlytics の entrypoints/sidepanel/analyzer-client.ts から流用し、
// パネルを開いたときではなく、単語かフレーズのタブを初めて開いたとき（start()）に起動するようにした。
// 起動した Worker は、パネルを閉じるまで止めない。

import type { PanelToWorker, WorkerToPanel } from "@/src/shared/messages";

export type AnalyzerStatus =
  /** まだ起動していない */
  | { state: "off" }
  | { state: "loading" }
  | { state: "ready"; versions: Record<string, string>; loadMs: number }
  | { state: "error"; message: string };

export class AnalyzerClient {
  private worker: Worker | null = null;
  private listeners = new Set<(msg: WorkerToPanel) => void>();
  status: AnalyzerStatus = { state: "off" };

  get started(): boolean {
    return this.worker !== null;
  }

  /** Worker を起動し、辞書の読み込みを始める。起動していれば何もしない */
  start(): void {
    if (this.worker) return;
    this.worker = this.spawn(initialDictUrl());
  }

  private spawn(dictUrl = chrome.runtime.getURL("/dict/")): Worker {
    this.status = { state: "loading" };
    const worker = new Worker(new URL("../../src/worker/analyzer.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerToPanel>) => {
      const msg = e.data;
      if (msg.type === "ready") this.status = { state: "ready", versions: msg.versions, loadMs: msg.loadMs };
      else if (msg.type === "error" && msg.seq === undefined) this.status = { state: "error", message: msg.message };
      for (const l of this.listeners) l(msg);
    };
    worker.onerror = (e) => {
      this.status = { state: "error", message: `解析の準備に失敗しました: ${e.message}` };
      for (const l of this.listeners) l({ type: "error", message: this.status.message });
    };
    worker.postMessage({ type: "init", dictUrl } satisfies PanelToWorker);
    return worker;
  }

  /** 辞書の読み込みに失敗したとき、Worker を作り直して読み込み直す */
  restart(): void {
    this.worker?.terminate();
    this.worker = this.spawn();
    for (const l of this.listeners) l({ type: "progress", seq: -1, done: 0, total: 0 });
  }

  /** 起動していなければ何もしない */
  send(msg: PanelToWorker): void {
    this.worker?.postMessage(msg);
  }

  subscribe(listener: (msg: WorkerToPanel) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/**
 * 最初に読み込む辞書の場所。E2E テスト用のビルドだけ、URL の ?dictUrl= で変えられる（辞書の読み込みの失敗と
 * 「再読み込み」を確かめるため）。「再読み込み」では常にパッケージの辞書を読む
 */
function initialDictUrl(): string | undefined {
  if (import.meta.env.MODE !== "e2e") return undefined;
  return new URLSearchParams(location.search).get("dictUrl") ?? undefined;
}
