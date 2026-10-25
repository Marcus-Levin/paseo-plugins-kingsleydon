import { describe, expect, it } from "vitest";
import { withNextReply } from "../server/reply-suggestions";
import type { SuggestedReply } from "../shared/recap";

const next = { label: "What's next?", text: "What's next?", requiresConfirmation: false };
const reply = (text: string): SuggestedReply => ({ label: text, text, requiresConfirmation: false });

describe("always-available next-step question", () => {
  it("adds the shortcut for empty and legacy generator results without inventing authorization", () => {
    expect(withNextReply([])).toEqual([next]);
    expect(withNextReply()).toEqual([next]);
  });
  it("preserves contextual recommendations first and never invents generic Proceed", () => {
    const proceed = reply("Proceed with your recommendations");
    expect(withNextReply([proceed])).toEqual([proceed, next]);
    expect(withNextReply([reply("Add unit tests.")])).toEqual([reply("Add unit tests."), next]);
  });
  it("reserves the third slot without changing the recommended answer", () => {
    expect(withNextReply([reply("A"), reply("B"), reply("C")])).toEqual([reply("A"), reply("B"), next]);
  });
  it("deduplicates the question, including curly apostrophes, and keeps it first if recommended", () => {
    expect(withNextReply([reply("What’s next?"), next, reply("A")])).toEqual([next, reply("A")]);
    expect(withNextReply([reply("A"), next, next])).toEqual([reply("A"), next]);
  });
  it("does not mutate model results or remove consequential confirmation flags", () => {
    const risky = { ...reply("Merge it."), requiresConfirmation: true };
    const replies = [risky];
    expect(withNextReply(replies)).toEqual([risky, next]);
    expect(replies).toEqual([risky]);
    expect(risky.requiresConfirmation).toBe(true);
  });
});
