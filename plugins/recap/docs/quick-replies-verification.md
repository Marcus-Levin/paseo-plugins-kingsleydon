# Quick-reply implementation and verification

## Initial implementation scope (before installation)

Branch: `feat/recap-quick-replies`. Adds recommended-first suggested answers to new recap
rows and the expanded card, with Send, Edit reply, and an explicit review step for edits or
consequential answers. Existing saved recaps and timeline rows remain readable.

No running plugin, bot, settings, or daemon has been changed. The original plugin ID and data
location are retained: installing this fork would replace the existing recap plugin, not add
another instance. No npm release or GitHub publication is part of this change.

## Initial implementation checks

Run from `plugins/recap`:

- `npm run typecheck`: passes.
- `npm test`: 134 tests pass; four opt-in real CLI tests are skipped by default.
- `RECAP_E2E=1 npx vitest run test/quick-replies.real.e2e.test.ts`: two tests pass using
  Claude Haiku and synthetic conversation text. An unresolved test-strategy choice produces
  unit/integration replies with the recommendation first; an informational answer produces `[]`.
  These tests do not send messages to any Paseo agent.
- React component tests use real hooks and TanStack Query with React Native host-control stubs:
  Send, Edit, Confirm, Cancel, outdated rows, unavailable agents, duplicate presses, and errors.
- Server tests cover exact text/target routing, confirmation enforcement, changed conversations,
  concurrent clients, regeneration, pending availability, failed persistence, and uncertain delivery.
- Store tests prove a consumed reply stays disabled after reload and write failures prevent sending.
- Scheduler tests check suggestion storage and observed turn/permission changes before send.
- `git diff --check`: passes.

## Installation and compact layout follow-up

The user approved replacement of the original plugin. The fork is installed as a local directory
plugin at `/home/marcus/projects/paseo-plugins-fork/plugins/recap` under the original runtime ID.
It loaded successfully without restarting the daemon. Settings were restored from backup after
removal of the npm installation, and existing saved agent recaps were retained.
Rollback source/settings/data are at `/home/marcus/.paseo/recap-backup-uBBIzeDH`.

The user subsequently supplied a native screenshot showing successful reply delivery, but oversized
answer cards. The follow-up replaces those cards with exact-text answer buttons and pencil controls,
marks the recommendation with a star, and collapses sent/outdated choices. It retains 44 px touch
targets and the existing confirmation flow. Typechecking and all 135 default tests pass.
Added component coverage checks single-copy button text, icon-only editing, and collapsed sent/stale
states. Native appearance of the new compact layout still needs user confirmation.

## Contextual follow-up update

Added “Proceed with your recommendations” for pending, concrete, in-scope recommendations
without an explicit question, and “What's next?” for paused unfinished work with no clear next
step. The prompt excludes filler follow-ups for informational/completed work, missing-access
blockers, and generic authorization of consequential recommendations.

Typechecking and all 136 default tests pass. Seven opt-in real Claude Haiku scenarios pass:
explicit choice, informational response, concrete recommendation, unclear next step, completed
work, prohibited consequential recommendation, and missing-access blocker. The two positive
follow-up cases produced the exact requested wording as the first reply, unflagged for confirmation.
No messages were sent to real Paseo agents by these generation tests.

## Always-available next-step question

The user reported that the completed/informational filter hid all buttons in a real recap.
At the user's direction, every new or regenerated recap now reserves a slot for “What's next?”,
including completed work and informational exchanges. A server-side helper guarantees this when
the model returns no suggestions, deduplicates it, caps replies at three, and preserves the first
contextual recommendation. It never invents a generic Proceed authorization. Existing stored
recaps are not migrated; regenerate them to get the new shortcut.

Typechecking and all 142 default tests pass, including a scheduler publication test for empty
model output and five deterministic helper tests. All seven updated real-generation scenarios
pass with the shortcut present. The initial real run exposed a fabricated “I've granted access”
reply for a missing-access blocker; the prompt now explicitly forbids claiming unrecorded user
actions and restricts those blockers to the safe question. The complete real suite passed after
that correction. Semantic model classification remains best effort, not a security boundary.

## Original limits and follow-up

- Live Paseo desktop/mobile rendering and delivery to a test agent have **not** been verified.
  Installation and live acceptance are deferred pending Marcus's approval. After approval, install
  this source on the intended host and test an expendable agent with an ordinary reply, edited
  reply, consequential confirmation, stale recap, and a second client. Reopen this work if any
  control is clipped, an old reply sends, or the wrong text/agent receives a response.
- Consequence classification uses the recap model plus an English keyword backstop; it is not
  a semantic security boundary. The exact suggested text is always visible. Native permission
  approvals remain separate.
- The SDK has no atomic compare-and-send operation. The server checks a fresh conversation tail
  and agent status, persists a one-shot claim, checks observed hook changes, and sends immediately.
  A concurrent change after the final check remains possible.
- A disconnected send can have been accepted already. Its suggestion is consumed even on failure;
  inspect the conversation before regenerating. No automatic retry is attempted.
- `npm audit` reports four inherited dependency findings (one moderate, one high, two critical).
  The affected locked versions are unchanged from upstream: Vitest/mocker 3.2.7, tinypool 1.1.1,
  and Zod 4.6.5. Dependency remediation is separate from this feature. Vitest is development-only;
  Paseo supplies the runtime SDK/Zod rather than shipping this package's development installation.
