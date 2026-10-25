import type { SuggestedReply } from "../shared/recap";

const NEXT_TEXT = "What's next?";
const nextReply: SuggestedReply = {
  label: NEXT_TEXT, text: NEXT_TEXT, requiresConfirmation: false,
};

function isNextReply(reply: SuggestedReply): boolean {
  return reply.text.replace(/’/g, "'").trim().toLowerCase() === NEXT_TEXT.toLowerCase();
}

/** Reserve one of the three slots for a harmless question, independently of model compliance. */
export function withNextReply(replies: readonly SuggestedReply[] = []): SuggestedReply[] {
  const contextual = replies.filter((reply) => !isNextReply(reply)).slice(0, 2);
  const next = { ...nextReply };
  // Keep the model's recommendation first when it chose this question.
  return replies[0] && isNextReply(replies[0]) ? [next, ...contextual] : [...contextual, next];
}
