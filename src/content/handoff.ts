// ビューアーのタブで、パネルから届いたファイルをページに渡す（spec 3.7。2.2.0 から）。
// ページがビューアーであること（印の meta と URL の番号）を確かめ、受け渡しの版を選んで window.postMessage で渡し、
// ビューアーが表示し終えたという返事を待つ。約束の型は src/bridge/handoff.ts（ビューアーと共有）

import {
  chooseProtocol,
  handoffToken,
  isViewerToHandoff,
  parseProtocols,
  VIEWER_META_NAME,
  type HandoffImage,
  type HandoffToViewer,
} from "@/src/bridge/handoff";
import { decodeBase64 } from "@/src/shared/base64";
import { HANDOFF_TIMEOUT_MS, type ContentToPanel, type PanelToContent } from "@/src/shared/messages";

type HandoffRequest = Extract<PanelToContent, { type: "handoff" }>;
type HandoffResultMessage = Extract<ContentToPanel, { type: "handoffResult" }>;

export async function deliverHandoff(msg: HandoffRequest, timeoutMs = HANDOFF_TIMEOUT_MS): Promise<HandoffResultMessage> {
  const reply = (result: HandoffResultMessage["result"], message?: string): HandoffResultMessage => ({
    type: "handoffResult",
    token: msg.token,
    result,
    ...(message !== undefined ? { message } : {}),
  });
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${VIEWER_META_NAME}"]`);
  if (!meta) return reply("notViewer", "ビューアーの印（meta）がありません");
  if (handoffToken(location.hash) !== msg.token) return reply("notViewer", "URL の番号が違います");
  const protocol = chooseProtocol(parseProtocols(meta.content));
  if (protocol === null) return reply("protocol", `ビューアーの受け渡しの版: ${meta.content}`);

  const data = await decodeBase64(msg.data);
  const images: HandoffImage[] | undefined = msg.images && (await Promise.all(msg.images.map(async (i) => ({ ...i, data: await decodeBase64(i.data) }))));
  return new Promise((resolve) => {
    const finish = (result: HandoffResultMessage) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(result);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || !isViewerToHandoff(e.data) || e.data.token !== msg.token) return;
      finish(e.data.ok ? reply("shown") : reply("failed", e.data.message));
    };
    const timer = setTimeout(() => finish(reply("timeout")), timeoutMs);
    window.addEventListener("message", onMessage);
    const handoff: HandoffToViewer = {
      type: "mojilytics:handoff",
      protocol,
      token: msg.token,
      name: msg.name,
      mimeType: msg.mimeType,
      data,
      ...(images && { images }),
    };
    // 中身は写さずにページへ移す（Content Script の側は空になる）
    window.postMessage(handoff, location.origin, [data, ...(images ?? []).map((i) => i.data)]);
  });
}
