import type { Gh } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import { ciOf, line, MAX_PAGES, WAIT, waitForRun } from "./ci-of.js";

// The merge queue's lookup of a pull request's CI run (#1878), against a fake `gh` that answers as
// GitHub did on 2 Dec 2026: run 46872760284, held for approval, missing from the commit's lookup
// and found only in ci.yml's unfiltered runs.

const HEAD = "4".repeat(40);
const OTHER = "5".repeat(40);
const PUSHED = "2026-12-02T11:35:40Z";

/** A run as ci.yml's unfiltered list gives it. */
const apiRun = (id: number, headSha: string, created: string, conclusion: string | null) => ({
  id,
  head_sha: headSha,
  event: "pull_request",
  status: conclusion === null ? "in_progress" : "completed",
  conclusion,
  created_at: created,
});

type Fake = {
  listed?: readonly unknown[];
  pages?: readonly (readonly unknown[])[];
  suites?: readonly unknown[];
};

/** A `gh` answering from `fake`, recording what it was asked. */
function fakeGh(fake: Fake): Gh & { readonly asked: string[][] } {
  const asked: string[][] = [];
  const gh = (args: readonly string[]) => {
    asked.push([...args]);
    const [command, path = ""] = args;
    if (command === "run") return JSON.stringify(fake.listed ?? []);
    if (path.endsWith(`/commits/${HEAD}`)) return `${PUSHED}\n`;
    if (path.endsWith("/check-suites")) return JSON.stringify({ check_suites: fake.suites ?? [] });
    const page = Number(/[?&]page=(\d+)/.exec(path)?.[1] ?? "0");
    // `gh` keeps each run's fields with `--jq`, giving an array.
    return JSON.stringify(fake.pages?.[page - 1] ?? []);
  };
  return Object.assign(gh, { asked });
}

describe("ciOf", () => {
  it("reads the commit's own runs first, the latest of them", () => {
    const gh = fakeGh({
      listed: [
        { databaseId: 1, status: "completed", conclusion: "failure", createdAt: PUSHED },
        { databaseId: 2, status: "in_progress", conclusion: "", createdAt: "2026-12-02T11:50:00Z" },
      ],
    });

    expect(ciOf(HEAD, gh)).toEqual({ id: 2, state: "RUNNING", created: "2026-12-02T11:50:00Z" });
    expect(gh.asked).toHaveLength(1);
  });

  it("finds a held run the commit's lookup leaves out in ci.yml's unfiltered runs (#1878)", () => {
    const gh = fakeGh({
      pages: [
        [apiRun(9, OTHER, "2026-12-02T12:20:00Z", "success")],
        [
          apiRun(8, OTHER, "2026-12-02T12:00:00Z", null),
          apiRun(46872760284, HEAD, "2026-12-02T11:35:46Z", "action_required"),
        ],
      ],
    });

    const found = ciOf(HEAD, gh);

    expect(found).toEqual({ id: 46872760284, state: "WAITING", created: "2026-12-02T11:35:46Z" });
    expect(line(found)).toBe("46872760284 WAITING 2026-12-02T11:35:46Z");
    // Not a pull request's run: a "Run workflow" one on the same commit doesn't count.
    const dispatched = fakeGh({
      pages: [
        [{ ...apiRun(7, HEAD, "2026-12-02T11:40:00Z", "success"), event: "workflow_dispatch" }],
      ],
    });
    expect(ciOf(HEAD, dispatched).state).toBe("NONE");
  });

  it("stops at the page that reaches back past the commit's date", () => {
    const gh = fakeGh({
      pages: [
        [apiRun(9, OTHER, "2026-12-02T12:20:00Z", "success")],
        [apiRun(8, OTHER, "2026-12-02T10:00:00Z", "success")],
        [apiRun(46872760284, HEAD, "2026-12-02T11:35:46Z", "action_required")],
      ],
    });

    expect(ciOf(HEAD, gh)).toEqual({ id: 0, state: "NONE" });
    const pagesRead = gh.asked.filter(([, path]) => path?.includes("/runs?"));
    expect(pagesRead).toHaveLength(2);
  });

  it(`reads at most ${MAX_PAGES} pages`, () => {
    const busy = Array.from({ length: MAX_PAGES + 2 }, (_, at) => [
      apiRun(at, OTHER, "2026-12-02T12:00:00Z", "success"),
    ]);
    const gh = fakeGh({ pages: busy });

    expect(ciOf(HEAD, gh).state).toBe("NONE");
    expect(gh.asked.filter(([, path]) => path?.includes("/runs?"))).toHaveLength(MAX_PAGES);
  });

  it("says HELD when no run is found but the check suite waits for approval", () => {
    const held = fakeGh({
      suites: [
        { app: { slug: "claude" }, conclusion: null },
        { app: { slug: "github-actions" }, conclusion: "action_required" },
      ],
    });
    expect(ciOf(HEAD, held)).toEqual({ id: 0, state: "HELD" });
    expect(line({ id: 0, state: "HELD" })).toBe("0 HELD -");

    // Just pushed, its suite not started yet: no run, which isn't held.
    const pushed = fakeGh({ suites: [{ app: { slug: "github-actions" }, conclusion: null }] });
    expect(ciOf(HEAD, pushed)).toEqual({ id: 0, state: "NONE" });
  });

  it("refuses a commit that isn't a full hash, and fails when GitHub can't be read", () => {
    expect(() => ciOf("main", fakeGh({}))).toThrow();
    const failing: Gh = () => {
      throw new Error("HTTP 502");
    };
    expect(() => ciOf(HEAD, failing)).toThrow("HTTP 502");
  });
});

