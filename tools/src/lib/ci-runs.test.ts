import type { GhAsync } from "@webforge/tools/lib/gh";
import { describe, expect, it } from "vitest";
import {
  BudgetSpent,
  counted,
  cutShort,
  failedTests,
  isE2eJob,
  jobsOrNone,
  logArgs,
  logLineText,
  RETRY_PAUSES_MS,
  RUN_LIMIT,
  readJobsPage,
  retryable,
} from "./ci-runs.js";

/** GitHub's CLI, for what never calls it. */
const noGh: GhAsync = () => Promise.reject(new Error("Not called"));

describe("cutShort", () => {
  it("says the list was cut when gh gave as many runs as asked, cancelled ones included", () => {
    // 1,000 listed, 40 of them cancelled: what's read is 960, but older runs were left out.
    expect(cutShort(RUN_LIMIT)).toBe(true);
    expect(cutShort(RUN_LIMIT - 1)).toBe(false);
  });
});

describe("readJobsPage", () => {
  it("reads a page of a run's jobs and how many there are in all", () => {
    const page = JSON.stringify({
      total: 2,
      jobs: [
        { conclusion: "success", id: 143213688130, name: "Changes" },
        { conclusion: null, id: 143213731999, name: "E2E (windows-latest, app-3)" },
      ],
    });
    expect(readJobsPage(page)).toEqual({
      total: 2,
      jobs: [
        { id: 143213688130, name: "Changes", conclusion: "success" },
        { id: 143213731999, name: "E2E (windows-latest, app-3)", conclusion: null },
      ],
    });
    expect(() => readJobsPage('{"total":1,"jobs":[{"id":"one"}]}')).toThrow();
  });
});

/** A failure as `gh` gives one: its message ends with what it printed. */
const failure = (status: string) => new Error(`Command failed: gh api …\ngh: ${status}`);

describe("retryable (#1903)", () => {
  it("tries a server error or a dropped connection again, never a refusal", () => {
    expect(retryable(failure("Server Error (HTTP 502)"))).toBe(true);
    expect(retryable(new Error("read ECONNRESET"))).toBe(true);
    expect(retryable(failure("Not Found (HTTP 404)"))).toBe(false);
    expect(retryable(failure("API rate limit exceeded (HTTP 403)"))).toBe(false);
    expect(retryable(failure("Gone (HTTP 410)"))).toBe(false);
    expect(retryable(new Error("something else"))).toBe(false);
  });

  // The first two as gh 2.97 printed them, with no such host and with nothing listening.
  it.each([
    "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com",
    'Get "https://api.github.com/user": proxyconnect tcp: dial tcp 127.0.0.1:9: connectex: No connection could be made because the target machine actively refused it.',
    'Get "https://api.github.com/user": read tcp 10.0.0.2:50000->140.82.121.6:443: i/o timeout',
    'Get "https://api.github.com/user": net/http: TLS handshake timeout',
    'Get "https://api.github.com/user": read tcp 10.0.0.2:50000->140.82.121.6:443: wsarecv: An existing connection was forcibly closed by the remote host.',
  ])("knows gh's own words for a dropped connection: %s", (words) => {
    expect(retryable(new Error(`Command failed: gh api x\n${words}`))).toBe(true);
  });
});

describe("counted (#1903)", () => {
  const noPause = async () => undefined;

  it("tries a 502 again after each pause, counting every try", async () => {
    const answers = [failure("Server Error (HTTP 502)"), "the log"];
    const pauses: number[] = [];
    const gh: GhAsync = async () => {
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next ?? "";
    };
    const spent = counted(gh, 10, "advice", async (ms) => pauses.push(ms));

    await expect(spent.call(["api", "x"])).resolves.toBe("the log");
    expect(pauses).toEqual([RETRY_PAUSES_MS[0]]);
    expect(spent.used()).toBe(2);
  });

  it("gives up after its retries, and never retries a refusal", async () => {
    let tries = 0;
    const always502: GhAsync = async () => {
      tries++;
      throw failure("Server Error (HTTP 502)");
    };
    const spent = counted(always502, 10, "advice", noPause);
    await expect(spent.call(["api", "x"])).rejects.toThrow("HTTP 502");
    expect(tries).toBe(1 + RETRY_PAUSES_MS.length);

    tries = 0;
    const notFound: GhAsync = async () => {
      tries++;
      throw failure("Not Found (HTTP 404)");
    };
    await expect(counted(notFound, 10, "advice", noPause).call(["api", "x"])).rejects.toThrow(
      "404",
    );
    expect(tries).toBe(1);
  });

  it("refuses a call past its budget, a weighted one and retries included", async () => {
    const spent = counted(async () => "ok", 12, "give fewer runs", noPause);
    await spent.call(["run", "list"], 10);
    await spent.call(["api", "x"]);
    await spent.call(["api", "x"]);
    const refused = spent.call(["api", "x"]);
    await expect(refused).rejects.toBeInstanceOf(BudgetSpent);
    await expect(refused).rejects.toThrow(
      "Stopped at the budget of 12 GitHub API calls, retries included: give fewer runs.",
    );
    expect(spent.used()).toBe(12);
  });
});

