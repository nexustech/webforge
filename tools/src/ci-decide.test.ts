import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appSpecs } from "./e2e-groups.js";
import { ciJobs, scriptOf, stepOf } from "./lib/ci-jobs.test-helper.js";

// The script `changes` decides with, run as it stands in ci.yml (#2910), with a `gh` that gives a
// pull request's files. The job runs on Linux only, and so does this: the script needs GNU grep
// (`-P`), which macOS lacks. It needs jq too; on CI a missing one fails here, never skips.

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");

const jobs = ciJobs(ci);

/** The decide step's script. */
const script = scriptOf(stepOf(jobs.get("changes"), "Decide which jobs to run"));

/** The script that chooses an E2E part's test projects, in the steps Windows' and Linux's share. */
const projects = scriptOf(stepOf(jobs.get("e2e-linux"), "Choose the test projects"));

const runs =
  process.platform === "linux" &&
  (Boolean(process.env.CI) || spawnSync("jq", ["--version"]).status === 0);

describe.skipIf(!runs)("what ci.yml's changes job decides", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "webforge-ci-decide-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  /** The step's outputs for a run of `event`, on a pull request that changes `files`. */
  function decide(
    event: string,
    {
      files = ["packages/model/src/site.ts"],
      light = false,
      codeOnly = false,
      branch = "feat/a",
      only = "",
      patch = "",
      fullCi = true,
      fails = false,
      specs = "",
      os = "linux",
      status = "modified",
    } = {},
  ) {
    const gh = join(folder, "gh");
    writeFileSync(join(folder, "files"), files.map((file) => `modified\t${file}\n`).join(""));
    writeFileSync(join(folder, "patch"), patch);
    const listed = files.map((filename) => ({ status, filename }));
    writeFileSync(join(folder, "files.json"), JSON.stringify(listed));
    // The test files are asked for with a filter of their own (#3037), which the real jq runs, as
    // GitHub's CLI would. The nightly run's call asks how many commits `main` has had: one. A lockfile's lines are
    // asked for with a filter that names `.patch`.
    writeFileSync(
      gh,
      `#!/bin/bash\ncase "$*" in *commits*) echo 1 ;; *.patch*) cat "${join(folder, "patch")}" ;; *@json*) jq -r "\${!#}" "${join(folder, "files.json")}" ;; *) cat "${join(folder, "files")}" ;; esac\n`,
    );
    chmodSync(gh, 0o755);
    const output = join(folder, "output");
    writeFileSync(output, "");
    const ran = spawnSync("bash", ["-c", script], {
      encoding: "utf8",
      env: {
        PATH: `${folder}${delimiter}${process.env.PATH ?? ""}`,
        EVENT: event,
        REPO: "o/r",
        PR: "7",
        HEAD_REF: branch,
        ONLY: only,
        SPECS: specs,
        CHOSEN_OS: os,
        FULL_CI: String(fullCi),
        LIGHT: String(light),
        CODE_ONLY: String(codeOnly),
        GITHUB_OUTPUT: output,
      },
    });
    expect(ran.stderr).toBe("");
    expect(ran.status).toBe(fails ? 1 : 0);
    const outputs = Object.fromEntries(
      readFileSync(output, "utf8")
        .split("\n")
        .filter((line) => line.includes("="))
        .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
    );
    const list = (name: string): unknown => JSON.parse(outputs[name] ?? "[]");
    const { include = [] } = JSON.parse(outputs["e2e-matrix"] ?? "{}") as {
      include?: { os: string; part: string; browsers: string; edge: boolean }[];
    };
    return {
      said: ran.stdout,
      outputs,
      legs: include.map(({ os, part }) => `${os.split("-")[0]} ${part}`),
      packages: list("package-os"),
      /** The browsers each leg opens: those it installs, or Edge alone. */
      browsers: Object.fromEntries(
        include.map(({ os, part, browsers, edge }) => [
          `${os.split("-")[0]} ${part}`,
          edge ? "edge" : browsers,
        ]),
      ),
    };
  }

  const windows = ["app-1", "app-2", "app-3", "app-4", "export"].map((part) => `windows ${part}`);
  // A full run opens the exported sites in two jobs on macOS (#3067), and one a browser on Windows,
  // none called `export`, a pull request's (#3175).
  const fullWindows = [
    ...windows.filter((leg) => leg !== "windows export"),
    ...["chromium", "edge", "firefox", "webkit"].map((browser) => `windows export-${browser}`),
  ];
  const macos = [
    ...["app-1", "app-2", "app-3", "app-4", "app-5", "export"],
    "export-firefox-webkit",
  ].map((part) => `macos ${part}`);
  const [WINDOWS, MACOS] = ["windows-latest", "macos-latest"];

  it("runs no macOS job on a pull request, whatever the exported site does", () => {
    const run = decide("pull_request");
    expect(run.outputs).toMatchObject({ run: "true", e2e: "true", "all-browsers": "true" });
    expect(run.outputs).toMatchObject({ light: "false" });
    expect(run.outputs.full).toBeUndefined();
    expect(run).toMatchObject({ legs: windows, packages: [WINDOWS] });
  });

  it("runs macOS's packaged app, and nothing else there, for one of macos_paths", () => {
    expect(decide("pull_request", { files: ["apps/desktop/src/main/index.ts"] })).toMatchObject({
      legs: windows,
      packages: [WINDOWS, MACOS],
    });
  });

  it("keeps a light run to Linux, with every Linux job", () => {
    const files = ["apps/desktop/src/main/index.ts", "lefthook.yml"];
    const run = decide("pull_request", { files, light: true });
    expect(run.outputs).toMatchObject({ run: "true", e2e: "true", light: "true" });
  });

  describe("when a run can be code-only (#3168)", () => {
    // Files that would have every other job run, the audit, the secrets and the scaffolds included.
    const files = ["pnpm-lock.yaml", "lefthook.yml", "packages/publish/src/index.ts"];
    const change = { files, patch: "+  electron@45.0.0:\n" };

    it("keeps a light run to the code checks, the unit tests and the help check", () => {
      const { outputs } = decide("pull_request", { ...change, light: true, codeOnly: true });
      const jobs = { run: "true", check: "true", unit: "true", help: "true" };
      expect(outputs).toEqual({ ...jobs, light: "true", "code-only": "true" });
    });

    it("runs every Linux job when the light run can't be code-only", () => {
      const { outputs } = decide("pull_request", { ...change, light: true });
      expect(outputs).toMatchObject({ light: "true", e2e: "true", storybook: "true" });
      expect(outputs).toMatchObject({ audit: "true", secrets: "true", transfer: "true" });
      expect(outputs["code-only"]).toBeUndefined();
    });

    it("changes nothing in a run that isn't light", () => {
      const off = decide("pull_request", change);
      expect(decide("pull_request", { ...change, codeOnly: true })).toEqual(off);
      expect(off.legs).toEqual(windows);
    });

    it("runs everything for the release pull request, and only the help check for a help page", () => {
      const branch = "release-please--branches--main--components--webforge";
      const on = { light: true, codeOnly: true };
      const release = decide("pull_request", { ...on, files: ["CHANGELOG.md"], branch });
      expect(release.outputs.full).toBe("true");
      const help = decide("pull_request", { ...on, files: ["docs/help/layers.md"] });
      expect(help.outputs).toEqual({ run: "false", help: "true" });
    });
  });

  it.each(["schedule", "workflow_dispatch"])("runs everything on every system for %s", (event) => {
    const run = decide(event);
    expect(run.outputs).toMatchObject({ full: "true", run: "true", secrets: "true" });
    expect(run).toMatchObject({
      legs: [...fullWindows, ...macos],
      packages: [WINDOWS, MACOS],
    });
    // Each browser once on each system.
    expect(run.browsers).toMatchObject({
      "windows export-chromium": "chromium",
      "windows export-edge": "edge",
      "windows export-firefox": "firefox",
      "windows export-webkit": "webkit",
      "macos export": "chromium",
      "macos export-firefox-webkit": "firefox webkit",
    });
    // What a pull request's jobs restore: a run on `main` saves the cache of Chromium alone.
    expect(run.browsers["windows app-1"]).toBe("chromium");
  });

  it.each(["packages/model/src/site.ts", "e2e/export/links.spec.ts", "tsconfig.json"])(
    "opens the exported sites on Windows in Chromium alone on a pull request that changes %s (#3067)",
    (file) => {
      const { browsers } = decide("pull_request", { files: [file] });
      expect(Object.keys(browsers)).toEqual(windows);
      expect(new Set(Object.values(browsers))).toEqual(new Set(["chromium"]));
    },
  );

  it("runs the quick checks alone when Run workflow asks for them", () => {
    const { outputs } = decide("workflow_dispatch", { only: "quick" });
    expect(outputs).toEqual({ run: "false", check: "true", unit: "true" });
  });

  it("runs the Storybook shards alone when Run workflow asks for the screenshots (#2951)", () => {
    // No `full`: a pull request's three presets, the only ones with committed screenshots.
    const { outputs } = decide("workflow_dispatch", { only: "screenshots" });
    expect(outputs).toEqual({ run: "false", storybook: "true" });
  });

  it("runs macOS's jobs alone when Run workflow asks for them (#3084)", () => {
    const run = decide("workflow_dispatch", { only: "macos" });
    const { "e2e-matrix": _, "package-os": __, ...outputs } = run.outputs;
    // No `full`: that's what release.yml's full pass and Storybook's every theme go by.
    // Every template's site is opened there (`all-browsers`), as in a full run.
    const said = { "macos-only": "true", run: "true", unit: "true", e2e: "true" };
    expect(outputs).toEqual({ ...said, "all-browsers": "true" });
    expect(run).toMatchObject({ legs: macos, packages: [MACOS] });
    expect(run.browsers["macos export-firefox-webkit"]).toBe("firefox webkit");
  });

  describe("the chosen test files (#3037)", () => {
    const [app, site] = ["e2e/app/add.spec.ts", "e2e/export/links.spec.ts"];
    const legsOf = (outputs: Record<string, string | undefined>) =>
      (
        JSON.parse(outputs["chosen-matrix"] ?? '{"include":[]}') as {
          include: { os: string; part: string; browsers: string }[];
        }
      ).include.map(({ os, part, browsers }) => `${os} ${part}: ${browsers}`);
    const chosenOf = ({ outputs }: ReturnType<typeof decide>) =>
      outputs["e2e-chosen"] === "true" ? (JSON.parse(outputs.chosen ?? "") as string[]) : undefined;

    it("are a pull request's own, repeated on Linux and run on macOS, beside its other jobs", () => {
      const run = decide("pull_request", { files: [app, "packages/model/src/site.ts", site] });
      expect(chosenOf(run)).toEqual([app, site]);
      expect(legsOf(run.outputs)).toEqual([
        "ubuntu-latest chosen: chromium",
        "macos-latest chosen: chromium firefox webkit",
      ]);
      expect(run.outputs).toMatchObject({ run: "true", e2e: "true" });
      expect(run.legs).toEqual(windows);
      expect(run.said).not.toContain("::notice");
    });

    it("install no other browser for the app's files alone", () => {
      expect(legsOf(decide("pull_request", { files: [app] }).outputs)).toEqual([
        "ubuntu-latest chosen: chromium",
        "macos-latest chosen: chromium",
      ]);
    });

    it("are none for a file taken away, another kind of test, or a helper, which is said", () => {
      expect(chosenOf(decide("pull_request", { files: [app], status: "removed" }))).toBeUndefined();
      const others = ["e2e/visual/stories.spec.ts", "e2e/packaged/a.spec.ts", "e2e/app/launch.ts"];
      const run = decide("pull_request", { files: others });
      expect(chosenOf(run)).toBeUndefined();
      expect(run.said).toContain("::notice title=A shared test helper changed::");
    });

    it("are left out of the queue's light run, and of a full one", () => {
      expect(chosenOf(decide("pull_request", { files: [app], light: true }))).toBeUndefined();
      const branch = "release-please--branches--main--components--webforge";
      expect(chosenOf(decide("pull_request", { files: [app], branch }))).toBeUndefined();
      expect(chosenOf(decide("schedule", { files: [app] }))).toBeUndefined();
    });

    it("run on Linux alone while macOS is switched off", () => {
      const { outputs } = decide("pull_request", { files: [app], fullCi: false });
      expect(legsOf(outputs)).toEqual(["ubuntu-latest chosen: chromium"]);
    });

    it.each([
      ["a space", "e2e/app/a b.spec.ts"],
      ["quotes", `e2e/app/a"$(id)'b.spec.ts`],
      ["a line end", "e2e/app/a\ne2e-chosen=false\nb.spec.ts"],
    ])("keep a name with %s whole, for the script to refuse", (_, name) => {
      expect(chosenOf(decide("pull_request", { files: [name] }))).toEqual([name]);
    });

    it("are alone when named from Run workflow, on the system asked for", () => {
      const specs = "app/add.spec.ts  export/links.spec.ts ";
      const run = decide("workflow_dispatch", { only: "e2e", specs, os: "windows" });
      expect(chosenOf(run)).toEqual(["app/add.spec.ts", "export/links.spec.ts"]);
      expect(legsOf(run.outputs)).toEqual(["windows-latest chosen: chromium firefox webkit"]);
      const { chosen: _, "chosen-matrix": __, ...others } = run.outputs;
      expect(others).toEqual({ run: "false", "e2e-chosen": "true" });
    });

    it("are refused from Run workflow with no name, or on a system switched off", () => {
      const only = "e2e";
      const none = decide("workflow_dispatch", { only, specs: " ", fails: true });
      expect(none.said).toContain("No test file is named");
      const off = { only, specs: "app/add.spec.ts", os: "macos", fullCi: false, fails: true };
      expect(decide("workflow_dispatch", off).said).toContain("switched off");
    });
  });

  it("refuses macOS's jobs while macOS is switched off", () => {
    const run = decide("workflow_dispatch", { only: "macos", fullCi: false, fails: true });
    expect(run.said).toContain("::error::macOS is switched off");
    expect(run.outputs).toEqual({});
  });

  it("runs one of dialog-fit's rounds on Windows, and all for what moves a dialog (#3030)", () => {
    const rounds = (files: string[], patch = "") =>
      decide("pull_request", { files, patch }).outputs["fit-rounds"];
    expect(rounds(["packages/editor-ui/src/dialog.tsx"])).toBe("one");
    expect(rounds(["packages/model/src/site.ts", "e2e/app/dialog-fit/cases.ts"])).toBe("all");
    expect(rounds(["apps/desktop/src/shared/title-bar.ts"])).toBe("all");
    expect(rounds(["pnpm-lock.yaml"], "+  electron@45.0.0:\n")).toBe("all");
    expect(rounds(["pnpm-lock.yaml"], "+  electron-to-chromium@1.6.0:\n")).toBe("one");
    expect(rounds(["pnpm-lock.yaml"], "+  better-sqlite3@13.0.0:\n")).toBe("one");
  });

  it.each(["schedule", "workflow_dispatch"])("leaves no round out for %s (#3030)", (event) => {
    expect(decide(event).outputs["fit-rounds"]).toBeUndefined();
  });

  it("runs macOS's packaged app for a new Electron or native module, and no other package", () => {
    const packages = (patch: string) =>
      decide("pull_request", { files: ["pnpm-lock.yaml"], patch }).packages;
    expect(packages("+  electron@45.0.0:\n")).toEqual([WINDOWS, MACOS]);
    expect(packages("+  better-sqlite3@13.0.0:\n")).toEqual([WINDOWS, MACOS]);
    expect(packages("+  zod@5.0.0:\n")).toEqual([WINDOWS]);
  });

  it("runs everything for the release pull request", () => {
    const branch = "release-please--branches--main--components--webforge";
    const run = decide("pull_request", { files: ["CHANGELOG.md", "package.json"], branch });
    expect(run.outputs.full).toBe("true");
    expect(run.legs).toEqual([...fullWindows, ...macos]);
  });

  it("runs a pull request too large to list as a pull request, not in full", () => {
    const files = Array.from({ length: 3000 }, (_, at) => `packages/model/src/${at}.ts`);
    const run = decide("pull_request", { files });
    expect(run.outputs).toMatchObject({ full: "false", bench: "true" });
    expect(run.legs).toEqual(windows);
  });

  it("runs no end-to-end test, story or benchmark for test helpers alone, .tsx ones too", () => {
    const files = [
      "apps/desktop/src/renderer/testing/calls/publish-entries.test-helper.tsx",
      "apps/desktop/src/main/fake-ipc.test-helper.ts",
      "packages/site-components/src/example.test-helper.tsx",
      "packages/model/src/site.test.tsx",
    ];
    const run = decide("pull_request", { files });
    expect(run.outputs).toMatchObject({ run: "true", e2e: "false", "all-browsers": "false" });
    expect(run.outputs).toMatchObject({ storybook: "false", bench: "false" });
    expect(run.packages).not.toContain(MACOS);
    // Near misses: product code named much the same.
    const near = ["packages/model/src/test-helper.ts", "packages/model/src/a.test-helperXts"];
    for (const file of near) {
      expect(decide("pull_request", { files: [file] }).outputs, file).toMatchObject({
        e2e: "true",
      });
    }
  });

  it("runs nothing for docs", () => {
    expect(decide("pull_request", { files: ["docs/a.md"] }).outputs).toMatchObject({
      run: "false",
      help: "false",
    });
  });

  it.each(["docs/help/layers.md", "docs/extending.md"])(
    "runs the job that checks %s when it alone changes (HP-5, #1753)",
    (file) => {
      expect(decide("pull_request", { files: [file] }).outputs).toMatchObject({
        run: "false",
        help: "true",
      });
    },
  );
});

