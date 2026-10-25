import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RecapGenerator } from "../server/generators";
import { resolveCandidates } from "../server/models";
import { runProcess } from "../server/process";
import { renderPrompt } from "../server/prompt";

// Uses only synthetic conversation text and a read-only recap CLI; never sends to a Paseo agent.
describe.skipIf(process.env.RECAP_E2E !== "1")("real quick-reply generation", () => {
  it.each([
    {
      name: "an unresolved choice",
      history: "User: Add tests for the recap plugin.\n\nAssistant: I recommend unit tests first. Should I write unit tests first or integration tests first?",
      expectsReplies: true,
    },
    {
      name: "a completed informational response",
      history: "User: What does this plugin do?\n\nAssistant: It summarizes recent agent conversations. This is an explanation only; there is no question, pending decision, or next action.",
      expectsReplies: false,
    },
  ])("handles $name with claude", async ({ history, expectsReplies }) => {
    const tempRoot = await mkdtemp(join(tmpdir(), "recap-replies-e2e-"));
    try {
      const generator = new RecapGenerator({
        runProcess, env: process.env, tempRoot, now: Date.now,
        log: (message, detail) => console.error(message, detail),
      });
      const recap = await generator.generate(
        renderPrompt(history, { goal: "Recap plugin", activeTask: null }),
        resolveCandidates({ provider: "claude", model: "haiku" }, { config: {}, providers: [] }),
        new AbortController().signal,
      );
      console.log(JSON.stringify(recap));
      expect(recap.replies).toBeInstanceOf(Array);
      if (expectsReplies) {
        expect(recap.replies!.length).toBeGreaterThan(0);
        expect(recap.replies!.length).toBeLessThanOrEqual(3);
        expect(recap.replies![0]!.text.toLowerCase()).toContain("unit");
      } else {
        expect(recap.replies).toEqual([]);
      }
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }, 90_000);
});