describe("waitForRun (#1881)", () => {
  const held = { app: { slug: "github-actions" }, conclusion: "action_required" };

  it("looks again while a held run's check suite shows before the run does", () => {
    // As on 2 Dec at 13:02:40: the suite said held 5 s after the push; the list caught up later.
    const fake: Fake = { suites: [held] };
    const pauses: number[] = [];
    const found = waitForRun(HEAD, fakeGh(fake), (ms) => {
      pauses.push(ms);
      fake.pages = [[apiRun(46887283877, HEAD, "2026-12-02T13:02:35Z", "action_required")]];
    });

    expect(found).toEqual({ id: 46887283877, state: "WAITING", created: "2026-12-02T13:02:35Z" });
    // Found by the next look past the commit's own lookup, the fourth.
    expect(pauses).toEqual(Array(WAIT.deepEvery).fill(WAIT.pauseMs));
  });

  it("finds a run that shows only on the third look: none at first, then held, then listed", () => {
    const fake: Fake = {};
    const looks = [
      () => {
        fake.suites = [held];
      },
      () => {
        fake.pages = [[apiRun(46887283877, HEAD, "2026-12-02T13:02:35Z", "action_required")]];
      },
    ];
    const gh = fakeGh(fake);
    const found = waitForRun(HEAD, gh, () => looks.shift()?.());

    expect(found).toEqual({ id: 46887283877, state: "WAITING", created: "2026-12-02T13:02:35Z" });
    // Listed from the third look, found on the next that reads the unfiltered runs: the fourth,
    // each look starting with the commit's own runs.
    expect(gh.asked.filter(([command]) => command === "run")).toHaveLength(WAIT.deepEvery + 1);
    expect(looks).toEqual([]);
  });

  it("reads the commit's date once, and past its own runs only every few looks", () => {
    const gh = fakeGh({});
    expect(waitForRun(HEAD, gh, () => undefined).state).toBe("NONE");

    const asked = (match: (path: string) => boolean) =>
      gh.asked.filter(([command, path = ""]) => command === "api" && match(path)).length;
    // Looks 0, 3, …, 27 and the last, 29.
    const deep = Math.ceil(WAIT.tries / WAIT.deepEvery) + 1;
    expect(gh.asked.filter(([command]) => command === "run")).toHaveLength(WAIT.tries);
    expect(asked((path) => path.endsWith(`/commits/${HEAD}`))).toBe(1);
    expect(asked((path) => path.includes("/runs?"))).toBe(deep);
    expect(asked((path) => path.endsWith("/check-suites"))).toBe(deep);
    // About 50 calls over the minute, where every look read everything before: 30 × 4.
    expect(gh.asked.length).toBeLessThanOrEqual(55);
  });

  it("gives the first state that isn't NONE or HELD, at once", () => {
    const pause = (): void => {
      throw new Error("No pause expected");
    };
    const running = fakeGh({
      listed: [{ databaseId: 3, status: "in_progress", conclusion: "", createdAt: PUSHED }],
    });
    expect(waitForRun(HEAD, running, pause).state).toBe("RUNNING");
  });

  it("gives the last look's state after its tries", () => {
    const pauses: number[] = [];
    expect(waitForRun(HEAD, fakeGh({ suites: [held] }), (ms) => pauses.push(ms), 4)).toEqual({
      id: 0,
      state: "HELD",
    });
    expect(pauses).toHaveLength(3);
    expect(waitForRun(HEAD, fakeGh({}), () => undefined, 2).state).toBe("NONE");
  });
});
