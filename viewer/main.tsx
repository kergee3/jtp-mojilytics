import { render } from "preact";
import { App } from "./App";
import { applyWidth, loadWidth } from "./width";
import "./style.css";

// 覚えている表示の幅を、最初に描く前に当てる（標準の幅で描いてから広がらないように）
applyWidth(loadWidth(), false);

render(<App />, document.getElementById("app")!);
