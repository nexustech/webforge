import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  claim,
  type Holder,
  holderOfAny,
  type Lock,
  StrangerOnPortError,
} from "./lib/heavy-run-lock.js";
import {
  claimingEnv,
  freePort,
  freePorts,
  PROBE_PNPM,
  readProbe,
  runNode,
  serverFactory,
} from "./lib/heavy-run-lock.test-helper.js";
import {
  checkoutOf,
  claimedCommand,
  claimedRunName,
  classify,
  containerRuns,
  type Exec,
  elapsedSeconds,
  type HeavyRun,
  heavyRuns,
  holderIn,
  isRepositoryCheckout,
  listContainerRuns,
  listProcesses,
  mergeRuns,
  type Process,
  parsePs,
  parseWindowsProcesses,
  pathsIn,
  report,
  workingDirectory,
} from "./machine-busy.js";

// The process trees in test/fixtures/machine-busy were recorded on the shared Windows machine
// (`Get-CimInstance Win32_Process`, as the script reads it) a little after each heavy run started,
// with the paths made up: the worktree is D:\dev\webforge\.claude\worktrees\stream-c. A
// `<name>.docker.json` beside one is `docker inspect` of the containers running at the time.
const MAIN = "D:/dev/webforge";
const STREAM_C = `${MAIN}/.claude/worktrees/stream-c`;
const STREAM_A = `${MAIN}/.claude/worktrees/stream-a`;
const checkouts = new Set([MAIN, STREAM_C, STREAM_A, "/home/sam/webforge"]);
const isCheckout = (folder: string) => checkouts.has(folder);

const recorded = (name: string) =>
  readFileSync(new URL(`../test/fixtures/machine-busy/${name}`, import.meta.url), "utf8");
const tree = (name: string) => parseWindowsProcesses(recorded(`${name}.json`));

/** The runs in a process list, without their start times. */
const found = (processes: readonly Process[], lookups = {}) =>
  heavyRuns(processes, { isCheckout, ...lookups }).map(({ run, worktree }) => ({ run, worktree }));

/** A tree moved to another worktree, its pids shifted so it can sit beside the first. */
const moved = (processes: readonly Process[], to: string, shift: number): Process[] =>
  processes.map((each) => ({
    ...each,
    pid: each.pid + shift,
    ppid: each.ppid + shift,
    command: each.command.replaceAll("worktrees\\stream-c", `worktrees\\${to}`),
  }));

describe("heavyRuns, on the recorded trees", () => {
  it.each([
    ["check-quick", "check:quick"],
    ["check", "check"],
    ["bench", "bench"],
    ["e2e", "e2e"],
    ["e2e-packaged", "e2e:packaged"],
    ["e2e-perf", "e2e:perf"],
    ["visual", "visual"],
    ["visual-docker", "visual:docker"],
    ["visual-docker-direct", "visual:docker"],
    ["template-thumbnails", "template-thumbnails"],
  ])("finds %s once, in its worktree", (name, run) => {
    expect(found(tree(name))).toEqual([{ run, worktree: STREAM_C }]);
  });

  it.each([
    ["visual-docker", "through pnpm"],
    ["visual-docker-direct", "as its node script"],
  ])("counts visual:docker's container with the run that started it, %s", (name) => {
    const runs = mergeRuns(
      heavyRuns(tree(name), { isCheckout }),
      containerRuns(recorded(`${name}.docker.json`), isCheckout),
    );
    expect(runs.map(({ run, worktree }) => ({ run, worktree }))).toEqual([
      { run: "visual:docker", worktree: STREAM_C },
    ]);
  });

  it("finds another worktree's container beside a run of this one's", () => {
    // Recorded: stream A's visual:docker started while stream C's template-thumbnails ran.
    const runs = mergeRuns(
      heavyRuns(tree("template-thumbnails"), { isCheckout }),
      containerRuns(recorded("template-thumbnails.docker.json"), isCheckout),
    );
    expect(runs.map(({ run, worktree }) => ({ run, worktree }))).toEqual([
      { run: "template-thumbnails", worktree: STREAM_C },
      { run: "visual:docker", worktree: STREAM_A },
    ]);
  });

  it("finds `npx playwright test` run directly, before it names its worktree", () => {
    // npx hadn't started Playwright yet: no process names a folder of the checkout.
    expect(found(tree("playwright-direct"))).toEqual([{ run: "e2e", worktree: undefined }]);
  });

  it("names its worktree once Playwright's own process is running", () => {
    expect(found(tree("playwright-direct-late"))).toEqual([{ run: "e2e", worktree: STREAM_C }]);
  });

  it("names each worktree's run when two run at once", () => {
    const both = [...tree("check-quick"), ...moved(tree("e2e"), "stream-a", 100_000)];
    expect(found(both)).toEqual([
      { run: "check:quick", worktree: STREAM_C },
      { run: "e2e", worktree: STREAM_A },
    ]);
  });

  it("dates a run from its outermost process", () => {
    const [run] = heavyRuns(tree("check"), { isCheckout });
    expect(run?.started?.toISOString()).toBe("2026-11-30T09:19:53.292Z");
  });

  it("finds nothing in a list with no heavy run", () => {
    const idle = tree("check").filter((each) => each.command.includes("Docker Desktop"));
    expect(idle).toHaveLength(1);
    expect(found(idle)).toEqual([]);
  });
});

