import { describe, expect, it, vi } from "vitest";
import { conversationKey } from "../server/conversation-key";
import { createReplySender } from "../server/replies";
import type { AgentTimelineItem } from "../server/paseo-types";
import { makeRecap } from "./fixtures";

const timeline: AgentTimelineItem[] = [
  { type: "user_message", text: "Choose the test strategy" },
  { type: "assistant_message", text: "Should I add integration tests?" },
];
const input = { agentId: "a", replyId: "unique", index: 0, confirmed: false };
function setup() {
  let recap = makeRecap({
    replyId: "unique", conversationKey: conversationKey(timeline),
    replies: [{ label: "Add tests", text: "Add integration tests.", requiresConfirmation: false }],
  });
  const get = vi.fn(() => recap);
  const consume = vi.fn(async (_id: string, id: string) => {
    if (recap.stale || recap.replyId !== id) throw new Error("out of date");
    recap = { ...recap, stale: true };
  });
  const fetch = vi.fn(async (_id: string) => ({ available: true, timeline }));
  const send = vi.fn(async (_id: string, _text: string, _messageId: string) => undefined);
  const canSend = vi.fn(() => true);
  return { get, consume, fetch, send, canSend, sender: createReplySender({ get, consume, fetch, send, canSend }),
    change: (values: Partial<typeof recap>) => { recap = { ...recap, ...values }; } };
}

describe("guarded recap replies", () => {
  it("sends exact stored text to its agent after consuming, with a stable message id", async () => {
    const s = setup();
    expect(await s.sender(input)).toEqual({ sent: true });
    expect(s.send).toHaveBeenCalledWith("a", "Add integration tests.", "unique");
    expect(s.consume.mock.invocationCallOrder[0]).toBeLessThan(s.send.mock.invocationCallOrder[0]!);
    await expect(s.sender(input)).rejects.toThrow("out of date");
    expect(s.send).toHaveBeenCalledOnce();
  });

  it("rejects concurrent clicks across clients", async () => {
    const s = setup();
    const first = s.sender(input);
    await expect(s.sender(input)).rejects.toThrow("already being sent");
    await first;
    expect(s.send).toHaveBeenCalledOnce();
  });

  it.each([
    { stale: true }, { replyId: "another-recap" }, { conversationKey: null },
  ])("rejects stale, regenerated and legacy recaps: %j", async (change) => {
    const s = setup(); s.change(change);
    await expect(s.sender(input)).rejects.toThrow("out of date");
    expect(s.send).not.toHaveBeenCalled();
  });

  it("rejects changed conversations even without a turn-start hook", async () => {
    const s = setup();
    s.fetch.mockResolvedValue({ available: true, timeline: [
      ...timeline, { type: "user_message", text: "Never mind" },
    ] });
    await expect(s.sender(input)).rejects.toThrow("conversation has changed");
    expect(s.consume).not.toHaveBeenCalled();
  });

  it("requires an idle, available agent without pending native permissions", async () => {
    const s = setup(); s.fetch.mockResolvedValue({ available: false, timeline });
    await expect(s.sender(input)).rejects.toThrow("no pending permissions");
    expect(s.send).not.toHaveBeenCalled();
  });

  it("requires confirmation for model-flagged consequences", async () => {
    const s = setup();
    s.change({ replies: [{ label: "Go", text: "Yes, do that.", requiresConfirmation: true }] });
    await expect(s.sender(input)).rejects.toThrow("confirm");
    await s.sender({ ...input, confirmed: true });
    expect(s.send).toHaveBeenCalledWith("a", "Yes, do that.", "unique");
  });

  it("adds a conservative consequence check even if the model misses it", async () => {
    const s = setup();
    s.change({ replies: [{ label: "Ship", text: "Deploy to production.", requiresConfirmation: false }] });
    await expect(s.sender(input)).rejects.toThrow("confirm");
    expect(s.send).not.toHaveBeenCalled();
  });

  it("reviews edited text then sends exactly that text", async () => {
    const s = setup();
    await expect(s.sender({ ...input, text: "Only add unit tests." })).rejects.toThrow("confirm");
    await s.sender({ ...input, text: " Only add unit tests. ", confirmed: true });
    expect(s.send).toHaveBeenCalledWith("a", "Only add unit tests.", "unique");
  });

  it("rejects invalid indices, empty edits and oversized input", async () => {
    const s = setup();
    for (const change of [{ index: 3 }, { index: 1 }, { text: " " }, { text: "x".repeat(1001) }]) {
      await expect(s.sender({ ...input, ...change })).rejects.toThrow();
    }
    expect(s.send).not.toHaveBeenCalled();
  });

  it("rejects a turn or permission change observed while persisting the claim", async () => {
    const s = setup(); s.canSend.mockReturnValue(false);
    await expect(s.sender(input)).rejects.toThrow("conversation has changed");
    expect(s.consume).toHaveBeenCalledOnce();
    expect(s.send).not.toHaveBeenCalled();
  });

  it("does not send when durable claiming fails", async () => {
    const s = setup(); s.consume.mockRejectedValue(new Error("disk full"));
    await expect(s.sender(input)).rejects.toThrow("disk full");
    expect(s.send).not.toHaveBeenCalled();
  });

  it("never retries after an ambiguous delivery error", async () => {
    const s = setup(); s.send.mockRejectedValue(new Error("disconnected"));
    await expect(s.sender(input)).rejects.toThrow("Check the conversation");
    await expect(s.sender(input)).rejects.toThrow("out of date");
    expect(s.send).toHaveBeenCalledOnce();
  });

  it("detects regeneration while fetching the latest timeline", async () => {
    const s = setup();
    s.fetch.mockImplementation(async () => {
      s.change({ replyId: "replacement" });
      return { available: true, timeline };
    });
    await expect(s.sender(input)).rejects.toThrow("out of date");
    expect(s.send).not.toHaveBeenCalled();
  });
});

describe("conversation tail identity", () => {
  it("ignores tool output but notices edits and new user messages", () => {
    const key = conversationKey(timeline);
    expect(conversationKey([...timeline, { type: "error", message: "irrelevant" }])).toBe(key);
    expect(conversationKey([...timeline, { type: "user_message", text: "Continue" }])).toBeNull();
    expect(conversationKey([
      timeline[0]!, { type: "assistant_message", text: "A different question" },
    ])).not.toBe(key);
    expect(conversationKey([])).toBeNull();
    expect(conversationKey([
      { text: "Choose the test strategy", type: "user_message" },
      { text: "Should I add integration tests?", type: "assistant_message" },
    ])).toBe(key);
    expect(conversationKey([
      timeline[0]!, { type: "assistant_message", text: "Should I add integration tests?", messageId: "new" },
    ])).not.toBe(key);
  });
});
