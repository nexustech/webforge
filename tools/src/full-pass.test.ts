import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import { advice, FULL_JOB, fullPass } from "./full-pass.js";

const id = (n: number) => n.toString(16).padStart(40, "0");
const [RELEASE, HEAD, TREE] = [id(1), id(2), id(3)];

const check = (conclusion: string | null, run = 50, app = "github-actions") => ({
  conclusion,
  app,
  details_url: `https://github.com/o/r/actions/runs/${run}/job/9`,
});
type Check = ReturnType<typeof check>;

interface World {
  readonly checks: Record<string, readonly Check[]>;
  readonly path?: string;
  readonly ranOn?: string;
  readonly trees?: Record<string, string>;
  readonly pull?: object;
  /** What became of the run's {@link FULL_JOB}, which passed unless this says otherwise. */
  readonly fullJob?: string;
}

const PULL = {
  number: 2200,
  head: HEAD,
  merged_at: "2026-12-23T15:00:00Z",
  merge_commit_sha: RELEASE,
};

function gh(world: World): Gh {
  return ([, path = ""]) => {
    const checked = /\/commits\/(\w+)\/check-runs\?check_name=CI%20passed&filter=all/.exec(
      path,
    )?.[1];
    if (checked !== undefined) return JSON.stringify(world.checks[checked] ?? []);
    if (path.includes("/jobs?")) {
      const { fullJob = "success" } = world;
      return `Check\tsuccess\n${FULL_JOB}\t${fullJob}\nCI passed\tsuccess\n`;
    }
    if (path.includes("/actions/runs/")) {
      const ranOn = world.ranOn ?? Object.keys(world.checks)[0];
      return JSON.stringify({ path: world.path ?? ".github/workflows/ci.yml", head_sha: ranOn });
    }
    if (path.endsWith("/pulls")) return JSON.stringify([{ ...PULL, ...world.pull }]);
    const commit = /\/commits\/(\w+)$/.exec(path)?.[1];
    if (commit !== undefined) return `${world.trees?.[commit] ?? TREE}\n`;
    throw new Error(`Unexpected call: ${path}`);
  };
}

describe("a release's full pass", () => {
  it("counts on the commit itself, from a night or Run workflow", () => {
    expect(fullPass(RELEASE, gh({ checks: { [RELEASE]: [check("success")] } }))).toBe(
      "run 50, on the commit itself",
    );
  });

  it("counts on the merged pull request's last head, when it holds the same files", () => {
    expect(fullPass(RELEASE, gh({ checks: { [HEAD]: [check("success")] } }))).toBe(
      "run 50, on pull request 2200's last head, which holds the same files",
    );
  });

  it("counts a pass beside an earlier run that failed", () => {
    const checks = { [RELEASE]: [check("failure", 49), check("success", 50)] };
    expect(fullPass(RELEASE, gh({ checks }))).toContain("run 50");
  });

  it.each(["skipped", "neutral", "cancelled", "failure", "timed_out", "stale", null])(
    "isn't a check that ended %s, on the commit or on the pull request's head",
    (conclusion) => {
      for (const commit of [RELEASE, HEAD]) {
        expect(
          fullPass(RELEASE, gh({ checks: { [commit]: [check(conclusion)] } })),
        ).toBeUndefined();
      }
    },
  );

  it.each(["skipped", "cancelled", "failure", ""])(
    "isn't a run whose full-only job ended %j: an ordinary pull request's skips it",
    (fullJob) => {
      const checks = { [RELEASE]: [check("success")] };
      expect(fullPass(RELEASE, gh({ checks, fullJob }))).toBeUndefined();
    },
  );

  it("isn't there when no run gave the check", () => {
    expect(fullPass(RELEASE, gh({ checks: {} }))).toBeUndefined();
  });

  it("isn't another app's or another workflow's check, or a run of another commit", () => {
    const checks = { [RELEASE]: [check("success")] };
    const others: World[] = [
      { checks: { [RELEASE]: [check("success", 50, "someone")] } },
      { checks, path: ".github/workflows/other.yml" },
      { checks, ranOn: HEAD },
    ];
    for (const world of others) expect(fullPass(RELEASE, gh(world))).toBeUndefined();
  });

  it("isn't a pull request's whose files differ, that isn't merged, or that merged as another", () => {
    const checks = { [HEAD]: [check("success")] };
    const others: World[] = [
      { checks, trees: { [HEAD]: id(9) } },
      { checks, pull: { merged_at: null } },
      { checks, pull: { merge_commit_sha: id(9) } },
    ];
    for (const world of others) expect(fullPass(RELEASE, gh(world))).toBeUndefined();
  });

  it("says how to get one", () => {
    const text = advice(RELEASE, "v0.8.0");
    expect(text).toContain("gh workflow run ci.yml --ref v0.8.0");
    expect(text).toContain('"Re-run failed jobs"');
  });
});
