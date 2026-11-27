// Offscreen Document（reason: CLIPBOARD）。navigator.clipboard が使えなかったときのコピー（spec 8.3）。
// Offscreen Document はフォーカスを持てないので、navigator.clipboard ではなく execCommand("copy") を使う。

import type { ClipboardMessage } from "@/src/shared/messages";

chrome.runtime.onMessage.addListener((msg: ClipboardMessage, _sender, sendResponse) => {
  if (msg?.type !== "offscreenCopy") return;
  const textarea = document.createElement("textarea");
  textarea.value = msg.text;
  document.body.append(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    textarea.remove();
  }
  sendResponse(ok);
});
