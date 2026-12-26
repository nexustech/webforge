import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import { BOT, DECIDES, decide, type Io, MAX_UPDATES, type Push, WINDOWS_JOB } from "./queue-run.js";

const id = (n: number) => n.toString(16).padStart(40, "0");
/** The pull request's own head, `main`'s commit, the queue's update, and the trees. */
const [OWN, MAIN, UPDATE, BASE, TREE] = [id(1), id(2), id(3), id(4), id(5)];

interface World {
  /** Each commit's tree and parents. */
  readonly commits: Record<string, readonly string[]>;
  /** Commits on `main`. */
  readonly onMain: readonly string[];
  /** Each commit's latest run: its id, its state and who started it. */
  readonly runs: Record<string, readonly [string, string, string]>;
  /** Each run's jobs: how each ended, and its runner when its name doesn't say. */
  readonly jobs: Record<string, Record<string, string | readonly [string, string]>>;
  readonly files: readonly string[];
  /** What merging gives, whatever is merged. */
  readonly merged: string;
}

/** A pull request green on its own head, Windows included, then updated by the queue. */
const GREEN: World = {
  commits: { [UPDATE]: [TREE, OWN, MAIN] },
  onMain: [MAIN],
  runs: { [OWN]: ["10", "success", "nexustech"] },
  jobs: { 10: { [WINDOWS_JOB]: "success", "CI passed": "success" } },
  files: ["packages/model/src/site.ts"],
  merged: TREE,
};
const PUSH: Push = { sender: BOT, headRef: "feat/a", pr: "7", before: OWN, head: UPDATE };

function io(world: World): Io {
  const gh: Gh = ([, path = ""]) => {
    const commit = /\/commits\/(\w+)$/.exec(path)?.[1];
    if (commit !== undefined) return `${(world.commits[commit] ?? []).join("\t")}\n`;
    const onto = /\/compare\/main\.\.\.(\w+)$/.exec(path)?.[1];
    if (onto !== undefined) return world.onMain.includes(onto) ? "behind\n" : "diverged\n";
    if (path.includes("/compare/")) return `${BASE}\n`;
    const head = /head_sha=(\w+)/.exec(path)?.[1];
    if (head !== undefined) return `${(world.runs[head] ?? []).join("\t")}\n`;
    const run = /\/runs\/(\d+)\/jobs/.exec(path)?.[1];
    if (run !== undefined) {
      const jobs = Object.entries(world.jobs[run] ?? {});
      return jobs
        .map(([name, job]) => {
          const [ended, on] =
            typeof job === "string" ? [job, /\w+-latest/.exec(name)?.[0] ?? "ubuntu-latest"] : job;
          return `${[name, ended, on, on === "" ? 0 : 5].join("\t")}\n`;
        })
        .join("");
    }
    if (path.includes("/files")) return `${world.files.join("\n")}\n`;
    throw new Error(`Unexpected call: ${path}`);
  };
  return { gh, mergeTree: () => world.merged };
}

const answer = (world: Partial<World> = {}, push: Partial<Push> = {}) =>
  decide({ ...PUSH, ...push }, io({ ...GREEN, ...world }));

/** An answer that's the full run, for a reason holding `why`. */
const full = (why: string) => ({ light: false, why: expect.stringContaining(why) });

describe("the merge queue's update of a green pull request", () => {
  it("is light, and says which head and run it rests on", () => {
    expect(answer()).toEqual({
      light: true,
      why: `it adds only main to ${OWN.slice(0, 9)}, whose full run 10 passed, Windows included`,
    });
  });

  it("is light after an earlier update, whatever became of that one's own light run", () => {
    const second = id(6);
    for (const state of ["success", "cancelled", "in_progress"]) {
      const world: Partial<World> = {
        commits: { ...GREEN.commits, [second]: [TREE, UPDATE, MAIN] },
        runs: { ...GREEN.runs, [UPDATE]: ["11", state, BOT] },
        jobs: {
          ...GREEN.jobs,
          11: {
            [WINDOWS_JOB]: "skipped",
            "E2E (ubuntu-latest, app-1)": state === "in_progress" ? "" : state,
            // As in most cancelled runs: it never got as far as a runner.
            "Coverage (${{ matrix.os }})": ["cancelled", ""],
            "CI passed": state === "success" ? "success" : "failure",
          },
        },
      };
      expect(answer(world, { before: UPDATE, head: second })).toMatchObject({
        light: true,
        why: expect.stringContaining(`only main to ${OWN.slice(0, 9)}, whose full run 10`),
      });
    }
  });
});

