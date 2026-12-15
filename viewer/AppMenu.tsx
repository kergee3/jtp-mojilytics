// ツールバーの左端の mojilytics のアイコンのメニュー（viewer-spec 3.1）。押すか Alt+M（Mac は Ctrl+Option+M）で開き、
// ファイルを開く（Alt+O。Mac は Ctrl+Option+O）・貼り付けて開く（Ctrl+V）と、このアプリについて・ライセンス表記・
// プライバシーポリシー・ストアへのリンクを並べる。キーは Chrome のショートカットと重ならないものにした（Ctrl+O は Chrome の
// 「ファイルを開く」）。メニューと「このアプリについて」は data-mojilytics-ui の中に置き、mojilytics は数えない

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { OpenFileIcon, PasteIcon } from "./icons";

const REPO_URL = "https://github.com/kergee3/jtp-mojilytics";
const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md#ファイルビューアー`;
const STORE_URL = "https://chromewebstore.google.com/detail/mojilytics/epcmppfebmjfkbknhhleepkcfelpglmf";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** キーの表示と aria-keyshortcuts。Windows・Linux は Alt、Mac は Ctrl+Option（Web ページの accesskey と同じ決まり） */
export const SHORTCUTS = IS_MAC
  ? { menu: ["⌃⌥M", "Control+Alt+M"], open: ["⌃⌥O", "Control+Alt+O"], paste: ["⌘V", "Meta+V"] }
  : { menu: ["Alt+M", "Alt+M"], open: ["Alt+O", "Alt+O"], paste: ["Ctrl+V", "Control+V"] };

/** そのキーか。字ではなくキーの位置（code）で見る（Mac の Option は字を変えるため） */
const isShortcut = (e: KeyboardEvent, code: string) =>
  e.code === code && !e.shiftKey && !e.metaKey && (IS_MAC ? e.ctrlKey && e.altKey : e.altKey && !e.ctrlKey);

export function AppMenu({ onOpenFile, onPaste }: { onOpenFile: () => void; onPaste: () => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const about = useRef<HTMLDialogElement>(null);
  const latest = useRef({ open, onOpenFile });
  latest.current = { open, onOpenFile };
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const close = (focusButton: boolean) => {
    setOpen(false);
    if (focusButton) button.current?.focus();
  };

  // 開いたら最初の項目に移る
  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);

  // メニューの外を押したら閉じる（描くのと同時に受け始める。開いた直後に押しても閉じる）
  useLayoutEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  // Alt+M でメニューを開く・閉じる。Alt+O でファイルを開く（どこにフォーカスがあっても）。ページを開いた直後から受ける
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      if (isShortcut(e, "KeyM")) {
        e.preventDefault();
        if (about.current?.open) return;
        if (latest.current.open) close(true);
        else setOpen(true);
      } else if (isShortcut(e, "KeyO")) {
        e.preventDefault();
        setOpen(false);
        about.current?.close();
        latest.current.onOpenFile();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** メニューの中のキー: ↑ ↓ Home End で移る。Esc で閉じてボタンに戻る。Tab で閉じる */
  const onMenuKey = (e: KeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const move = (i: number) => {
      e.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(list.length - 1);
    else if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab") setOpen(false);
    else if (e.key === " " && document.activeElement instanceof HTMLAnchorElement) {
      e.preventDefault();
      document.activeElement.click();
    }
  };

  const act = (action: () => void) => () => {
    close(false);
    action();
  };

  return (
    <div class="app-menu">
      <button
        ref={button}
        class="icon-button app-menu-button"
        aria-label="メニュー"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="app-menu-list"
        aria-keyshortcuts={SHORTCUTS.menu[1]}
        data-tip={`メニュー（${SHORTCUTS.menu[0]}）`}
        onClick={() => (open ? close(true) : setOpen(true))}
        data-testid="app-menu"
      >
        <img src="./icon/32.png" alt="" width={24} height={24} />
      </button>
      {open && (
        <div ref={menu} id="app-menu-list" class="app-menu-list" role="menu" aria-label="メニュー" onKeyDown={onMenuKey} data-testid="app-menu-list">
          <button role="menuitem" tabIndex={-1} aria-keyshortcuts={SHORTCUTS.open[1]} onClick={act(onOpenFile)} data-testid="open-file">
            <OpenFileIcon />
            ファイルを開く
            <span class="shortcut" aria-hidden="true">
              {SHORTCUTS.open[0]}
            </span>
          </button>
          <button role="menuitem" tabIndex={-1} aria-keyshortcuts={SHORTCUTS.paste[1]} onClick={act(onPaste)} data-testid="open-paste">
            <PasteIcon />
            貼り付けて開く
            <span class="shortcut" aria-hidden="true">
              {SHORTCUTS.paste[0]}
            </span>
          </button>
          <div role="separator" />
          <button role="menuitem" tabIndex={-1} onClick={act(() => about.current?.showModal())} data-testid="menu-about">
            このアプリについて
          </button>
          <a role="menuitem" tabIndex={-1} href="./licenses.html" target="_blank" rel="noopener" onClick={() => close(false)}>
            ライセンス表記
          </a>
          <a role="menuitem" tabIndex={-1} href={PRIVACY_URL} target="_blank" rel="noopener" onClick={() => close(false)}>
            プライバシーポリシー
          </a>
          <a role="menuitem" tabIndex={-1} href={STORE_URL} target="_blank" rel="noopener" onClick={() => close(false)}>
            mojilytics（Chrome ウェブストア）
          </a>
        </div>
      )}
      <dialog
        ref={about}
        class="about"
        aria-labelledby="about-title"
        // 閉じたらメニューのボタンに戻る（開いたときの項目は、メニューを閉じたので無い）
        onClose={() => button.current?.focus()}
        // 外側（背景）を押しても閉じる
        onClick={(e) => e.target === about.current && about.current?.close()}
        data-testid="about"
      >
        <h2 id="about-title">
          <img src="./icon/32.png" alt="" width={24} height={24} />
          mojilytics ビューアー
        </h2>
        <p>
          テキスト・Markdown・PDF・Word（.docx）のファイルや、コピーした文字・Web ページや Word からコピーした内容を、Web
          ページとして表示する Web アプリです。Chrome の拡張機能「mojilytics」と組み合わせて、文字種・漢字分類・単語・フレーズの分析、ハイライト、検索に使います。
        </p>
        <ul>
          <li>
            ファイルは画面にドロップするか、メニューの「ファイルを開く」（{SHORTCUTS.open[0]}）で開きます。コピーした内容は {SHORTCUTS.paste[0]}{" "}
            で開けます。
          </li>
          <li>
            Chrome で開いた PDF は、mojilytics のパネルの「ビューアーで開く」で、このビューアーに渡せます。PDF は元のページの見た目のまま表示し、ページの上の字にハイライトが付きます。「テキスト」の表示にも切り替えられます。
          </li>
          <li>表示したら、mojilytics のアイコンをクリックすると、普通の Web ページと同じく分析できます。</li>
          <li>ファイルはこのブラウザーの中で表示するだけで、どこにも送りません。</li>
        </ul>
        <p>mojilytics は、Chrome ウェブストアから Chrome に追加できます。</p>
        <p>
          <a href={STORE_URL} target="_blank" rel="noopener" data-testid="about-store">
            mojilytics（Chrome ウェブストア）
          </a>
        </p>
        <form method="dialog">
          <button class="about-close" autofocus data-testid="about-close">
            閉じる
          </button>
        </form>
      </dialog>
    </div>
  );
}
