import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { API_VERSION } from "@webforge/tools/lib/branch-run";
import { counted, RETRY_PAUSES_MS } from "@webforge/tools/lib/ci-runs";
import { git } from "@webforge/tools/lib/git";
import { beforeEach, describe, expect, it } from "vitest";
import { ciJobs, scriptOf, stepOf } from "./lib/ci-jobs.test-helper.js";
import {
  ARTIFACT,
  bringIn,
  checkedFiles,
  LAST_JOB,
  LIST,
  parseArgs,
  redraw,
  SCREENSHOT,
} from "./visual-github.js";

const COMMIT = "a".repeat(40);
const OTHER = "b".repeat(40);
const PNG = Buffer.from("89504e470d0a1a0a00", "hex");
const STORY = "e2e/visual/__screenshots__/tabs--a--dark.png";
const NEW_STORY = "e2e/visual/__screenshots__/tabs--b--dark.png";
const THUMBNAIL = "packages/templates/templates/cafe/thumbnail.png";

const tempDir = tempDirFactory("webforge-visual-github-");
let folder = "";
beforeEach(() => {
  folder = tempDir();
});

function write(path: string, content: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** An artifact unpacked in `at`: `files`, and a list of them unless `list` says otherwise. */
function artifact(
  at: string,
  files: Readonly<Record<string, string | Buffer>>,
  list: readonly string[] = Object.keys(files),
): string {
  mkdirSync(at, { recursive: true });
  for (const [path, content] of Object.entries(files)) write(join(at, path), content);
  write(join(at, LIST), list.map((path) => `${path}\n`).join(""));
  return at;
}

type FakeJob = { name: string; conclusion: string | null };
const shard = (number: number, conclusion: string | null = "success"): FakeJob => ({
  name: `Storybook (axe and screenshots, ${number}/4)`,
  conclusion,
});
const last = (conclusion: string | null = "success"): FakeJob => ({ name: LAST_JOB, conclusion });
const PASSED = [shard(1), shard(2), shard(3), shard(4), last()];

/** A git and a GitHub: a pushed branch, and a run whose jobs have ended at their second look. */
function world(
  given: {
    branch?: string;
    status?: string[];
    /** HEAD at each time it's asked, the last one repeated. */
    here?: string[];
    /** The branch on GitHub at each time it's asked; "" when it isn't there. */
    pushed?: string[];
    runOf?: string;
    conclusion?: string;
    jobs?: FakeJob[];
    artifacts?: Record<number, Record<string, string | Buffer>>;
    /** The shard whose artifact GitHub doesn't have. */
    lost?: number;
    draft?: boolean;
    endless?: boolean;
    log?: string;
    /** What the first reads of the jobs fail with, a try each. */
    jobsFail?: string[];
  } = {},
) {
  const { here = [COMMIT], pushed = [COMMIT], jobs = PASSED, artifacts = {} } = given;
  const root = join(folder, "checkout");
  write(join(root, STORY), "old");
  const calls: string[][] = [];
  const lines: string[] = [];
  const asked = { here: 0, pushed: 0, jobs: 0 };
  const failures = [...(given.jobsFail ?? [])];
  const ended = () => given.endless !== true && asked.jobs > 1;
  let clock = 0;
  const next = (answers: readonly string[], at: number) => answers[at] ?? answers.at(-1) ?? "";
  const io = {
    root,
    log: (line: string) => lines.push(line),
    pause: async (ms: number) => {
      clock += ms;
    },
    now: () => clock,
    git: (args: readonly string[]) => {
      switch (args[0]) {
        case "branch":
          return `${given.branch ?? "feat/a"}\n`;
        case "status":
          return (given.status ?? []).map((entry) => `${entry}\0`).join("");
        case "rev-parse":
          return `${next(here, asked.here++)}\n`;
        case "ls-remote": {
          const sha = next(pushed, asked.pushed++);
          if (sha === "offline") throw new Error("Could not resolve host");
          return sha === "" ? "" : `${sha}\trefs/heads/feat/a\n`;
        }
        default:
          throw new Error(`git ${args.join(" ")}`);
      }
    },
    gh: counted(
      async (args) => {
        calls.push([...args]);
        const path = args.find((arg) => arg.startsWith("repos/")) ?? "";
        if (args[0] === "pr") return JSON.stringify([{ number: 9, isDraft: given.draft ?? true }]);
        if (args[0] === "run") {
          const at = args[args.indexOf("--dir") + 1] ?? "";
          const number = Number(args[args.indexOf("--name") + 1]?.split("-").at(-1));
          if (number === given.lost) throw new Error("no artifact matches any of the names");
          artifact(at, artifacts[number] ?? {});
          return "";
        }
        if (path.endsWith("/dispatches")) return JSON.stringify({ workflow_run_id: 7 });
        if (path.endsWith("/cancel")) return "";
        if (path.endsWith("/logs")) return given.log ?? "";
        if (path.includes("/jobs?")) {
          const words = failures.shift();
          if (words !== undefined) throw new Error(`Command failed: gh api ${path}\n${words}`);
          asked.jobs++;
          return JSON.stringify(
            jobs.map(({ name, conclusion }, id) => ({
              id,
              name,
              status: ended() ? "completed" : "in_progress",
              conclusion: ended() ? conclusion : null,
              html_url: `https://github.com/o/r/job/${id}`,
            })),
          );
        }
        return JSON.stringify({
          status: ended() ? "completed" : "in_progress",
          conclusion: ended() ? (given.conclusion ?? "success") : null,
          head_sha: given.runOf ?? COMMIT,
          html_url: "https://github.com/o/r/actions/runs/7",
        });
      },
      1000,
      "",
      async () => undefined,
    ),
  };
  const did = (part: string) => calls.filter((args) => args.some((arg) => arg.includes(part)));
  return { io, root, calls, lines, did };
}

const read = (root: string, path: string) => readFileSync(join(root, path));

describe("parseArgs", () => {
  it("takes nothing, or the run to pick up", () => {
    expect(parseArgs([])).toEqual({});
    expect(parseArgs(["--run", "7"])).toEqual({ run: "7" });
  });

  it("refuses anything else", () => {
    expect(() => parseArgs(["--run", "7/../8"])).toThrow("--run takes a run's number");
    expect(() => parseArgs(["--grep", "Picker"])).toThrow("--grep");
  });
});

describe("a redraw", () => {
  it("starts a run of the branch, waits, and brings in what every shard changed", async () => {
    const { io, root, lines, did } = world({
      artifacts: { 1: { [STORY]: PNG }, 2: { [NEW_STORY]: PNG }, 4: { [THUMBNAIL]: PNG } },
    });
    await redraw(io, {});
    expect(did("/dispatches")).toEqual([
      expect.arrayContaining([
        ...["POST", `X-GitHub-Api-Version: ${API_VERSION}`],
        ...["ref=feat/a", "inputs[only]=screenshots"],
      ]),
    ]);
    expect(did("download").map((args) => args[args.indexOf("--name") + 1])).toEqual(
      [1, 2, 3, 4].map((number) => `${ARTIFACT}-${number}`),
    );
    for (const path of [STORY, NEW_STORY, THUMBNAIL]) expect(read(root, path)).toEqual(PNG);
    expect(lines).toContain(
      "Done: 1 changed and 2 new. Look at them (git status, git diff), then commit them.",
    );
    expect(lines).toContain("Started run 7. If this is stopped: pnpm visual:github --run 7");
    expect(did("/cancel")).toEqual([]);
  });

  it("says so when nothing changed, and nothing of the jobs a redraw leaves out", async () => {
    const { io, lines } = world({ jobs: [...PASSED, { name: "Check", conclusion: "skipped" }] });
    await redraw(io, {});
    expect(lines.at(-1)).toBe("Every screenshot GitHub drew matches the one committed.");
    expect(lines).toContain("  Storybook (axe and screenshots, 1/4): success");
    expect(lines).not.toContain("  Check: skipped");
  });

  it("picks up a run already started, whatever has been edited since, and says so", async () => {
    const { io, root, lines, did } = world({
      status: [" M packages/a.ts"],
      artifacts: { 3: { [STORY]: PNG } },
    });
    await redraw(io, { run: "7" });
    expect(did("/dispatches")).toEqual([]);
    expect(read(root, STORY)).toEqual(PNG);
    expect(lines.at(-1)).toBe("GitHub drew aaaaaaaaa, without the changes made here since.");
  });

  it("waits out a dropped connection, longer than one look's tries", async () => {
    // As gh 2.97 prints it.
    const dropped =
      "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com";
    const { io, root, lines, did } = world({
      jobsFail: Array(RETRY_PAUSES_MS.length + 2).fill(dropped),
      artifacts: { 1: { [STORY]: PNG } },
    });
    await redraw(io, {});
    expect(lines).toContain("  GitHub can't be reached just now: asking again in a minute.");
    expect(did("/cancel")).toEqual([]);
    expect(read(root, STORY)).toEqual(PNG);
  });

  it("says how to copy them again when a file can't be written", async () => {
    const { io, root } = world({ artifacts: { 1: { [STORY]: PNG }, 2: { [THUMBNAIL]: PNG } } });
    mkdirSync(join(root, THUMBNAIL), { recursive: true });
    await expect(redraw(io, {})).rejects.toThrow("pnpm visual:github --run 7");
  });

  it("names the uncommitted screenshots GitHub didn't send back, as they're out of date", async () => {
    const status = [` M ${STORY}`, `?? ${NEW_STORY}`];
    const { io, lines } = world({ status, artifacts: { 1: { [NEW_STORY]: PNG } } });
    await redraw(io, {});
    expect(lines.at(-1)).toContain("aren't what GitHub drew");
    expect(lines.at(-1)).toContain(STORY);
    expect(lines.at(-1)).not.toContain(NEW_STORY);
  });

  it("warns when the branch's pull request is ready, as each push starts its CI", async () => {
    const ready = world({ draft: false });
    await redraw(ready.io, {});
    expect(ready.lines[0]).toContain("Pull request 9 is ready");
    const draft = world({ draft: true });
    await redraw(draft.io, {});
    expect(draft.lines.join("\n")).not.toContain("is ready");
  });
});

describe("before it starts a run, it stops when", () => {
  it.each([
    ["no branch is checked out", { branch: "" }, "No branch is checked out"],
    ["the branch isn't on GitHub", { pushed: [""] }, "feat/a isn't on GitHub"],
    ["GitHub has another commit", { pushed: [OTHER] }, "is at bbbbbbbbb on GitHub"],
    ["a file outside the screenshots changed", { status: [" M a.ts"] }, "aren't committed"],
    ["a new file isn't added", { status: ["?? new.stories.tsx"] }, "new.stories.tsx"],
    ["a screenshot's deletion isn't committed", { status: [` D ${STORY}`] }, "deletion"],
  ])("%s", async (_, given, why) => {
    const { io, calls } = world(given);
    await expect(redraw(io, {})).rejects.toThrow(why);
    expect(calls).toEqual([]);
  });

  it("doesn't mind screenshots redrawn here and not committed yet", async () => {
    const { io, did } = world({ status: [` M ${STORY}`, `?? ${NEW_STORY}`] });
    await redraw(io, {});
    expect(did("/dispatches")).toHaveLength(1);
  });
});

describe("it writes nothing when", () => {
  const artifacts = { 1: { [STORY]: PNG } };

  it.each([
    ["here", { here: [COMMIT, OTHER] }, "The checkout has moved on"],
    ["on GitHub", { pushed: [COMMIT, OTHER] }, "feat/a has moved on"],
  ])("the branch moves on %s, and it cancels its run", async (_, given, why) => {
    const { io, root, did } = world({ ...given, artifacts });
    await expect(redraw(io, {})).rejects.toThrow(why);
    expect(did("/cancel")).toHaveLength(1);
    expect(read(root, STORY).toString()).toBe("old");
  });

  it("the branch moved on while the files came down", async () => {
    const { io, root, did } = world({ here: [COMMIT, COMMIT, OTHER], artifacts });
    await expect(redraw(io, {})).rejects.toThrow("The checkout has moved on");
    expect(did("download")).toHaveLength(4);
    expect(read(root, STORY).toString()).toBe("old");
  });

  it("the run draws another commit, cancelling it only if it started it", async () => {
    const own = world({ runOf: OTHER, artifacts });
    await expect(redraw(own.io, {})).rejects.toThrow("Run 7 draws bbbbbbbbb, not aaaaaaaaa");
    expect(own.did("/cancel")).toHaveLength(1);
    const theirs = world({ runOf: OTHER, artifacts });
    await expect(redraw(theirs.io, { run: "7" })).rejects.toThrow("Run 7 draws");
    expect(theirs.did("/cancel")).toEqual([]);
  });

  it("a shard failed: it names the shard, its tests, and how to go on", async () => {
    const { io, root, did } = world({
      conclusion: "failure",
      jobs: [shard(1), shard(2, "failure"), shard(3), shard(4), last("failure")],
      log: "  1 failed\n    [stories] › visual/stories.spec.ts:400:9 › Tabs › A (dark) \n",
      artifacts,
    });
    const error = await redraw(io, {}).catch(String);
    expect(error).toContain("The redraw isn't finished, so nothing was written.");
    expect(error).toContain("Storybook (axe and screenshots, 2/4): failure");
    expect(error).toContain("  [stories] › visual/stories.spec.ts:400:9 › Tabs › A (dark)");
    expect(error).toContain("gh run rerun 7 --failed");
    expect(error).toContain("pnpm visual:github --run 7");
    expect(error).not.toContain(LAST_JOB);
    expect(did("download")).toEqual([]);
    expect(read(root, STORY).toString()).toBe("old");
  });

  it("the run was cancelled", async () => {
    const { io } = world({ conclusion: "cancelled", artifacts });
    await expect(redraw(io, {})).rejects.toThrow("Run 7 was cancelled");
  });

  it.each([
    ["isn't a redraw", [...PASSED.slice(0, -1), { ...last(), name: "CI passed" }], "isn't a"],
    ["lacks a shard", [shard(1), shard(2), shard(3), last()], "without every Storybook shard"],
    ["skipped them all", [last()], "without every Storybook shard"],
  ])("the run %s", async (_, jobs, why) => {
    const { io, did } = world({ jobs, artifacts });
    await expect(redraw(io, { run: "7" })).rejects.toThrow(why);
    expect(did("download")).toEqual([]);
  });

  it("one shard's files are missing: it writes none of the others'", async () => {
    const { io, root } = world({ artifacts: { 1: { [STORY]: PNG } }, lost: 4 });
    await expect(redraw(io, {})).rejects.toThrow("no artifact matches any of the names");
    expect(String(read(root, STORY))).toBe("old");
  });

  it("an ordinary run of CI failed: it says what it is, not how to re-run it", async () => {
    const jobs = [shard(1, "failure"), { name: "CI passed", conclusion: "failure" }];
    const { io } = world({ conclusion: "failure", jobs });
    const error = await redraw(io, { run: "7" }).catch(String);
    expect(error).toContain("Run 7 isn't a redraw");
    expect(error).not.toContain("rerun");
  });

  it("GitHub refuses to say how the run goes, saying how to pick it up", async () => {
    const { io, root, did } = world({ jobsFail: ["gh: Forbidden (HTTP 403)"], artifacts });
    const error = await redraw(io, {}).catch(String);
    expect(error).toContain("HTTP 403");
    expect(error).toContain("pnpm visual:github --run 7");
    expect(did("/cancel")).toEqual([]);
    expect(read(root, STORY).toString()).toBe("old");
  });

  it("the run goes on too long, saying how to pick it up", async () => {
    const { io, did } = world({ endless: true });
    await expect(redraw(io, {})).rejects.toThrow("pnpm visual:github --run 7");
    expect(did("/cancel")).toEqual([]);
  });

  it("GitHub can't say, at the end, where the branch is; a moment's break while waiting is no answer", async () => {
    const wait = world({ pushed: [COMMIT, "offline", COMMIT], artifacts });
    await redraw(wait.io, {});
    expect(read(wait.root, STORY)).toEqual(PNG);
    const end = world({ pushed: [COMMIT, COMMIT, "offline"], artifacts });
    await expect(redraw(end.io, {})).rejects.toThrow("Could not resolve host");
    expect(read(end.root, STORY).toString()).toBe("old");
  });
});

describe("what may be written", () => {
  it("is every screenshot and thumbnail there is", () => {
    const repo = join(import.meta.dirname, "../..");
    const shots = readdirSync(join(repo, "e2e/visual/__screenshots__"));
    const templates = readdirSync(join(repo, "packages/templates/templates"), {
      withFileTypes: true,
    }).filter((entry) => entry.isDirectory());
    const paths = [
      ...shots.map((name) => `e2e/visual/__screenshots__/${name}`),
      ...templates.map(({ name }) => `packages/templates/templates/${name}/thumbnail.png`),
    ];
    expect(paths.length).toBeGreaterThan(1000);
    expect(paths.filter((path) => !SCREENSHOT.test(path))).toEqual([]);
  });

  it.each([
    "e2e/visual/__screenshots__/../../app/a.png",
    "../e2e/visual/__screenshots__/a.png",
    "/e2e/visual/__screenshots__/a.png",
    "C:/e2e/visual/__screenshots__/a.png",
    "e2e\\visual\\__screenshots__\\a.png",
    "e2e/visual/__screenshots__/..\\a.png",
    "e2e/visual/__screenshots__/more/a.png",
    "e2e/visual/__screenshots__/.png",
    "e2e/visual/__screenshots__/a.png\n",
    "e2e/visual/__screenshots__/a.ts",
    "e2e/visual/stories.spec.ts",
    "packages/templates/templates/cafe/site.json",
    "packages/templates/templates/thumbnail.png",
    "packages/templates/templates/../thumbnail.png",
    "package.json",
  ])("isn't %j", (path) => {
    expect(SCREENSHOT.test(path)).toBe(false);
  });

  it.each([
    ["a file from elsewhere", { [STORY]: PNG, "package.json": "{}" }, undefined, "package.json"],
    ["a file that isn't a PNG", { [STORY]: "<svg/>" }, undefined, "isn't a PNG"],
    ["a file it doesn't list", { [STORY]: PNG }, [], "differ on"],
    ["no file for one it lists", {}, [STORY], "differ on"],
  ])("isn't anything from a download with %s", (_, files, list, why) => {
    const root = join(folder, "root");
    const good = artifact(join(folder, "1"), { [NEW_STORY]: PNG });
    const bad = artifact(join(folder, "2"), files, list);
    expect(() => bringIn(root, [good, bad])).toThrow(why);
    expect(existsSync(root)).toBe(false);
  });

  it("isn't anything from a download with no list", () => {
    expect(() => checkedFiles(folder)).toThrow(`no ${LIST}`);
  });

  it("isn't a link in the download, or behind one in the checkout", () => {
    const outside = join(folder, "outside");
    mkdirSync(outside);
    // A junction, as Windows lets only an administrator make a file's link.
    const linked = artifact(join(folder, "1"), {});
    symlinkSync(outside, join(linked, "e2e"), "junction");
    expect(() => checkedFiles(linked)).toThrow("e2e in the download isn't a plain file");

    const root = join(folder, "root");
    mkdirSync(join(root, "e2e/visual"), { recursive: true });
    symlinkSync(outside, join(root, "e2e/visual/__screenshots__"), "junction");
    const good = artifact(join(folder, "2"), { [STORY]: PNG });
    expect(() => bringIn(root, [good])).toThrow("behind a link");
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe("the root script", () => {
  it("runs this file, without claiming the machine", () => {
    const { scripts } = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(scripts["visual:github"]).toBe("node tools/src/visual-github.ts");
  });
});

// The step runs in CI's Linux container only, and uses GNU cp and xargs.
describe.skipIf(process.platform !== "linux")("what a shard gathers", () => {
  const ci = readFileSync(join(import.meta.dirname, "../../.github/workflows/ci.yml"), "utf8");
  const script = scriptOf(stepOf(ciJobs(ci).get("visual"), "Gather the redrawn screenshots"));

  /** Runs the step as it stands in ci.yml, in a checkout where `drawn` was written. */
  function gather(drawn: Readonly<Record<string, string | Buffer>>): string {
    const root = join(folder, "work");
    const inRoot = (...args: string[]) => git(["-C", root, ...args]);
    write(join(root, STORY), "old");
    write(join(root, THUMBNAIL), "old");
    write(join(root, "package.json"), "{}");
    inRoot("init", "-q");
    inRoot("add", "-A");
    inRoot(...["-c", "user.name=a", "-c", "user.email=a@example.com"], "commit", "-qm", "a");
    for (const [path, content] of Object.entries(drawn)) write(join(root, path), content);
    const ran = spawnSync("bash", ["-c", script], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, HOME: folder, GITHUB_WORKSPACE: root },
    });
    expect(ran).toMatchObject({ status: 0, stderr: "" });
    return join(root, "redrawn-screenshots");
  }

  it("is the changed and new screenshots, as the command takes them", () => {
    const drawn = { [STORY]: PNG, [NEW_STORY]: PNG, [THUMBNAIL]: PNG };
    const at = gather({ ...drawn, "package.json": "[]", "e2e/test-results/a.png": PNG });
    expect(checkedFiles(at).toSorted()).toEqual(Object.keys(drawn).toSorted());
  });

  it("is an empty list when nothing changed, a file written again as it was included", () => {
    expect(checkedFiles(gather({ [STORY]: "old" }))).toEqual([]);
  });
});