describe("heavyRuns, on processes whose parent's pid was reused", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 30, 9, minute));
  const process = (pid: number, ppid: number, command: string, minute: number): Process => ({
    pid,
    ppid,
    command,
    started: at(minute),
  });

  it("doesn't take a newer process for an older one's parent", () => {
    // Recorded: Docker Desktop's tray names its long-gone parent's pid, which `pnpm check:static`
    // had since. Here a bench run started before a check takes that check's pid as its parent's.
    const processes = [
      process(10, 1, "pnpm.exe check", 20),
      process(11, 1, "pnpm.exe bench", 5),
      process(20, 10, "pnpm.exe check:static", 21),
    ].map((each) => (each.pid === 11 ? { ...each, ppid: 20 } : each));
    expect(found(processes).map((each) => each.run)).toEqual(["check", "bench"]);
  });

  it("stops where a parent chain without start times loops", () => {
    const loop: Process[] = [
      { pid: 1, ppid: 2, command: "pnpm.exe e2e", started: undefined },
      { pid: 2, ppid: 1, command: "cmd.exe /c playwright test", started: undefined },
    ];
    expect(found(loop)).toEqual([]);
  });

  it("follows the tree when the system gives no start times", () => {
    const processes = tree("bench").map((each) => ({ ...each, started: undefined }));
    expect(found(processes)).toEqual([{ run: "bench", worktree: STREAM_C }]);
  });
});

describe("heavyRuns, on a shell script that names a heavy run", () => {
  // Found on the shared machine: a script that waited for a free machine before its own
  // `pnpm check:quick` was taken for that run, so it waited out its 90 minutes for itself.
  const script = `"C:\\Program Files\\Git\\bin\\bash.exe" -c "cd ${STREAM_C} && for i in $(seq 1 90); do node tools/dist/machine-busy.ts >/dev/null && break; sleep 60; done; pnpm check:quick 2>&1 | tail -8"`;
  const at = new Date(Date.UTC(2026, 10, 30, 9, 40));
  const shell: Process = { pid: 1, ppid: 0, command: script, started: at };

  it("isn't a run while it waits", () => {
    const waiting = [
      shell,
      { pid: 2, ppid: 1, command: "node tools/dist/machine-busy.ts", started: at },
    ];
    expect(found(waiting)).toEqual([]);
  });

  it("finds the run once it starts it", () => {
    const running = [
      shell,
      {
        pid: 3,
        ppid: 1,
        command: "node C:\\nodejs\\node_modules\\pnpm\\bin\\pnpm.cjs check:quick",
        started: at,
      },
      {
        pid: 4,
        ppid: 3,
        command: `node ${STREAM_C.replaceAll("/", "\\")}\\node_modules\\typescript\\bin\\tsc -b`,
        started: at,
      },
    ];
    expect(found(running)).toEqual([{ run: "check:quick", worktree: STREAM_C }]);
  });
});