describe("jobsOrNone", () => {
  const read = (error: Error) => () => Promise.reject(error);
  const run = { databaseId: 7, conclusion: "success" };

  it("passes over a run GitHub won't list, and says so", async () => {
    const said: string[] = [];
    const none = await jobsOrNone(read(new Error("HTTP 502")), counted(noGh, 1, ""), run, (line) =>
      said.push(line),
    );
    expect(none).toEqual([]);
    expect(said).toEqual(["Run 7's jobs couldn't be listed: it isn't counted."]);
  });

  it("stops at a spent budget, as a report on the rest would look whole", async () => {
    const reading = jobsOrNone(read(new BudgetSpent("spent")), counted(noGh, 1, ""), run, () => {});
    await expect(reading).rejects.toThrow("spent");
  });
});

describe("isE2eJob", () => {
  it("takes the E2E suite's jobs, on one system when asked", () => {
    expect(isE2eJob("E2E (windows-latest, app-3)")).toBe(true);
    expect(isE2eJob("E2E (windows-latest, app-3)", "windows")).toBe(true);
    expect(isE2eJob("E2E (macos-latest, app-3)", "windows")).toBe(false);
    expect(isE2eJob("Storybook (editor-ui, 1/3)")).toBe(false);
  });
});

describe("logArgs", () => {
  it("lets gh print a job's log with its colours", () => {
    expect(logArgs(9)).toEqual([
      "api",
      "--allow-escape-sequences",
      "repos/{owner}/{repo}/actions/jobs/9/logs",
    ]);
  });
});

describe("logLineText", () => {
  it("drops colours, a carriage return, the job's and step's names and the time stamp", () => {
    const esc = String.fromCharCode(27);
    expect(logLineText(`2026-12-08T02:31:00.1234567Z ${esc}[31m  1 failed${esc}[39m\r`)).toBe(
      "  1 failed",
    );
    expect(logLineText("E2E (macos-latest, app-2)\tRun tests\t2026-12-08T02:31:00Z ok 3")).toBe(
      "ok 3",
    );
    expect(logLineText("plain")).toBe("plain");
  });
});

describe("failedTests", () => {
  it("lists Playwright's failed tests, under its N failed line, with time stamps taken off", () => {
    const log = [
      "2026-12-08T20:54:04.7336190Z     Error: expect(locator).toHaveText(expected) failed",
      "2026-12-08T20:54:04.7357660Z   2 failed",
      "2026-12-08T20:54:04.7358660Z     [app] › app/type-to-edit.spec.ts:99:1 › types ? into selected text ",
      "2026-12-08T20:54:04.7359640Z     [app] › app/type-to-edit.spec.ts:139:1 › starts editing ─────────",
      "2026-12-08T20:54:04.7360870Z   115 passed (17.5m)",
      "2026-12-08T20:54:04.7360870Z     [app] › app/not-listed.spec.ts:1:1 › after the list",
    ].join("\n");
    expect(failedTests(log)).toEqual([
      "[app] › app/type-to-edit.spec.ts:99:1 › types ? into selected text",
      "[app] › app/type-to-edit.spec.ts:139:1 › starts editing",
    ]);
  });

  it("lists Vitest's FAIL lines once each, with their colours taken off", () => {
    const fail =
      "2026-12-05T02:46:49.8684569Z \u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m \u001b[30m\u001b[43m @webforge/test-utils \u001b[49m\u001b[39m src/sources.test.ts\u001b[2m > \u001b[22mfinds files";
    expect(failedTests([fail, "\r", fail].join("\n"))).toEqual([
      "@webforge/test-utils src/sources.test.ts > finds files",
    ]);
  });

  it("names none in a log without either", () => {
    expect(failedTests("The action 'Install browsers' has timed out after 10 minutes.")).toEqual(
      [],
    );
  });
});
