import { createHash } from "node:crypto";
import type { AgentTimelineItem } from "./paseo-types";

/** Tail identity survives added tool/plugin rows and bounded timeline fetches. Fail closed on changes. */
export function conversationKey(timeline: readonly AgentTimelineItem[]): string | null {
  const messages = timeline.filter((item) =>
    item.type === "user_message" || item.type === "assistant_message").slice(-2);
  if (messages.at(-1)?.type !== "assistant_message") return null;
  const identity = messages.map((item) => {
    if (item.type !== "user_message" && item.type !== "assistant_message") return null;
    return [item.type, item.text, item.messageId ?? null,
      item.type === "user_message" ? item.clientMessageId ?? null : null];
  });
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}