describe("heavyRuns, on a script that claims the machine", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 7, 9, minute));
  const folder = STREAM_C.replaceAll("/", "\\");
  const waiting: Process[] = [
    { pid: 1, ppid: 0, command: "pnpm.exe e2e app/x.spec.ts", started: at(0) },
    {
      pid: 2,
      ppid: 1,
      command: `node ${folder}\\tools\\src\\heavy-run.ts e2e app/x.spec.ts`,
      started: at(0),
    },
  ];

  it("isn't a run while it waits for the machine", () => {
    expect(found(waiting)).toEqual([]);
  });

  it("is a run once it starts one, dated from then", () => {
    const running = [
      ...waiting,
      { pid: 3, ppid: 2, command: "pnpm.exe run e2e:run app/x.spec.ts", started: at(7) },
      {
        pid: 4,
        ppid: 3,
        command: `node ${folder}\\node_modules\\@playwright\\test\\cli.js test app/x.spec.ts`,
        started: at(8),
      },
    ];
    const runs = heavyRuns(running, { isCheckout });
    expect(runs).toEqual([{ run: "e2e", worktree: STREAM_C, started: at(7) }]);
  });
});

describe("heavyRuns, with working directories (Linux and macOS)", () => {
  it("takes a run's worktree from its working directory first", () => {
    const processes = parsePs("  700     1 01:02 pnpm check:quick\n", new Date());
    expect(found(processes, { cwdOf: () => `${STREAM_A}/tools` })).toEqual([
      { run: "check:quick", worktree: STREAM_A },
    ]);
  });

  it("falls back to its command lines when the directory isn't a checkout", () => {
    expect(found(tree("bench"), { cwdOf: () => "/tmp" })).toEqual([
      { run: "bench", worktree: STREAM_C },
    ]);
  });
});

describe("classify", () => {
  it.each([
    ["pnpm.exe check:quick", "check:quick"],
    ["/usr/local/bin/pnpm run check", "check"],
    ["pnpm test", "test"],
    ["pnpm run test:compiled", "test:compiled"],
    ["node /usr/lib/node_modules/corepack/dist/pnpm.js e2e:packaged", "e2e:packaged"],
    ["corepack pnpm e2e:perf", "e2e:perf"],
    ["pnpm --filter @webforge/e2e e2e app/palette.spec.ts", "e2e"],
    ["pnpm -C e2e e2e:visual", "visual"],
    ["pnpm --filter=@webforge/bench bench", "bench"],
    ["pnpm visual", "visual"],
    ["pnpm visual:docker --update", "visual:docker"],
    ["pnpm template-thumbnails", "template-thumbnails"],
    ["pnpm exec playwright test app/menus.spec.ts", "e2e"],
    ["node  tools/src/check-quick.ts", "check:quick"],
    ["node tools/src/visual-docker.ts", "visual:docker"],
    [
      "node tools/src/visual-docker.ts --update -- --project=template-thumbnails",
      "template-thumbnails",
    ],
    ['node "D:\\w\\e2e\\node_modules\\@playwright\\test\\cli.js" test', "e2e"],
    ["playwright.cmd test --config playwright.packaged.config.ts", "e2e:packaged"],
    ["playwright test --config=playwright.perf.config.ts", "e2e:perf"],
    ["playwright test -c playwright.visual.config.ts", "visual"],
    ["vitest bench --run", "bench"],
    ["node D:/w/node_modules/vitest/vitest.mjs run --coverage", "test"],
    ["vitest run --config vitest.compiled.config.ts --maxWorkers=50%", "test:compiled"],
    ["docker run --rm -v D:\\w\\stream-a:/src -v cache:/cache image bash", "visual:docker"],
    [
      '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\nodejs\\node_modules\\pnpm\\bin\\pnpm.cjs" check:quick',
      "check:quick",
    ],
    ["/bin/sh /c/nodejs/pnpm check:quick", "check:quick"],
    // What heavy-run.ts starts once it holds the machine, and what CI runs: `<name>:run`.
    ["pnpm.exe run check:run", "check"],
    ["pnpm run check:quick:run", "check:quick"],
    ["pnpm run e2e:run app/x.spec.ts", "e2e"],
    ["pnpm run e2e:packaged:run", "e2e:packaged"],
    ["pnpm run e2e:perf:run", "e2e:perf"],
    ["pnpm run bench:run", "bench"],
    ["pnpm run visual:run", "visual"],
    ["pnpm run visual:docker:run --update", "visual:docker"],
    ["pnpm run template-thumbnails:run", "template-thumbnails"],
  ])("finds %s as %s", (command, run) => {
    expect(classify(command)).toBe(run);
  });

  it.each([
    "pnpm lint",
    "pnpm --filter @webforge/desktop build:perf",
    "pnpm --filter @webforge/model",
    "pnpm --filter",
    "vitest run packages/model",
    "node tools/src/machine-busy.ts",
    // It waits for the machine; the run is the `pnpm run <name>:run` it starts then.
    "node D:/w/tools/src/heavy-run.ts e2e app/x.spec.ts",
    "docker run --rm hello-world",
    "docker ps -q",
    "playwright install chromium",
    "node D:/w/node_modules/some-cli/cli.js test",
    // A script or a message that names a run isn't one; what a script starts is found on its own.
    "bash -c 'pnpm check:quick 2>&1 | tail -5'",
    'git commit -m "docs: run pnpm e2e first"',
    "",
  ])("doesn't take %j for a heavy run", (command) => {
    expect(classify(command)).toBeUndefined();
  });
});

