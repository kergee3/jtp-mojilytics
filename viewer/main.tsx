import { render } from "preact";
import { App } from "./App";
import { applyWidth, loadWidth } from "./width";
import { applyTextSize, loadTextSize } from "./text-size";
import "./style.css";

// 覚えている表示の幅と文字サイズを、最初に描く前に当てる（標準で描いてから変わらないように）
applyWidth(loadWidth(), false);
applyTextSize(loadTextSize(), false);

render(<App />, document.getElementById("app")!);
