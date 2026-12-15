// 表示の設定（表示幅・PDF の表示。viewer-spec 3.3・docs/viewer-page-view.md 3.9）。選んだものを <html> の data 属性で CSS に伝え、
// このビューアーの出どころの localStorage に覚える。既定のものを選んだときは、属性も覚えたものも消す

export interface StoredChoice<T extends string> {
  /** 覚えているもの（覚えていない・読めないときは既定） */
  load(): T;
  /** 画面に当て、remember なら覚える。覚えられなくても、このタブでは選んだもので表示する */
  apply(value: T, remember: boolean): void;
}

/** key は localStorage の名前、attr は <html> の dataset の名前（width なら data-width） */
export function storedChoice<T extends string>(key: string, attr: string, values: readonly T[], fallback: T): StoredChoice<T> {
  const isValue = (value: unknown): value is T => values.includes(value as T);
  return {
    load() {
      try {
        const value = localStorage.getItem(key);
        return isValue(value) ? value : fallback;
      } catch {
        // 保存領域が使えない設定（サイトのデータをブロックしているなど）
        return fallback;
      }
    },
    apply(value, remember) {
      if (value === fallback) delete document.documentElement.dataset[attr];
      else document.documentElement.dataset[attr] = value;
      if (!remember) return;
      try {
        if (value === fallback) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        // 覚えられないときは、次に開いたときに既定に戻るだけ
      }
    },
  };
}
