import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginHostProps } from "@getpaseo/plugin/client";
import { makeRecapPopover } from "../client/recap-card";
import { makeRecap } from "./fixtures";
import { QuickReplies, recapQueryKey } from "../client/quick-replies";

const state = vi.hoisted(() => ({
  rawPopover: true,
  unavailable: false as boolean | null,
  send: vi.fn(async (_input: unknown) => ({ sent: true })),
  get: vi.fn(),
}));
vi.mock("@getpaseo/plugin/client", () => ({
  useAgent: () => state.unavailable,
  useRpc: (contract: { name: string }) => contract.name === "recap.get" ? state.get : state.send,
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: "Icon",
  ScrollView: "HostScrollView",
  get AgentChat() { return state.rawPopover ? "AgentChat" : undefined; },
}));
vi.mock("react-native", () => ({
  View: "View", Text: "Text", Pressable: "Pressable", TextInput: "TextInput",
}));

// React Native's controls are host nodes here; real hooks and query/mutation lifecycles still run.
const theme = {
  colors: { foreground: "#eee", foregroundMuted: "#aaa", border: "#333",
    accent: "#acf", surface0: "#111", surface2: "#222", statusDanger: "#f66" },
} as PluginHostProps["theme"];
let rendered: ReactTestRenderer | undefined;
let client: QueryClient | undefined;
const reply = { label: "Add tests", text: "Add integration tests.", requiresConfirmation: false };
const originalConsoleError = console.error;
afterEach(async () => {
  if (rendered) await act(async () => rendered!.unmount());
  client?.clear();
  rendered = undefined;
  vi.restoreAllMocks();
  state.rawPopover = true;
  state.unavailable = false;
  state.send.mockReset().mockResolvedValue({ sent: true });
});

async function mount(options: { stale?: boolean; flagged?: boolean; legacy?: boolean; popover?: boolean } = {}) {
  // React 19 deprecates this renderer, but it still exercises cross-platform host controls.
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (String(args[0]).includes("react-test-renderer is deprecated")) return;
    originalConsoleError(...args);
  });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const replies = [{ ...reply, requiresConfirmation: !!options.flagged }];
  const recap = makeRecap({ replyId: options.legacy ? null : "unique", replies, stale: !!options.stale });
  const view = { agentId: "a", state: "idle" as const, recap,
    previous: options.popover ? [makeRecap({ summary: "Previous turn" })] : [], error: null };
  client.setQueryData(recapQueryKey("a"), view);
  state.get.mockResolvedValue(view);
  const Popover = makeRecapPopover({ getView: () => view, subscribe: () => () => {} });
  const content = options.popover
    ? <Popover context="agent" workspaceId="ws" agentId="a" host={{ id: "h", label: "Host" }}
        layout={{ compact: true, platform: "ios" }} theme={theme} close={() => {}} />
    : <QuickReplies agentId="a" replyId="unique" replies={replies} theme={theme} />;
  await act(async () => {
    rendered = create(createElement(QueryClientProvider, { client: client! }, content));
  });
  return rendered!;
}
function button(name: string) {
  return rendered!.root.findAll((node) =>
    node.type === ("Pressable" as unknown) && (node.props.accessibilityLabel === name ||
      node.props.accessibilityLabel?.startsWith(`${name}:`)))[0]!;
}
function text() { return JSON.stringify(rendered!.toJSON()); }

