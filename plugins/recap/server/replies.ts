import type { RpcInput } from "@getpaseo/plugin";
import { recapReplyRpc, type StoredRecap } from "../shared/recap";
import { needsReplyConfirmation } from "../shared/reply-safety";
import { conversationKey } from "./conversation-key";
import type { AgentTimelineItem } from "./paseo-types";

interface ReplyDeps {
  get(agentId: string): StoredRecap | null;
  consume(agentId: string, replyId: string): Promise<void>;
  canSend(recap: StoredRecap): boolean;
  fetch(agentId: string): Promise<{
    timeline: readonly AgentTimelineItem[];
    available: boolean;
  }>;
  send(agentId: string, text: string, messageId: string): Promise<void>;
}

/** Serializes per-agent clicks across all clients. Claims are persisted before any send. */
export function createReplySender(deps: ReplyDeps) {
  const busy = new Set<string>();
  return async (raw: RpcInput<typeof recapReplyRpc>): Promise<{ sent: true }> => {
    const input = recapReplyRpc.input.parse(raw);
    if (busy.has(input.agentId)) throw new Error("A reply is already being sent.");
    busy.add(input.agentId);
    try {
      const recap = deps.get(input.agentId);
      if (!recap || recap.stale || recap.replyId !== input.replyId || !recap.conversationKey) {
        throw new Error("This suggestion is out of date. Generate a new recap.");
      }
      const reply = recap.replies[input.index];
      if (!reply) throw new Error("This suggested answer does not exist.");
      const text = input.text ?? reply.text;
      if (needsReplyConfirmation(reply, text) && !input.confirmed) {
        throw new Error("Review and confirm this reply before sending.");
      }
      const live = await deps.fetch(input.agentId);
      if (!live.available) throw new Error("The agent must be idle, with no pending permissions.");
      if (conversationKey(live.timeline) !== recap.conversationKey) {
        throw new Error("The conversation has changed. Generate a new recap.");
      }
      // Re-check against concurrent regeneration/turn hooks before consuming.
      await deps.consume(input.agentId, input.replyId);
      if (!deps.canSend(recap)) {
        throw new Error("The conversation has changed. Generate a new recap.");
      }
      try {
        await deps.send(input.agentId, text, input.replyId);
      } catch {
        // Acceptance may have happened before a disconnect. Never automatically retry.
        throw new Error("Could not confirm delivery. Check the conversation before generating another reply.");
      }
      return { sent: true };
    } finally {
      busy.delete(input.agentId);
    }
  };
}
