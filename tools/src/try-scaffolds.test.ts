import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { planOfArgs } from "./scaffold.js";
import {
  changedIn,
  checkRun,
  inPlace,
  isScratchTree,
  leftTrees,
  onInterrupt,
  spawnOf,
  TRIALS,
  type TrySteps,
  tryScaffolds,
} from "./try-scaffolds.js";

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
    check: async (root, files) => {
      const line = `${root}: check ${files.join(" ")}`;
      ran.push(line);
      return codes(line);
    },
    log: (line) => logged.push(line),
  };
  return { steps, ran, logged, removed: () => removed };
}

describe("tryScaffolds (#2366)", () => {
  it("writes each scaffold in the tree, then checks what they wrote and changed", async () => {
    const { steps, ran, removed } = recording();
    expect(await tryScaffolds(steps)).toBe(true);
    expect(ran).toHaveLength(TRIALS.length + 1);
    expect(ran[0]).toBe("/trial: node tools/src/scaffold.ts area Trialarea");
    expect(ran.at(-1)).toBe("/trial: check apps/desktop/src/main/app-features.ts tools/new.ts");
    expect(removed()).toBe(1);
  });

  it("fails, and checks nothing, when a scaffold refuses", async () => {
    const { steps, ran, logged, removed } = recording((line) => (line.includes("panel") ? 1 : 0));
    expect(await tryScaffolds(steps)).toBe(false);
    expect(ran.some((line) => line.includes(": check "))).toBe(false);
    expect(logged.at(-1)).toContain("pnpm scaffold panel");
    expect(removed()).toBe(1);
  });

  it("fails when the check fails, and still removes its tree", async () => {
    const { steps, removed } = recording((line) => (line.includes(": check ") ? 1 : 0));
    expect(await tryScaffolds(steps)).toBe(false);
    expect(removed()).toBe(1);
  });

  it("removes its tree when a step throws", async () => {
    const { steps, removed } = recording();
    const throwing: TrySteps = {
      ...steps,
      changed: () => {
        throw new Error("git failed");
      },
    };
    await expect(tryScaffolds(throwing)).rejects.toThrow("git failed");
    expect(removed()).toBe(1);
  });
});

describe("onInterrupt (#2722)", () => {
  const stopping = (childRunning: boolean) => {
    const target = new EventEmitter();
    const done: string[] = [];
    onInterrupt(target, {
      childRunning: () => childRunning,
      remove: () => done.push("removed"),
      log: (line) => done.push(line),
      exit: (code) => done.push(`exit ${code}`),
    });
    return { target, done };
  };

  it("removes the tree and ends while no child runs, as while it waits for the machine", () => {
    const { target, done } = stopping(false);
    target.emit("SIGINT");
    expect(done).toEqual(["[scaffolds] Stopped (Ctrl+C).", "removed", "exit 130"]);
  });

  it("leaves it to the child while one runs, which ends, and `finally` removes the tree", () => {
    const { target, done } = stopping(true);
    target.emit("SIGINT");
    expect(done).toEqual([]);
  });
});