describe("the full run, when", () => {
  it("a person pushed it: a merge of main by hand is one", () => {
    expect(answer({}, { sender: "nexustech" })).toEqual(full("nexustech pushed it"));
  });

  it("it's the release pull request", () => {
    expect(answer({}, { headRef: "release-please--branches--main" })).toEqual(
      full("the release pull request"),
    );
  });

  it.each(DECIDES)("the pull request changes %s", (file) => {
    expect(answer({ files: ["a.ts", file] })).toEqual(full(`it changes ${file}`));
  });

  it("the merge holds more than main", () => {
    expect(answer({ merged: id(9) })).toEqual(full("holds more than a merge of main"));
  });

  it("what it merges isn't on main", () => {
    expect(answer({ onMain: [] })).toEqual(full("isn't on main"));
  });

  it("it isn't a merge, or merges into another head than the one before", () => {
    expect(answer({ commits: { [UPDATE]: [TREE, OWN] } })).toEqual(full("isn't a merge"));
    expect(answer({}, { before: id(8) })).toEqual(full("isn't a merge into the head before it"));
  });

  it.each(["failure", "timed_out", "startup_failure", "cancelled", "in_progress"])(
    "the pull request's own run is %s",
    (state) => {
      expect(answer({ runs: { [OWN]: ["10", state, "nexustech"] } })).toEqual(full(state));
    },
  );

  it("the pull request never had a run", () => {
    expect(answer({ runs: {} })).toEqual(full("has no CI run"));
  });

  it.each(["skipped", "neutral", "cancelled", "failure"])(
    "its own run passed with Windows' job %s",
    (conclusion) => {
      expect(answer({ jobs: { 10: { [WINDOWS_JOB]: conclusion } } })).toEqual(
        full("isn't a full pass"),
      );
    },
  );

  it("its own run passed without Windows' job at all", () => {
    expect(answer({ jobs: { 10: { "CI passed": "success" } } })).toEqual(full("isn't a full pass"));
  });

  it("an earlier update's run failed, or that update held more than main", () => {
    const second = id(6);
    const push = { before: UPDATE, head: second };
    const commits = { ...GREEN.commits, [second]: [TREE, UPDATE, MAIN] };
    const failed = { ...GREEN.runs, [UPDATE]: ["11", "failure", BOT] as const };
    expect(answer({ commits, runs: failed }, push)).toEqual(full("ended failure"));
    const cancelled = { ...GREEN.runs, [UPDATE]: ["11", "cancelled", BOT] as const };
    const other = { ...commits, [UPDATE]: [id(9), OWN, MAIN] };
    const jobs = { ...GREEN.jobs, 11: { [WINDOWS_JOB]: "skipped" } };
    expect(answer({ commits: other, runs: cancelled, jobs }, push)).toEqual(full("holds more"));
  });

  it.each(["cancelled", "in_progress"])("an earlier update's run is %s, and in it", (state) => {
    const second = id(6);
    const after = (jobs: World["jobs"][string]) =>
      answer(
        {
          commits: { ...GREEN.commits, [second]: [TREE, UPDATE, MAIN] },
          runs: { ...GREEN.runs, [UPDATE]: ["11", state, BOT] },
          jobs: { ...GREEN.jobs, 11: { ...jobs, "CI passed": "failure" } },
        },
        { before: UPDATE, head: second },
      );
    // A Windows job, however it ended: past its time limit, it ends cancelled.
    const windows = "E2E (windows-latest, app-1)";
    for (const ended of ["failure", "timed_out", "cancelled", "success", ""]) {
      expect(after({ [windows]: ended })).toEqual(full(windows));
    }
    // Under another name, or on a runner that isn't known to be Linux.
    expect(after({ "App tests": ["cancelled", "windows-2025"] })).toEqual(full("App tests"));
    expect(after({ "App tests": ["", ""] })).toEqual(full("system unknown"));
    // Any other job, only when it failed.
    const linux = "E2E (ubuntu-latest, app-1)";
    expect(after({ [linux]: "failure" })).toEqual(full(`${linux} failed`));
    expect(after({ [linux]: "cancelled" })).toMatchObject({ light: true });
  });

  it("more updates lie between than it looks back through", () => {
    const commits: Record<string, string[]> = {};
    const runs: Record<string, [string, string, string]> = {};
    for (let n = 100; n < 100 + MAX_UPDATES + 5; n++) {
      commits[id(n + 1)] = [TREE, id(n), MAIN];
      runs[id(n)] = ["11", "cancelled", BOT];
    }
    const head = id(100 + MAX_UPDATES + 5);
    const before = id(100 + MAX_UPDATES + 4);
    const jobs = { 11: { [WINDOWS_JOB]: "skipped" } };
    expect(answer({ commits, runs, jobs }, { head, before })).toEqual(
      full("no full pass in the last"),
    );
  });

  it("GitHub or git fails, or gives something else than a commit", () => {
    const { gh } = io(GREEN);
    const throws = () => {
      throw new Error("HTTP 502\nmore");
    };
    expect(decide(PUSH, { gh: throws, mergeTree: () => TREE })).toEqual(
      full("it couldn't be checked: HTTP 502"),
    );
    expect(decide(PUSH, { gh, mergeTree: throws })).toEqual(full("it couldn't be checked"));
    expect(answer({}, { head: "HEAD" })).toEqual(full("GitHub gave no new head"));
    expect(answer({}, { pr: "" })).toEqual(full("no pull request number"));
  });
});
