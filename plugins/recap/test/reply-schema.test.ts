import { describe, expect, it } from "vitest";
import { parseRecapOutput, RECAP_JSON_SCHEMA, renderPrompt } from "../server/prompt";
import { RecapTimelineDataSchema, StoredRecapSchema } from "../shared/recap";
import { needsReplyConfirmation } from "../shared/reply-safety";
import { makeRecap } from "./fixtures";

const reply = { label: "Use tests", text: "Add tests.", requiresConfirmation: false };
describe("suggested answer contracts", () => {
  it("validates model suggestions and preserves recommended-first ordering", () => {
    expect(parseRecapOutput({ summary: "S", next_action: "Choose", replies: [reply] })?.replies).toEqual([reply]);
    expect(RECAP_JSON_SCHEMA.required).toContain("replies");
    expect(renderPrompt("", { goal: null, activeTask: null })).toContain("Always reserve one slot");
  });
  it.each([
    Array(4).fill(reply), [{ ...reply, text: "" }], [{ ...reply, label: "x".repeat(61) }],
    [{ ...reply, text: "x".repeat(1001) }], [{ label: "Missing safety flag", text: "Yes." }],
  ])("rejects malformed or excessive suggestions %j", (replies) => {
    expect(parseRecapOutput({ summary: "S", next_action: null, replies })).toBeNull();
  });
  it("loads old stored recaps and timeline rows without suggestions", () => {
    const { replies, replyId, conversationKey, ...old } = makeRecap();
    expect(StoredRecapSchema.parse(old)).toMatchObject({ replies: [], replyId: null, conversationKey: null });
    expect(RecapTimelineDataSchema.parse({ summary: "S", nextAction: null }))
      .toEqual({ summary: "S", nextAction: null, replies: [], replyId: null });
  });
  it("flags consequential terms and all edits, but allows ordinary answers", () => {
    expect(needsReplyConfirmation(reply)).toBe(false);
    expect(needsReplyConfirmation(reply, "Add a test.")).toBe(true);
    for (const text of ["Merge it.", "DEPLOY now", "Delete the branch.", "Publish the package."]) {
      expect(needsReplyConfirmation({ ...reply, text })).toBe(true);
    }
  });
});
