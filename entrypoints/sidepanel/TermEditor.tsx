// 用語辞書の編集画面（spec 14.1）。設定画面の「用語辞書」の「編集」から開く。
// テキスト欄で編集し、「保存」で chrome.storage.local に保存する（保存すると、解析し直さずに単語のタブを数え直す）。

import { useMemo, useRef, useState } from "preact/hooks";
import { parseDictionary } from "@/src/core/word/terms";

/** 重複などの知らせを、いくつまで表示するか */
const MAX_ISSUES = 20;

interface Props {
  /** 保存してある辞書のテキスト */
  text: string;
  onSave: (text: string) => void;
  onClose: () => void;
}

export function TermEditor({ text, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(text);
  const dict = useMemo(() => parseDictionary(draft), [draft]);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lines = draft === "" ? 0 : draft.split(/\r\n|\r|\n/).length - (draft.endsWith("\n") ? 1 : 0);

  /** 「ファイルから追加」: テキスト欄の末尾に足す（保存するまで反映しない） */
  const addFile = async (file: File) => {
    setFileError(null);
    try {
      const added = (await file.text()).replace(/^﻿/, "");
      setDraft((d) => (d === "" || d.endsWith("\n") ? d : `${d}\n`) + added);
    } catch {
      setFileError(`「${file.name}」を読み込めませんでした`);
    }
  };

  /** 「ファイルに保存」: テキスト欄の内容を mojilytics-terms.txt に保存する */
  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([draft], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "mojilytics-terms.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <section class="settings term-editor" data-testid="term-editor">
      <header>
        <h2>用語辞書</h2>
        <div class="header-buttons">
          <button onClick={() => onSave(draft)} disabled={dict.overLimit !== null} data-testid="term-save">
            保存
          </button>
          <button onClick={onClose} data-testid="term-cancel">
            取り消し
          </button>
        </div>
      </header>
      <p class="note">
        1 行に 1 つの用語を書きます。最初が代表の表記で、続けて別の表記を「,」で区切ります。単語のタブで、別の表記も代表の表記として数えます。
        「#」で始まる行は注釈です。全角・半角と、英字の大文字・小文字は区別しません。
      </p>
      <pre class="term-example" aria-label="書き方の例">{"# 略語と正式名\nAI, artificial intelligence, 人工知能\nlearning analytics, ラーニングアナリティクス\n教育政策"}</pre>
      <textarea
        class="term-text"
        aria-label="用語辞書"
        spellcheck={false}
        value={draft}
        onInput={(e) => setDraft((e.target as HTMLTextAreaElement).value)}
        data-testid="term-text"
      />
      <p class="note" role="status" data-testid="term-count">
        {lines.toLocaleString("ja-JP")} 行・{dict.terms.length.toLocaleString("ja-JP")} 用語（表記 {dict.formCount.toLocaleString("ja-JP")}）
      </p>
      {dict.overLimit && (
        <p class="error" role="alert" data-testid="term-over-limit">
          {dict.overLimit}。保存できません。
        </p>
      )}
      {dict.issues.length > 0 && (
        <div class="term-issues" data-testid="term-issues">
          <p class="note">次の表記は、前の行と重なるので数えません。</p>
          <ul>
            {dict.issues.slice(0, MAX_ISSUES).map((issue) => (
              <li key={`${issue.line}-${issue.message}`}>
                {issue.line} 行目: {issue.message}
              </li>
            ))}
          </ul>
          {dict.issues.length > MAX_ISSUES && <p class="note">ほか {(dict.issues.length - MAX_ISSUES).toLocaleString("ja-JP")} 件</p>}
        </div>
      )}
      <p class="term-files">
        <button onClick={() => fileInput.current?.click()} data-testid="term-add-file">
          ファイルから追加
        </button>
        <button onClick={saveFile} data-testid="term-save-file">
          ファイルに保存
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".txt,text/plain"
          hidden
          onChange={(e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (file) void addFile(file);
            input.value = "";
          }}
          data-testid="term-file"
        />
      </p>
      {fileError && (
        <p class="error" role="alert">
          {fileError}
        </p>
      )}
      <p class="note">
        「ファイルから追加」は、テキストファイル（UTF-8）の内容をテキスト欄の末尾に足します。用語辞書はこのパソコンの中にだけ保存し、ほかのパソコンとは同期しません。ほかのパソコンへは「ファイルに保存」したファイルで移してください。
      </p>
    </section>
  );
}
