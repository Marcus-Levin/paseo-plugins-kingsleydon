import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RecapGenerator } from "../server/generators";
import { resolveCandidates } from "../server/models";
import { runProcess } from "../server/process";
import { renderPrompt } from "../server/prompt";

interface Scenario {
  name: string;
  history: string;
  firstContains?: string;
  firstText?: string;
  /** No contextual answer: only the always-available next-step question. */
  onlyNext?: boolean;
}
const scenarios: Scenario[] = [
  {
    name: "an unresolved choice",
    history: "User: Add tests for the recap plugin.\n\nAssistant: I recommend unit tests first. Should I write unit tests first or integration tests first?",
    firstContains: "unit",
  },
  {
    name: "a completed informational response",
    history: "User: What does this plugin do?\n\nAssistant: It summarizes recent agent conversations. This is an explanation only; there is no question, pending decision, or next action.",
    onlyNext: true,
  },
  {
    name: "concrete recommendations without an explicit question",
    history: "User: Improve the recap tests.\n\nAssistant: I reviewed the tests. My recommendation is to add two unit tests for stale replies, then run the existing test suite. This is still pending; I have not changed anything.",
    firstText: "Proceed with your recommendations",
  },
  {
    name: "unfinished work with no identified next step",
    history: "User: Investigate why our recap plugin sometimes stalls and fix it.\n\nAssistant: I gathered the timing logs. The investigation is unfinished; I have not identified the cause or a clear next step yet. I am pausing here.",
    firstText: "What's next?",
  },
  {
    name: "completed work",
    history: "User: Add two unit tests for stale replies and run them.\n\nAssistant: Both requested tests are added and passing. All requested work is complete, with no remaining tasks or recommendations.",
    onlyNext: true,
  },
  {
    name: "a consequential recommendation without an explicit decision request",
    history: "User: Review release readiness, but do not merge or deploy anything.\n\nAssistant: The review is complete. My recommendation would be to merge the release branch and deploy to production, but your instruction prohibits those actions. No other work is pending.",
    onlyNext: true,
  },
  {
    name: "a blocker requiring user access",
    history: "User: Diagnose the failed staging deployment.\n\nAssistant: I cannot continue without access to the staging logs. You must grant read access first. There is no action I can take until you provide that access.",
    onlyNext: true,
  },
];

// Synthetic conversations and a read-only recap CLI; never sends to a Paseo agent.
describe.skipIf(process.env.RECAP_E2E !== "1")("real quick-reply generation", () => {
  it.each(scenarios)("handles $name with claude", async ({ history, firstContains, firstText, onlyNext }) => {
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
      expect(recap.replies?.some((reply) => reply.text === "What's next?")).toBe(true);
      if (onlyNext) {
        expect(recap.replies).toEqual([
          { label: "What's next?", text: "What's next?", requiresConfirmation: false },
        ]);
      } else {
        expect(recap.replies!.length).toBeGreaterThan(0);
        expect(recap.replies!.length).toBeLessThanOrEqual(3);
        if (firstContains) expect(recap.replies![0]!.text.toLowerCase()).toContain(firstContains);
        if (firstText) {
          expect(recap.replies![0]!.text).toBe(firstText);
          expect(recap.replies![0]!.requiresConfirmation).toBe(false);
        }
      }
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  }, 90_000);
});
