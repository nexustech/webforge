import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { E2E_SWITCHES, E2E_VALUES, e2eSwitch, e2eValue } from "./e2e-hooks.js";

/** Every switch set, as a test launch could set them all. */
const ALL_SET: NodeJS.ProcessEnv = Object.fromEntries([
  ...Object.values(E2E_SWITCHES).map((name) => [name, "1"]),
  ...Object.values(E2E_VALUES).map((name) => [name, "http://127.0.0.1:9"]),
]);

describe("the E2E switches, named once (#1972)", () => {
  it("reads none in the installed app, whatever its environment says", () => {
    for (const name of Object.keys(E2E_SWITCHES) as (keyof typeof E2E_SWITCHES)[]) {
      expect(e2eSwitch(name, true, ALL_SET)).toBe(false);
    }
    for (const name of Object.keys(E2E_VALUES) as (keyof typeof E2E_VALUES)[]) {
      expect(e2eValue(name, true, ALL_SET)).toBeUndefined();
    }
  });

  it("turns a switch on in an unpackaged app only when it's set to 1", () => {
    expect(e2eSwitch("ai", false, { WEBFORGE_E2E_AI: "1" })).toBe(true);
    for (const value of [undefined, "", "0", "true"]) {
      expect(e2eSwitch("ai", false, { WEBFORGE_E2E_AI: value })).toBe(false);
    }
  });

  it("gives a value trimmed, and none when it's empty", () => {
    expect(e2eValue("netlifyApi", false, { WEBFORGE_E2E_NETLIFY_API: " http://x " })).toBe(
      "http://x",
    );
    expect(e2eValue("netlifyApi", false, { WEBFORGE_E2E_NETLIFY_API: "  " })).toBeUndefined();
    expect(e2eValue("netlifyApi", false, {})).toBeUndefined();
  });

  it("reads every switch as off without Electron's app, as in a unit test", () => {
    expect(e2eSwitch("stepTimings", undefined, { WEBFORGE_STEP_TIMINGS: "1" })).toBe(false);
  });
});

/**
 * The files that may name a switch besides `e2e-hooks.ts`: the two read only in `--mode e2e`
 * builds, kept out of normal builds (the smoke test checks `WEBFORGE_E2E_DIALOGS` isn't shipped).
 */
const E2E_BUILD_ONLY: Readonly<Record<string, string>> = {
  "e2e-dialogs.ts": "WEBFORGE_E2E_DIALOGS",
  "updates.ts": "WEBFORGE_E2E_UPDATE_FEED",
};

/** A switch's name in code: a string or a property, not a comment's mention. */
const NAMED = /["'`.](WEBFORGE_E2E_[A-Z_]+|WEBFORGE_STEP_TIMINGS)\b/g;

describe("no switch read outside e2e-hooks.ts (#1972)", () => {
  it("finds none in main's own code", () => {
    const folder = import.meta.dirname;
    const found = readdirSync(folder, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file !== "e2e-hooks.ts")
      .flatMap((file) => {
        const code = readFileSync(join(folder, file), "utf8")
          .split("\n")
          .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
          .join("\n");
        return [...code.matchAll(NAMED)]
          .map(([, name]) => name)
          .filter((name) => name !== E2E_BUILD_ONLY[file])
          .map((name) => `${file}: ${name}`);
      });
    expect(found).toEqual([]);
  });
});
