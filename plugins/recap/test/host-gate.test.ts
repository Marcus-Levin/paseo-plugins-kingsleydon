import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

// Load the exact host's native modules rather than resolving through Vitest or the test SDK.
const requireHost = createRequire(import.meta.url);
const hostRoot = process.env.RECAP_GATE_HOST;
const required = process.env.RECAP_GATE_REQUIRE === "1";

type Contribution = (context: object) => () => void;
type Renderer = { kind: string; version: number; Component: unknown };

function loadHost(root: string | undefined) {
  if (!root || !isAbsolute(root)) throw new Error("RECAP_GATE_HOST must be an absolute host path");
  const runtime = join(root, "server/dist/server/server/plugins");
  const { version } = requireHost(join(root, "server/package.json")) as { version: string };
  const { compileDirectoryPlugin } = requireHost(join(runtime, "compiler.js")) as {
    compileDirectoryPlugin(directory: string, version: string): Promise<{
      manifest: { id: string }; clientBundle: string | null; serverBundle: string | null;
    }>;
  };
  const { evaluateBundle } = requireHost(join(runtime, "bundle-evaluator.js")) as {
    evaluateBundle(bundle: string): Contribution;
  };
  if (!version || typeof compileDirectoryPlugin !== "function" || typeof evaluateBundle !== "function") {
    throw new Error("Host is missing its version, compiler, or evaluator");
  }
  return { version, compileDirectoryPlugin, evaluateBundle };
}

const candidate = (() => {
  try { return { host: loadHost(hostRoot) } as const; }
  catch (error) { return { error } as const; }
})();

// The daemon evaluator doesn't provide app externals. Stub only those modules here; the
// host still executes the compiled factory and validates the real default export. This checks
// registration, not React rendering or app behavior (covered separately by client tests).
function withAppExternals(bundle: string): string {
  return `(require) => (${bundle})((name) => {
    switch (name) {
      case "@getpaseo/plugin/client":
      case "@getpaseo/plugin/client/ui":
      case "@tanstack/react-query":
      case "react":
      case "react/jsx-runtime":
      case "react-native":
        return {};
      default:
        return require(name);
    }
  })`;
}

it.skipIf(!candidate.host && !required)("compiles with the host and registers server hooks and the client renderer", async () => {
  if (!candidate.host) throw new Error("Required Paseo host is unavailable", { cause: candidate.error });
  const { version, compileDirectoryPlugin, evaluateBundle } = candidate.host;
  const { manifest, serverBundle, clientBundle } = await compileDirectoryPlugin(
    fileURLToPath(new URL("../", import.meta.url)), version,
  );
  expect(manifest.id).toBe("paseo-recap");
  expect(serverBundle).toBeTruthy();
  expect(clientBundle).toBeTruthy();

  const addHook = vi.fn((_name: string, _hook: unknown) => () => undefined);
  const disposeServer = evaluateBundle(serverBundle!)({ registerSettings: vi.fn(), addHook, handle: vi.fn() });
  try {
    expect(addHook.mock.calls.map(([name]) => name)).toEqual([
      "agent.turn.before", "agent.turn.after", "agent.permission.before", "agent.permission.after", "agent.archive.after",
    ]);
    for (const [, hook] of addHook.mock.calls) expect(hook).toBeTypeOf("function");
  } finally {
    disposeServer();
  }

  const addTimelineRenderer = vi.fn((_renderer: Renderer) => () => undefined);
  const disposeClient = evaluateBundle(withAppExternals(clientBundle!))({
    addTimelineRenderer,
    addSettingsScreen: () => () => undefined,
    addSlashCommand: () => () => undefined,
    subscribe: () => Object.assign(() => undefined, { ready: Promise.resolve() }),
    paseo: { agents: { list: async () => ({ subscription: { subscribe() {}, release() {} } }) } },
  });
  try {
    expect(addTimelineRenderer).toHaveBeenCalledExactlyOnceWith({
      kind: "recap", version: 1, schema: expect.any(Object), Component: expect.any(Function),
    });
  } finally {
    disposeClient();
  }
}, 30_000);