describe("pathsIn and checkoutOf", () => {
  it("finds quoted paths with spaces, bare ones and a bind's source", () => {
    expect(
      pathsIn('"C:\\Users\\A B\\webforge\\x.exe" -v D:\\w\\stream-a:/src --cwd=/rel /home/sam/w'),
    ).toEqual(["C:/Users/A B/webforge/x.exe", "D:/w/stream-a", "/src", "/home/sam/w"]);
  });

  it("finds the innermost checkout, so a worktree before the main checkout", () => {
    expect(checkoutOf(`${STREAM_A}/node_modules/.bin/tsc`, isCheckout)).toBe(STREAM_A);
    expect(checkoutOf(`${MAIN}/apps/desktop/`, isCheckout)).toBe(MAIN);
    expect(checkoutOf("C:/nodejs/node_modules/pnpm/pnpm.exe", isCheckout)).toBeUndefined();
  });
});

describe("containerRuns and mergeRuns", () => {
  const inspect = (binds: string[] | null) =>
    JSON.stringify([
      { Id: "abc", State: { StartedAt: "2026-11-30T09:40:00.5Z" }, HostConfig: { Binds: binds } },
    ]);

  it("finds a visual:docker run by its bind to /src, from Windows and POSIX paths", () => {
    const runs = containerRuns(
      inspect([
        "D:\\dev\\webforge\\.claude\\worktrees\\stream-a:/src",
        "C:\\t\\files.list:/files.list:ro",
      ]),
      isCheckout,
    );
    expect(runs).toEqual([
      { run: "visual:docker", worktree: STREAM_A, started: new Date("2026-11-30T09:40:00.5Z") },
    ]);
    expect(containerRuns(inspect(["/home/sam/webforge:/src:ro"]), isCheckout)).toMatchObject([
      { worktree: "/home/sam/webforge" },
    ]);
  });

  it("reads a Windows folder as Docker Desktop's VM names it (recorded)", () => {
    const bind = "/run/desktop/mnt/host/d/dev/webforge/.claude/worktrees/stream-a:/src";
    expect(containerRuns(inspect([bind]), isCheckout)).toMatchObject([{ worktree: STREAM_A }]);
  });

  it("names a bind's source that isn't a checkout by itself", () => {
    expect(containerRuns(inspect(["/mnt/elsewhere:/src"]), isCheckout)).toMatchObject([
      { worktree: "/mnt/elsewhere" },
    ]);
  });

  it("leaves out containers with no bind to /src", () => {
    expect(containerRuns(inspect(["/data:/data"]), isCheckout)).toEqual([]);
    expect(containerRuns(inspect(null), isCheckout)).toEqual([]);
    expect(containerRuns(JSON.stringify([{}]), isCheckout)).toEqual([]);
  });

  const run = (name: HeavyRun["run"], worktree: string | undefined): HeavyRun => ({
    run: name,
    worktree,
    started: undefined,
  });

  it("counts a container its launcher started once, and one with no launcher on its own", () => {
    const boxes = [run("visual:docker", STREAM_A), run("visual:docker", STREAM_C)];
    expect(mergeRuns([run("check", MAIN), run("template-thumbnails", undefined)], boxes)).toEqual([
      run("check", MAIN),
      run("template-thumbnails", STREAM_A),
      run("visual:docker", STREAM_C),
    ]);
    expect(mergeRuns([run("visual:docker", STREAM_C)], boxes)).toEqual([
      run("visual:docker", STREAM_C),
      run("visual:docker", STREAM_A),
    ]);
  });
});