describe("checkRun (#2722)", () => {
  const tempDir = tempDirFactory("webforge-check-run-");
  const context = {
    env: { npm_execpath: "/pnpm/bin/pnpm.cjs" },
    platform: "linux" as const,
    nodePath: "/usr/bin/node",
    log: () => {},
  };

  it("takes the tree's static checks first, unclaimed, then its tests without them", () => {
    const run = checkRun("/trial", ["a.ts", "b c.ts"], context);
    expect(run).toMatchObject({
      run: "try-scaffolds",
      cwd: "/trial",
      command: "/usr/bin/node",
      args: ["tools/src/check-quick.ts", "--except", "tools/", "a.ts", "b c.ts"],
      first: {
        command: "/usr/bin/node",
        args: ["/pnpm/bin/pnpm.cjs", "run", "check:static"],
        passedArgs: [
          "tools/src/check-quick.ts",
          "--except",
          "tools/",
          "a.ts",
          "b c.ts",
          "--static-checked",
        ],
      },
    });
  });

  it("reads the state of the tree, not of this checkout", async () => {
    const tree = tempDir();
    expect(spawnSync("git", ["init", "-q"], { cwd: tree }).status).toBe(0);
    const { first } = checkRun(tree, [], context);
    const before = await first?.state();
    writeFileSync(join(tree, "new.ts"), "export {};\n");
    expect(await first?.state()).not.toBe(before);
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

describe("where it writes", () => {
  it("writes in this checkout only on GitHub's runners, never for CI set in a shell", () => {
    expect(inPlace({ GITHUB_ACTIONS: "true", CI: "true" })).toBe(true);
    expect(inPlace({ CI: "true" })).toBe(false);
    expect(inPlace({ CI: "1" })).toBe(false);
    expect(inPlace({ CI: "false" })).toBe(false);
    expect(inPlace({})).toBe(false);
  });

  it("finds the scratch trees runs stopped outright left, and only those", () => {
    const list = [
      "worktree C:/repo",
      "HEAD abc",
      "branch refs/heads/main",
      "",
      "worktree C:/Users/me/AppData/Local/Temp/webforge-scaffolds-a1B2c3/tree",
      "HEAD def",
      "detached",
      "",
      "worktree C:/Users/me/AppData/Local/Temp/other-tool-x/tree",
      "HEAD ghi",
      "",
    ].join("\n");
    expect(leftTrees(list, "C:\\Users\\me\\AppData\\Local\\Temp")).toEqual([
      "C:/Users/me/AppData/Local/Temp/webforge-scaffolds-a1B2c3/tree",
    ]);
    expect(leftTrees(list, "D:\\temp")).toEqual([]);
  });

  it("takes only <temp>/webforge-scaffolds-<x>/tree, whose parent it may remove", () => {
    const temp = "/tmp";
    expect(isScratchTree("/tmp/webforge-scaffolds-a1/tree", temp)).toBe(true);
    expect(isScratchTree("/tmp/webforge-scaffolds-a1/tree/", temp)).toBe(true);
    // Registered straight in the temporary folder: its parent is the temporary folder itself.
    expect(isScratchTree("/tmp/webforge-scaffolds-a1", temp)).toBe(false);
    expect(isScratchTree("/tmp/webforge-scaffolds-a1/other", temp)).toBe(false);
    expect(isScratchTree("/tmp/webforge-scaffolds-a1/x/tree", temp)).toBe(false);
    expect(isScratchTree("/tmp/webforge-scaffolds-/tree", temp)).toBe(false);
    expect(isScratchTree("/elsewhere/webforge-scaffolds-a1/tree", temp)).toBe(false);
    const list =
      "worktree /tmp/webforge-scaffolds-a1\n\nworktree /tmp/webforge-scaffolds-b2/tree\n";
    expect(leftTrees(list, temp)).toEqual(["/tmp/webforge-scaffolds-b2/tree"]);
  });
});

describe("spawnOf", () => {
  it("runs Node itself without a shell, which would split an argument with spaces on Windows", () => {
    expect(spawnOf("node", "win32", "C:\\node\\node.exe")).toEqual({
      file: "C:\\node\\node.exe",
      shell: false,
    });
    expect(spawnOf("node", "linux", "/usr/bin/node")).toEqual({
      file: "/usr/bin/node",
      shell: false,
    });
  });

  it("runs pnpm through the shell on Windows only, which finds its shim", () => {
    expect(spawnOf("pnpm", "win32", "node.exe")).toEqual({ file: "pnpm", shell: true });
    expect(spawnOf("pnpm", "linux", "node")).toEqual({ file: "pnpm", shell: false });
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
    // What it claims the machine through, and how the quick check reads its arguments (#2722).
    "tools/src/lib/heavy-run-lock.ts",
    "tools/src/lib/heavy-run-places.ts",
    "tools/src/lib/heavy-run-port.ts",
    "tools/src/lib/heavy-run-scan.ts",
    "tools/src/lib/check-quick-args.ts",
    // How new-component checks its icon (#1753).
    "tools/src/lib/lucide.ts",
    "tools/src/lib/component-kinds.ts",
    // What the code they write imports, or new-component reads.
    "packages/site-components/src/frame.tsx",
    "packages/site-components/src/component-def.ts",
    "packages/site-components/src/component-test-kit.test-helper.ts",
    "packages/site-components/src/catalogue/accordion.tsx",
    "packages/i18n/src/en/components/basic.ts",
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
