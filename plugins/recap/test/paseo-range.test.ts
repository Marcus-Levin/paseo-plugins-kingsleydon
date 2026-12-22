import { readFileSync } from "node:fs";
import { assertPluginCompatibility } from "@getpaseo/protocol/plugin-requirements";
import { describe, expect, it } from "vitest";

const manifest = JSON.parse(readFileSync(new URL("../paseo-plugin.json", import.meta.url), "utf8")) as {
  id: string;
  requirements: { paseo: string };
};

describe.each(["daemon", "app"] as const)("Paseo %s requirements", (runtime) => {
  it.each(["0.17.1", "0.18.2", "0.19.0", "0.19.1", "0.20.0", "0.21.5", "0.22.3", "1.0.0"])("accepts %s", (version) => {
    expect(() => assertPluginCompatibility({ ...manifest, version, runtime })).not.toThrow();
  });

  it.each(["0.16.9"])("rejects %s", (version) => {
    expect(() => assertPluginCompatibility({ ...manifest, version, runtime })).toThrow(/requires Paseo/);
  });
});