describe("report", () => {
  it("says the machine is free, and exits 0, when nothing heavy runs", () => {
    expect(report([], STREAM_C)).toEqual({
      text: "No heavy run is going on this machine.",
      exitCode: 0,
    });
  });

  it("names each run by its worktree's folder only, and exits 1", () => {
    const since = new Date(2026, 10, 30, 14, 2);
    const { text, exitCode } = report(
      [
        { run: "check:quick", worktree: STREAM_A, started: since },
        { run: "e2e", worktree: STREAM_C.toUpperCase(), started: undefined },
        { run: "bench", worktree: undefined, started: undefined },
      ],
      STREAM_C,
    );
    expect(exitCode).toBe(1);
    expect(text).toBe(
      [
        "3 heavy runs are going on this machine:",
        "  check:quick in stream-a (since 14:02)",
        "  e2e in STREAM-C (this worktree)",
        "  bench in an unknown worktree",
        "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
      ].join("\n"),
    );
    expect(text).not.toContain(MAIN);
  });

  const holder: Holder = {
    run: "check:quick",
    worktree: "stream-a",
    pid: 7,
    started: new Date(2026, 11, 7, 14, 2),
  };

  it("counts the machine busy while the port is held, with no run in the process list", () => {
    expect(report([], STREAM_C, holder)).toEqual({
      text: [
        "1 heavy run is going on this machine:",
        "  check:quick in stream-a (since 14:02, claimed)",
        "Wait for it to finish, or run CI on your branch: gh workflow run ci.yml --ref <branch>",
      ].join("\n"),
      exitCode: 1,
    });
  });

  it("lists the holder's run once when the scan finds it too, beside other runs", () => {
    const { text } = report(
      [
        { run: "check:quick", worktree: STREAM_A, started: undefined },
        { run: "check:quick", worktree: STREAM_C, started: undefined },
      ],
      STREAM_A,
      holder,
    );
    expect(text.split("\n").slice(1, -1)).toEqual([
      "  check:quick in stream-a (this worktree, since 14:02, claimed)",
      "  check:quick in stream-c",
    ]);
  });

  it("counts one run as one", () => {
    expect(report([{ run: "e2e", worktree: MAIN, started: undefined }], STREAM_C).text).toMatch(
      /^1 heavy run is going/,
    );
  });
});

describe("parsing the process lists", () => {
  it("reads PowerShell's JSON, a single process as an object too", () => {
    const one = JSON.stringify({
      ProcessId: 4,
      ParentProcessId: 0,
      CommandLine: null,
      Started: null,
    });
    expect(parseWindowsProcesses(one)).toEqual([
      { pid: 4, ppid: 0, command: "", started: undefined },
    ]);
    expect(() => parseWindowsProcesses('[{"ProcessId":"4"}]')).toThrow();
  });

  it("reads a command line with a control character Windows PowerShell left in it", () => {
    // Seen on the shared machine: JSON.parse refused the whole list for one such command line.
    const json = `[{"ProcessId":5,"ParentProcessId":4,"CommandLine":"pnpm\u0001 e2e","Started":null}]\r\n`;
    expect(parseWindowsProcesses(json)).toEqual([
      { pid: 5, ppid: 4, command: "pnpm  e2e", started: undefined },
    ]);
  });

  it("reads ps's lines, dating each from its elapsed time", () => {
    const now = new Date("2026-11-30T12:00:00Z");
    const text = [
      "    1     0 3-02:00:00 /sbin/launchd",
      "  812   700    01:30 node /home/sam/webforge/node_modules/vitest/vitest.mjs bench --run",
      "  813   700 ??:?? broken",
      "garbage",
    ].join("\n");
    expect(parsePs(text, now)).toEqual([
      { pid: 1, ppid: 0, command: "/sbin/launchd", started: new Date("2026-11-27T10:00:00Z") },
      {
        pid: 812,
        ppid: 700,
        command: "node /home/sam/webforge/node_modules/vitest/vitest.mjs bench --run",
        started: new Date("2026-11-30T11:58:30Z"),
      },
      { pid: 813, ppid: 700, command: "broken", started: undefined },
    ]);
  });

  it("reads elapsed times with and without hours and days", () => {
    expect(elapsedSeconds("05")).toBeUndefined();
    expect(elapsedSeconds("00:05")).toBe(5);
    expect(elapsedSeconds("1:00:05")).toBe(3605);
    expect(elapsedSeconds("2-00:00:00")).toBe(172_800);
  });
});

