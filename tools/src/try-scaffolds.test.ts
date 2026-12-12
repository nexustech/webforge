import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { planOfArgs } from "./scaffold.js";
import { changedIn, TRIALS, type TrySteps, tryScaffolds } from "./try-scaffolds.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Steps that record what was run, each command answering with the code `codes` gives it. */
function recording(codes: (command: string) => number = () => 0) {
  const ran: string[] = [];
  const logged: string[] = [];
  let removed = 0;
  const steps: TrySteps = {
    tree: () => ({ root: "/trial", remove: () => removed++ }),
    run: (command, args, cwd) => {
      const line = `${cwd}: ${command} ${args.join(" ")}`;
      ran.push(line);
      return codes(line);
    },
    changed: () => ["apps/desktop/src/main/app-features.ts", "tools/new.ts"],
    log: (line) => logged.push(line),
  };
  return { steps, ran, logged, removed: () => removed };
}

describe("tryScaffolds (#2366)", () => {
  it("writes each scaffold in the tree, then checks what they wrote and changed", () => {
    const { steps, ran, removed } = recording();
    expect(tryScaffolds(steps)).toBe(true);
    expect(ran).toHaveLength(TRIALS.length + 1);
    expect(ran[0]).toBe("/trial: node tools/src/scaffold.ts area Trialarea");
    expect(ran.at(-1)).toBe(
      "/trial: node tools/src/check-quick.ts --except tools/ apps/desktop/src/main/app-features.ts tools/new.ts",
    );
    expect(removed()).toBe(1);
  });

  it("fails, and checks nothing, when a scaffold refuses", () => {
    const { steps, ran, logged, removed } = recording((line) => (line.includes("panel") ? 1 : 0));
    expect(tryScaffolds(steps)).toBe(false);
    expect(ran.some((line) => line.includes("check-quick"))).toBe(false);
    expect(logged.at(-1)).toContain("pnpm scaffold panel");
    expect(removed()).toBe(1);
  });

  it("fails when the check fails, and still removes its tree", () => {
    const { steps, removed } = recording((line) => (line.includes("check-quick") ? 1 : 0));
    expect(tryScaffolds(steps)).toBe(false);
    expect(removed()).toBe(1);
  });

  it("removes its tree when a step throws", () => {
    const { steps, removed } = recording();
    const throwing: TrySteps = {
      ...steps,
      changed: () => {
        throw new Error("git failed");
      },
    };
    expect(() => tryScaffolds(throwing)).toThrow("git failed");
    expect(removed()).toBe(1);
  });
});

describe("changedIn", () => {
  it("reads each changed and added file from git status's -z output", () => {
    expect(changedIn(" M docs/help/README.md\0?? apps/x/a b.ts\0")).toEqual([
      "docs/help/README.md",
      "apps/x/a b.ts",
    ]);
  });
});

/** ci.yml's `scaffolds`: what runs the scaffolds job on a pull request. */
function scaffoldsPaths(): RegExp {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const found = /^\s*scaffolds='([^']+)'$/m.exec(ci);
  if (found?.[1] === undefined) throw new Error("ci.yml has no scaffolds line");
  // An ERE with nothing JavaScript reads differently: groups, alternation, escapes and anchors.
  return new RegExp(found[1]);
}

describe("ci.yml's scaffolds", () => {
  const rule = scaffoldsPaths();

  // `pnpm new-component`'s, which has no plan to read them from.
  const componentEdits = [
    "packages/site-components/src/catalogue/index.ts",
    "packages/i18n/src/en/components/index.ts",
    "packages/site-components/src/content-width.test.tsx",
    "docs/help/sections.md",
  ];
  const edited = [
    ...new Set([
      ...TRIALS.filter((trial) => trial.tool === "scaffold").flatMap((trial) =>
        Object.keys(planOfArgs(trial.args, ROOT).edits),
      ),
      ...componentEdits,
    ]),
  ];

  it.each(edited)("names %s, which a scaffold edits", (file) => {
    expect(existsSync(join(ROOT, file))).toBe(true);
    expect(rule.test(file)).toBe(true);
  });

  it.each([
    "tools/src/scaffold.ts",
    "tools/src/scaffold/ipc-domain.ts",
    "tools/src/new-component.ts",
    "tools/src/try-scaffolds.ts",
    "tools/src/check-quick.ts",
    "tools/src/lib/text-edits.ts",
  ])("names %s, which writes or tries them", (file) => {
    expect(rule.test(file)).toBe(true);
  });

  it.each([
    "apps/desktop/src/main/app.ts",
    "packages/model/src/site.ts",
    "tools/src/scaffold.test.ts",
  ])("leaves out %s", (file) => {
    expect(rule.test(file)).toBe(false);
  });
});
