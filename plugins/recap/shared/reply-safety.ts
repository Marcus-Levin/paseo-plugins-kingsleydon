import type { SuggestedReply } from "./recap";

/** A conservative backstop, not a semantic security boundary; the full text is always visible. */
export function needsReplyConfirmation(reply: SuggestedReply, text = reply.text): boolean {
  // All edits need review: an ordinary suggestion can be changed into an authorization.
  return reply.requiresConfirmation || text !== reply.text ||
    /\b(merge|deploy|delete|remove|publish|release|purchase|spend|pay|credential|secret|production|approve|authorize)\b/i.test(text);
}