describe("gathering", () => {
  const calls: string[] = [];
  const fake =
    (answers: Record<string, string | undefined>): Exec =>
    (command, args) => {
      calls.push([command, ...args].join(" "));
      return answers[command];
    };

  it("lists processes through PowerShell on Windows, and ps elsewhere", () => {
    const json = recorded("bench.json");
    expect(listProcesses("win32", fake({ "powershell.exe": json }), new Date())).toHaveLength(7);
    expect(calls.at(-1)).toMatch(
      /^powershell\.exe -NoProfile -NonInteractive -Command Get-CimInstance/,
    );
    expect(
      listProcesses("linux", fake({ ps: "  5  1 00:01 pnpm bench\n" }), new Date()),
    ).toMatchObject([{ pid: 5, command: "pnpm bench" }]);
    expect(calls.at(-1)).toBe("ps -A -ww -o pid=,ppid=,etime=,command=");
  });

  it("fails when the list can't be read", () => {
    expect(() => listProcesses("win32", fake({}), new Date())).toThrow(/PowerShell/);
    expect(() => listProcesses("darwin", fake({}), new Date())).toThrow(/ps couldn't/);
  });

  it("finds no container when Docker isn't installed or running", () => {
    expect(listContainerRuns(fake({}), isCheckout)).toEqual([]);
    expect(listContainerRuns(fake({ docker: "\n" }), isCheckout)).toEqual([]);
  });

  it("inspects each running container", () => {
    const answers: Exec = (_command, args) =>
      args[0] === "ps"
        ? "abc\ndef\n"
        : JSON.stringify([{ HostConfig: { Binds: [`${STREAM_A}:/src`] } }, { HostConfig: {} }]);
    expect(listContainerRuns(answers, isCheckout)).toMatchObject([
      { run: "visual:docker", worktree: STREAM_A },
    ]);
    const inspectFails: Exec = (_command, args) => (args[0] === "ps" ? "abc" : undefined);
    expect(listContainerRuns(inspectFails, isCheckout)).toEqual([]);
  });

  it("reads a working directory from /proc on Linux and lsof on macOS, not on Windows", () => {
    const readLink = (path: string) => {
      if (path === "/proc/9/cwd") return "/home/sam/webforge";
      throw new Error("gone");
    };
    expect(workingDirectory("linux", 9, fake({}), readLink)).toBe("/home/sam/webforge");
    expect(workingDirectory("linux", 8, fake({}), readLink)).toBeUndefined();
    const lsof = fake({ lsof: "p9\nfcwd\nn/Users/sam/webforge\n" });
    expect(workingDirectory("darwin", 9, lsof, readLink)).toBe("/Users/sam/webforge");
    expect(workingDirectory("darwin", 9, fake({}), readLink)).toBeUndefined();
    expect(workingDirectory("win32", 9, fake({}), readLink)).toBeUndefined();
  });

  it("knows a checkout of this repository from another folder", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    expect(isRepositoryCheckout(root)).toBe(true);
    expect(isRepositoryCheckout(fileURLToPath(new URL("..", import.meta.url)))).toBe(false);
  });
});

