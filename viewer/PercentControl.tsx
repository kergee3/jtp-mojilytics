// ツールバーの大きさの操作（viewer-spec 3.1）。「−」「割合の欄」「+」を並べる。PDF のページ表示ではページの拡大、ほかの表示では
// 本文の文字サイズに使い、どの表示でも同じ形・同じ場所にする。欄に数を入れて Enter で変え、Esc で元に戻す

import { useState } from "preact/hooks";
import { ZoomInIcon, ZoomOutIcon } from "./icons";

export function PercentControl(props: {
  /** グループの読み上げの名前（「拡大」「文字サイズ」） */
  label: string;
  percent: number;
  min: number;
  max: number;
  /** 「−」「+」のツールチップと名前 */
  names: { out: string; in: string; input: string };
  onStep: (direction: 1 | -1) => void;
  onSet: (percent: number) => void;
  parse: (input: string) => number | null;
  /** テストの名前の頭（zoom なら zoom-out・zoom-input・zoom-in） */
  testId: string;
}) {
  const [input, setInput] = useState<string | null>(null);
  return (
    <div class="percent-control" role="group" aria-label={props.label}>
      <button
        class="icon-button"
        disabled={props.percent <= props.min}
        onClick={() => props.onStep(-1)}
        aria-label={props.names.out}
        data-tip={props.names.out}
        data-testid={`${props.testId}-out`}
      >
        <ZoomOutIcon />
      </button>
      <form
        class="percent-form"
        onSubmit={(e) => {
          e.preventDefault();
          const el = e.currentTarget.querySelector("input")!;
          const value = props.parse(el.value);
          setInput(null);
          if (value) props.onSet(value);
          el.blur();
        }}
      >
        <input
          class="percent-input"
          type="text"
          inputMode="numeric"
          value={input ?? `${Math.round(props.percent)}%`}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => setInput(e.currentTarget.value)}
          onBlur={() => setInput(null)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            setInput(null);
            e.currentTarget.blur();
          }}
          aria-label={`${props.names.input}（%。入れて Enter で変える）`}
          title={`${props.names.input}を入れて Enter で変える`}
          data-testid={`${props.testId}-input`}
        />
      </form>
      <button
        class="icon-button"
        disabled={props.percent >= props.max}
        onClick={() => props.onStep(1)}
        aria-label={props.names.in}
        data-tip={props.names.in}
        data-testid={`${props.testId}-in`}
      >
        <ZoomInIcon />
      </button>
    </div>
  );
}
