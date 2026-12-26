import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ciJobs } from "./lib/ci-jobs.test-helper.js";

// The script `changes` decides with, run as it stands in ci.yml (#2910), with a `gh` that gives a
// pull request's files. It needs bash and jq, as CI's Linux runners have.

const ci = readFileSync(
  fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)),
  "utf8",
);

/** The decide step's script. */
function script(): string {
  const step = (ciJobs(ci).get("changes") ?? "").split("- name: Decide which jobs to run")[1];
  const lines = (step?.split("        run: |\n")[1] ?? "").split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  const own = end === -1 ? lines : lines.slice(0, end);
  return own.map((line) => line.slice(10)).join("\n");
}

const hasJq = process.platform !== "win32" && spawnSync("jq", ["--version"]).status === 0;

describe.skipIf(!hasJq && !(process.env.CI && process.platform === "linux"))(
  "what ci.yml's changes job decides",
  () => {
    let folder = "";
    beforeEach(() => {
      folder = mkdtempSync(join(tmpdir(), "webforge-ci-decide-"));
    });
    afterEach(() => rmSync(folder, { recursive: true, force: true }));

    /** The step's outputs for a run of `event`, on a pull request that changes `files`. */
    function decide(
      event: string,
      { files = ["packages/model/src/site.ts"], light = false, branch = "feat/a", only = "" } = {},
    ) {
      const gh = join(folder, "gh");
      writeFileSync(join(folder, "files"), files.map((file) => `modified\t${file}\n`).join(""));
      // The nightly run's call asks how many commits `main` has had: one.
      writeFileSync(
        gh,
        `#!/bin/bash\ncase "$2" in *commits*) echo 1 ;; *) cat "${join(folder, "files")}" ;; esac\n`,
      );
      chmodSync(gh, 0o755);
      const output = join(folder, "output");
      writeFileSync(output, "");
      const ran = spawnSync("bash", ["-c", script()], {
        encoding: "utf8",
        env: {
          PATH: `${folder}${delimiter}${process.env.PATH ?? ""}`,
          EVENT: event,
          REPO: "o/r",
          PR: "7",
          HEAD_REF: branch,
          ONLY: only,
          LIGHT: String(light),
          GITHUB_OUTPUT: output,
        },
      });
      expect(ran.stderr).toBe("");
      expect(ran.status).toBe(0);
      const outputs = Object.fromEntries(
        readFileSync(output, "utf8")
          .split("\n")
          .filter((line) => line.includes("="))
          .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
      );
      const list = (name: string): unknown => JSON.parse(outputs[name] ?? "[]");
      const { include = [] } = JSON.parse(outputs["e2e-matrix"] ?? "{}") as {
        include?: { os: string; part: string }[];
      };
      return {
        outputs,
        legs: include.map(({ os, part }) => `${os.split("-")[0]} ${part}`),
        packages: list("package-os"),
        secrets: list("secrets-os"),
      };
    }

    const windows = ["app-1", "app-2", "app-3", "app-4", "export"].map((part) => `windows ${part}`);
    const macos = ["app-1", "app-2", "app-3", "app-4", "app-5", "export"].map(
      (part) => `macos ${part}`,
    );
    const [LINUX, WINDOWS, MACOS] = ["ubuntu-latest", "windows-latest", "macos-latest"];

    it("runs no macOS job on a pull request, whatever the exported site does", () => {
      const run = decide("pull_request");
      expect(run.outputs).toMatchObject({ run: "true", e2e: "true", "all-browsers": "true" });
      expect(run.outputs).toMatchObject({ light: "false" });
      expect(run.outputs.full).toBeUndefined();
      expect(run).toMatchObject({ legs: windows, packages: [WINDOWS], secrets: [LINUX, WINDOWS] });
    });

    it("runs macOS's packaged app, and nothing else there, for one of macos_paths", () => {
      expect(decide("pull_request", { files: ["apps/desktop/src/main/index.ts"] })).toMatchObject({
        legs: windows,
        packages: [WINDOWS, MACOS],
        secrets: [LINUX, WINDOWS],
      });
    });

    it("keeps a light run to Linux, with every Linux job", () => {
      const files = ["apps/desktop/src/main/index.ts", "lefthook.yml"];
      const run = decide("pull_request", { files, light: true });
      expect(run.outputs).toMatchObject({ run: "true", e2e: "true", light: "true" });
      expect(run.secrets).toEqual([LINUX]);
    });

    it.each(["schedule", "workflow_dispatch"])(
      "runs everything on every system for %s",
      (event) => {
        const run = decide(event);
        expect(run.outputs).toMatchObject({ full: "true", run: "true", secrets: "true" });
        expect(run).toMatchObject({
          legs: [...windows, ...macos],
          packages: [WINDOWS, MACOS],
          secrets: [LINUX, WINDOWS, MACOS],
        });
      },
    );

    it("runs the quick checks alone when Run workflow asks for them", () => {
      const { outputs } = decide("workflow_dispatch", { only: "quick" });
      expect(outputs).toEqual({ run: "false", check: "true" });
    });

    it("runs everything for the release pull request", () => {
      const branch = "release-please--branches--main--components--webforge";
      const run = decide("pull_request", { files: ["CHANGELOG.md", "package.json"], branch });
      expect(run.outputs.full).toBe("true");
      expect(run.legs).toEqual([...windows, ...macos]);
    });

    it("runs a pull request too large to list as a pull request, not in full", () => {
      const files = Array.from({ length: 3000 }, (_, at) => `packages/model/src/${at}.ts`);
      const run = decide("pull_request", { files });
      expect(run.outputs).toMatchObject({ full: "false", bench: "true" });
      expect(run.legs).toEqual(windows);
    });

    it("runs nothing for docs", () => {
      expect(decide("pull_request", { files: ["docs/a.md"] }).outputs).toMatchObject({
        run: "false",
        help: "false",
      });
    });
  },
);