describe("the lock's ports", () => {
  const server = serverFactory();
  const why = "it answered something else";

  it("gives the holder, none when it's free, and stops when every port is a stranger's", () => {
    const holder: Holder = { run: "e2e", worktree: "w", pid: 1, started: new Date() };
    expect(holderIn({ kind: "held", holder, port: 28733, strangers: [] })).toEqual({
      holder,
      warnings: [],
    });
    expect(holderIn({ kind: "free", strangers: [] })).toEqual({ holder: undefined, warnings: [] });
    const strangers = [
      { port: 28733, why },
      { port: 28743, why },
    ];
    expect(() => holderIn({ kind: "stranger", strangers })).toThrow(StrangerOnPortError);
  });

  it("is free, exit 0, with a warning, when a stranger sits on the first port only", async () => {
    const [first = 0, second = 0] = await freePorts(2);
    await server(first, "HTTP/1.1 400 Bad Request\r\n\r\n");
    const { holder, warnings } = holderIn(await holderOfAny([first, second]));
    expect(warnings).toEqual([
      `Warning: port ${first}, one of the heavy-run lock's, is taken by something else (${why}); ` +
        "the lock uses another.",
    ]);
    expect(report([], "/x/stream-b", holder)).toMatchObject({ exitCode: 0 });
  });
});

describe("--claim", () => {
  it("takes the command after --", () => {
    expect(claimedCommand([])).toBeUndefined();
    expect(claimedCommand(["--claim", "--", "npx", "playwright", "test", "a b"])).toEqual({
      command: "npx",
      args: ["playwright", "test", "a b"],
    });
    expect(claimedCommand(["--claim"])).toMatch(/^Usage/);
    expect(claimedCommand(["--claim", "--"])).toMatch(/^Usage/);
    expect(claimedCommand(["--", "x", "--claim"])).toMatch(/^Usage/);
  });

  it("names the claim after the heavy run the command is, or its program", () => {
    expect(claimedRunName("npx", ["playwright", "test", "app/x.spec.ts"])).toBe("e2e");
    expect(claimedRunName("pnpm", ["run", "bench:run"])).toBe("bench");
    expect(claimedRunName("C:\\tools\\Thing.EXE", ["--x"])).toBe("thing");
  });
});

describe("machine-busy.ts, run", () => {
  const SCRIPT = join(import.meta.dirname, "machine-busy.ts");
  const server = serverFactory();
  const tempDir = tempDirFactory("webforge-machine-busy-");
  const locks: Lock[] = [];
  afterEach(async () => {
    for (const lock of locks.splice(0)) await lock.release();
  });

  // machine-busy itself, in a process of its own: it lists the machine's processes, which takes
  // PowerShell on Windows seconds, more under another worktree's heavy run (ADR 0014).
  const SPAWNED = scaledTestTimeout(30_000);

  it(
    "exits 2 when every port of the lock's is taken by something else",
    async () => {
      const port = await freePort();
      await server(port, "SSH-2.0-OpenSSH_9.6\r\n");
      const { code, stderr } = await runNode([SCRIPT], { env: claimingEnv(port) });
      expect(code).toBe(2);
      expect(stderr).toContain(`Port ${port} is taken by something else`);
      expect(stderr).toContain("WEBFORGE_HEAVY_RUN_PORT");
    },
    SPAWNED,
  );

  it(
    "is busy, exit 1, while the machine is claimed, naming the claim",
    async () => {
      const port = await freePort();
      const result = await claim({ run: "bench", worktree: "/x/stream-z", pid: 9 }, [port]);
      if (result.kind !== "claimed") throw new Error(result.kind);
      locks.push(result.lock);
      const { code, stdout } = await runNode([SCRIPT], { env: claimingEnv(port) });
      expect(code).toBe(1);
      expect(stdout).toMatch(/^ {2}bench in stream-z \(since \d\d:\d\d, claimed\)$/m);
    },
    SPAWNED,
  );

  it(
    "runs a command holding the machine with --claim, passing its exit code on",
    async () => {
      const port = await freePort();
      const out = join(tempDir(), "probe.json");
      const env = claimingEnv(port, { PROBE_OUT: out, PROBE_EXIT: "4" });
      const command = [process.execPath, PROBE_PNPM, "a b", "--update"];
      const { code } = await runNode([SCRIPT, "--claim", "--", ...command], { env });
      expect(code).toBe(4);
      expect(readProbe(out)).toEqual({ argv: ["a b", "--update"], heavyRun: "1", portHeld: true });
    },
    SPAWNED,
  );
});
