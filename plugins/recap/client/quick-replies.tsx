import { useAgent, useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { recapGetRpc, recapReplyRpc, type SuggestedReply } from "../shared/recap";
import { needsReplyConfirmation } from "../shared/reply-safety";

export function recapQueryKey(agentId: string) {
  return ["paseo-recap", "recap", agentId] as const;
}

/** Shared by the timeline and popover. All output is rendered as text, never Markdown/commands. */
export function QuickReplies({
  agentId, replyId, replies, theme,
}: {
  agentId: string;
  replyId: string;
  replies: SuggestedReply[];
  theme: PluginHostProps["theme"];
}) {
  const getRecap = useRpc(recapGetRpc);
  const sendReply = useRpc(recapReplyRpc);
  const cache = useQueryClient();
  const lock = useRef(false);
  const [sent, setSent] = useState(false);
  const [draft, setDraft] = useState<{ index: number; text: string } | null>(null);
  const unavailable = useAgent(agentId, (agent) =>
    agent.status !== "idle" || agent.attentionReason === "permission");
  const query = useQuery({
    queryKey: recapQueryKey(agentId),
    queryFn: () => getRecap({ agentId }),
    refetchInterval: (state) =>
      state.state.data?.recap?.replyId === replyId && !state.state.data.recap.stale ? 2000 : false,
  });
  const mutation = useMutation({
    mutationFn: (input: { index: number; text: string; confirmed: boolean }) =>
      sendReply({ agentId, replyId, ...input }),
    onSuccess: () => { setSent(true); setDraft(null); },
    onSettled: () => { void cache.invalidateQueries({ queryKey: recapQueryKey(agentId) }); },
  });
  const current = query.data?.recap;
  const stale = !current || current.stale || current.replyId !== replyId;
  const disabled = stale || unavailable !== false || sent || mutation.isPending || query.isError;
  const textStyle = { color: theme.colors.foreground, fontSize: 14, lineHeight: 20 };
  const muted = { ...textStyle, color: theme.colors.foregroundMuted };
  const button = {
    paddingHorizontal: 12, paddingVertical: 10, minHeight: 44,
    borderRadius: 8, backgroundColor: theme.colors.surface2,
  };
  const row = { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 6 };
  const showChoices = !sent && (!stale || query.isPending) && !query.isError;

  async function submit(index: number, text: string, confirmed: boolean) {
    if (disabled || lock.current || !text.trim()) return;
    lock.current = true;
    try { await mutation.mutateAsync({ index, text: text.trim(), confirmed }); }
    catch { /* The mutation renders the error; never retry an uncertain send. */ }
    finally { lock.current = false; }
  }

  function action(label: string, onPress: () => void, blocked = disabled) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ disabled: blocked, busy: mutation.isPending }}
        disabled={blocked} onPress={onPress}
        style={({ pressed }) => [button, { opacity: blocked ? 0.45 : pressed ? 0.8 : 1 }]}>
        <Text style={textStyle}>{label}</Text>
      </Pressable>
    );
  }

  return (
    <View style={{ gap: 6, marginTop: 6 }}>
      {showChoices ? (
        <View style={row}>
          {replies.map((reply, index) => {
            const review = needsReplyConfirmation(reply);
            return (
              <View key={index} style={{
                flexDirection: "row", alignItems: "stretch", maxWidth: "100%",
                borderRadius: 10, borderWidth: 1, overflow: "hidden",
                backgroundColor: theme.colors.surface2,
                borderColor: index === 0 ? theme.colors.accent : theme.colors.border,
              }}>
                <Pressable accessibilityRole="button"
                  accessibilityLabel={`${review ? "Review & send" : "Send"}: ${reply.text}${index === 0 ? " (Recommended)" : ""}`}
                  accessibilityHint={review ? "Review and confirm before sending" : "Sends this exact reply"}
                  accessibilityState={{ disabled, busy: mutation.isPending }}
                  disabled={disabled}
                  onPress={() => {
                    mutation.reset();
                    if (review) setDraft({ index, text: reply.text });
                    else void submit(index, reply.text, false);
                  }}
                  style={({ pressed }) => ({
                    flexShrink: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 10,
                    paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 6,
                    opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
                  })}>
                  {index === 0 ? <Icon name="Star" size={12} color={theme.colors.accent} /> : null}
                  <Text style={{ ...textStyle, flexShrink: 1 }}>{reply.text}</Text>
                  <Icon name={review ? "Eye" : "Send"} size={13} color={theme.colors.foregroundMuted} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Edit reply: ${reply.label}`}
                  accessibilityState={{ disabled }} disabled={disabled}
                  onPress={() => { mutation.reset(); setDraft({ index, text: reply.text }); }}
                  style={({ pressed }) => ({
                    minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center",
                    borderLeftWidth: 1, borderLeftColor: theme.colors.border,
                    opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
                  })}>
                  <Icon name="Pencil" size={14} color={theme.colors.foregroundMuted} />
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}
      {draft && showChoices ? (
        <View style={{ gap: 8 }}>
          <Text style={textStyle}>Review the exact message before sending</Text>
          <TextInput accessibilityLabel="Reply text" multiline maxLength={1000}
            editable={!disabled} value={draft.text}
            onChangeText={(text) => setDraft({ ...draft, text })}
            style={{ ...textStyle, minHeight: 88, padding: 12, borderWidth: 1,
              borderColor: theme.colors.border, borderRadius: 8, backgroundColor: theme.colors.surface0 }}
          />
          <Text style={muted}>This sends a chat message to this agent. It does not grant native tool permissions.</Text>
          <View style={row}>
            {action("Confirm & send", () => void submit(draft.index, draft.text, true),
              disabled || !draft.text.trim())}
            {action("Cancel", () => setDraft(null), mutation.isPending)}
          </View>
        </View>
      ) : null}
      {mutation.isPending ? <Text style={muted}>Sending…</Text> : null}
      {sent ? <Text style={muted}>Reply sent.</Text> :
        query.isError ? <Text style={muted}>Could not check suggestions. Reopen the recap to retry.</Text> :
        stale && !query.isPending ? <Text style={muted}>Out of date — generate a new recap for fresh answers.</Text> :
        unavailable ? <Text style={muted}>Replies are available when the agent is idle with no pending permissions.</Text> : null}
      {mutation.error ? <Text accessibilityRole="alert" style={{ ...textStyle, color: theme.colors.statusDanger }}>
        {mutation.error instanceof Error ? mutation.error.message : "Could not send the reply."}
      </Text> : null}
    </View>
  );
}