describe.skipIf(!runs)("the test projects an E2E part runs (#3067)", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "webforge-ci-projects-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  function choose(
    os: string,
    part: string,
    browsers: string,
    edge: string,
    { openedNext = false, fitRounds = "" } = {},
  ) {
    const [output, summary] = [join(folder, "output"), join(folder, "summary")];
    writeFileSync(output, "");
    writeFileSync(summary, "");
    const ran = spawnSync("bash", ["-c", projects], {
      encoding: "utf8",
      cwd: ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        RUNNER_OS: os,
        PART: part,
        BROWSERS: browsers,
        EDGE: edge,
        APP_GROUPS: "4",
        OPENED_NEXT: String(openedNext),
        FIT_ROUNDS: fitRounds,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
      },
    });
    expect(ran.stderr).toBe("");
    expect(ran.status).toBe(0);
    return {
      specs: [...readFileSync(output, "utf8").matchAll(/app\/[\w./-]+/g)].map(([spec]) => spec),
      projects: [...readFileSync(output, "utf8").matchAll(/--project=([\w-]+)/g)].map((m) => m[1]),
      log: ran.stdout,
      summary: readFileSync(summary, "utf8"),
    };
  }

  it("are Chromium's on a pull request's Windows, which says the others were left out", () => {
    const run = choose("Windows", "export", "chromium", "false");
    expect(run.projects).toEqual(["export-setup", "export-chromium"]);
    expect(run.log).toContain("::notice title=Browsers left out on Windows::");
    for (const said of [run.log, run.summary]) {
      expect(said).toContain("Edge, Firefox and WebKit did not run there");
    }
  });

  it.each([
    ["Windows", "export-chromium", "chromium", "false", ["export-chromium"]],
    ["Windows", "export-edge", "chromium", "true", ["export-msedge"]],
    ["Windows", "export-firefox", "firefox", "false", ["export-firefox"]],
    ["Windows", "export-webkit", "webkit", "false", ["export-webkit"]],
    [
      "macOS",
      "export-firefox-webkit",
      "firefox webkit",
      "false",
      ["export-firefox", "export-webkit"],
    ],
    ["macOS", "export", "chromium", "false", ["export-chromium"]],
    ["Linux", "export", "chromium", "", ["export-chromium"]],
  ])(
    "are all a job was given, with nothing said left out: %s %s",
    (os, part, browsers, edge, all) => {
      const run = choose(os, part, browsers, edge);
      expect(run).toEqual({ specs: [], projects: ["export-setup", ...all], log: "", summary: "" });
    },
  );

  it("are the export alone where Linux's other jobs open it (#3084)", () => {
    const run = choose("Linux", "export", "chromium", "", { openedNext: true });
    expect(run.projects).toEqual(["export-setup"]);
  });

  it("leave out all but one of dialog-fit's rounds on Windows, and say so once (#3030)", () => {
    const parts = [1, 2, 3, 4].map((part) =>
      choose("Windows", `app-${part}`, "chromium", "false", { fitRounds: "one" }),
    );
    const rounds = parts.flatMap((part) => part.specs.filter((spec) => spec.includes("-fit/")));
    expect(rounds).toEqual(["app/dialog-fit/960-dark.spec.ts"]);
    for (const said of [parts[0]?.log, parts[0]?.summary]) {
      expect(said).toContain("Its other rounds did not run there");
    }
    expect(parts.slice(1).map((part) => part.log + part.summary)).toEqual(["", "", ""]);
  });

  it.each([
    ["Linux", "one"],
    ["Windows", "all"],
    ["Windows", ""],
  ])("run every round on %s when told %j", (os, fitRounds) => {
    const parts = [1, 2, 3, 4].map((part) => choose(os, `app-${part}`, "", "", { fitRounds }));
    expect(parts.flatMap((part) => part.specs).toSorted()).toEqual(appSpecs(join(ROOT, "e2e")));
    expect(parts.map((part) => part.log + part.summary).join("")).toBe("");
  });

  it("are asked for with what `legs` gave the job", () => {
    const linux = jobs.get("e2e-linux") ?? "";
    expect(linux).toContain(`\n      BROWSERS: \${{ matrix.browsers || 'chromium' }}\n`);
    expect(stepOf(linux, "Choose the test projects")).toContain(
      `\n          EDGE: \${{ matrix.edge }}\n`,
    );
    expect(stepOf(linux, "Choose the test projects")).toContain(
      `\n          OPENED_NEXT: \${{ runner.os == 'Linux' && needs.changes.outputs.all-browsers == 'true' }}\n          FIT_ROUNDS: \${{ needs.changes.outputs.fit-rounds }}\n`,
    );
  });
});