describe("recap reply controls", () => {
  it("keeps replies and expanded history in the scrollable popover", async () => {
    const { root } = await mount({ popover: true });
    const scroll = root.findByType("HostScrollView" as never);
    expect(scroll.props.contentContainerStyle.padding).toBe(12);
    expect(scroll.findByProps({ children: reply.text })).toBeDefined();
    const earlier = scroll.findByProps({ children: "Earlier (1)" });
    await act(async () => earlier.parent!.props.onPress());
    expect(scroll.findByProps({ children: "Previous turn" })).toBeDefined();
  });

  it("leaves scrolling and padding to the host in a pre-0.20 popover", async () => {
    state.rawPopover = false;
    const card = await mount({ popover: true });
    expect(card.toJSON()).toMatchObject({ type: "View", props: { style: { gap: 12 } } });
    expect(card.root.findAllByType("HostScrollView" as never)).toHaveLength(0);
    expect(card.root.findAllByType("View" as never)[0].props.style).not.toHaveProperty("padding");
    expect(text()).toContain(reply.text);
  });

  it("uses the exact answer as the button text without a duplicate label or separate Send row", async () => {
    await mount();
    const send = button("Send");
    expect(send.findAllByType("Text" as never).map((node) => node.props.children)).toEqual([reply.text]);
    expect(send.findAllByType("Icon" as never).map((node) => node.props.name)).toEqual(["Star", "Send"]);
    expect(button("Edit reply").findAllByType("Text" as never)).toHaveLength(0);
    expect(text()).not.toContain("· Recommended");
  });

  it("shows the exact reply, marks the recommendation, and sends to the right agent", async () => {
    await mount();
    expect(text()).toContain("Recommended");
    expect(text()).toContain(reply.text);
    await act(async () => button("Send").props.onPress());
    expect(state.send).toHaveBeenCalledWith({
      agentId: "a", replyId: "unique", index: 0, text: reply.text, confirmed: false,
    });
    expect(text()).toContain("Reply sent.");
    expect(button("Send")).toBeUndefined();
    expect(text()).not.toContain("Pencil");
  });

  it("opens a review step for consequential replies and cancellation never sends", async () => {
    await mount({ flagged: true });
    await act(async () => button("Review & send").props.onPress());
    expect(text()).toContain("Review the exact message");
    expect(state.send).not.toHaveBeenCalled();
    await act(async () => button("Cancel").props.onPress());
    expect(text()).not.toContain("Confirm & send");
    expect(state.send).not.toHaveBeenCalled();
  });

  it("sends only after explicit confirmation", async () => {
    await mount({ flagged: true });
    await act(async () => button("Review & send").props.onPress());
    await act(async () => button("Confirm & send").props.onPress());
    expect(state.send).toHaveBeenCalledWith(expect.objectContaining({ confirmed: true, text: reply.text }));
  });

  it("edits the full message before confirming", async () => {
    await mount();
    await act(async () => button("Edit reply").props.onPress());
    const editor = rendered!.root.findByType("TextInput" as never);
    await act(async () => editor.props.onChangeText("Only add unit tests."));
    await act(async () => button("Confirm & send").props.onPress());
    expect(state.send).toHaveBeenCalledWith(expect.objectContaining({
      text: "Only add unit tests.", confirmed: true,
    }));
  });

  it.each([{ stale: true }, { legacy: true }])("collapses stale or legacy rows: %j", async (options) => {
    await mount(options);
    expect(button("Send")).toBeUndefined();
    expect(text()).toContain("Out of date");
    expect(state.send).not.toHaveBeenCalled();
  });

  it("disables controls when the agent is running, requesting permission, or unknown", async () => {
    state.unavailable = true;
    await mount();
    expect(button("Send").props.disabled).toBe(true);
    expect(text()).toContain("no pending permissions");
    state.unavailable = null;
    await act(async () => rendered!.update(createElement(QueryClientProvider, { client: client! },
      createElement(QuickReplies, { agentId: "a", replyId: "unique", replies: [reply], theme }))));
    expect(button("Send").props.disabled).toBe(true);
  });

  it("prevents rapid duplicate presses before React updates", async () => {
    await mount();
    await act(async () => {
      button("Send").props.onPress();
      button("Send").props.onPress();
    });
    expect(state.send).toHaveBeenCalledOnce();
  });

  it("renders delivery failures without claiming success", async () => {
    state.send.mockRejectedValueOnce(new Error("Could not confirm delivery. Check the conversation."));
    await mount();
    await act(async () => button("Send").props.onPress());
    expect(text()).toContain("Check the conversation");
    expect(text()).not.toContain("Reply sent.");
  });
});
