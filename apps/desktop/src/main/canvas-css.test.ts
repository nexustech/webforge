import { DEFAULT_THEME } from "@webforge/model";
import { sampleSite } from "@webforge/test-utils";
import { shortLimit } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canvasChannels } from "../shared/ipc/canvas.js";
import { canvasStylesFeature, createCanvasStyles } from "./canvas-css.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { fakeWorker } from "./fake-worker.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { type LogLevel, setLogSink } from "./log.js";
import type { WorkerProcess } from "./worker-process.js";

const request = (candidates: string[]) => ({
  theme: { ...DEFAULT_THEME, preset: "light" },
  candidates,
});

describe("createCanvasStyles' compileCss", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps one worker, sends compiles in turn, and matches each answer to its request", async () => {
    const fake = fakeWorker();
    const start = vi.fn(() => fake.worker);
    const compile = createCanvasStyles(start).compileCss;

    const first = compile(request(["btn"]));
    const second = compile(request(["card"]));
    // The second waits for the first to end (#2595).
    expect(fake.jobs).toHaveLength(1);
    fake.answer({ type: "css", id: fake.jobs[0]?.id, css: ".btn{}", bodyClass: "x" });
    await vi.waitFor(() => expect(fake.jobs).toHaveLength(2));
    // One asked while the second runs waits for the second, not the first.
    const third = compile(request(["nav"]));
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.jobs).toHaveLength(2);
    fake.answer({ type: "css", id: fake.jobs[1]?.id, css: ".card{}", bodyClass: "x" });
    await vi.waitFor(() => expect(fake.jobs).toHaveLength(3));
    fake.answer({ type: "css", id: fake.jobs[2]?.id, css: ".nav{}", bodyClass: "x" });

    expect(start).toHaveBeenCalledOnce();
    expect(fake.jobs.map((job) => job.candidates)).toEqual([["btn"], ["card"], ["nav"]]);
    expect(await third).toMatchObject({ css: ".nav{}" });
    expect(await first).toEqual({ status: "compiled", css: ".btn{}", bodyClass: "x" });
    expect(await second).toEqual({ status: "compiled", css: ".card{}", bodyClass: "x" });
  });

  it("sends the downloaded families the theme uses, which the renderer never names (2.2)", async () => {
    const fake = fakeWorker();
    const families = vi.fn(async () => []);
    const compile = createCanvasStyles(() => fake.worker, 1_000, families).compileCss;

    const result = compile(request(["btn"]));
    await vi.waitFor(() => expect(fake.jobs).toHaveLength(1));
    fake.answer({ type: "css", id: fake.jobs[0]?.id, css: ".btn{}", bodyClass: "x" });

    expect(await result).toMatchObject({ status: "compiled" });
    expect(families).toHaveBeenCalledWith(request(["btn"]).theme);
    expect(fake.jobs[0]).toMatchObject({ families: [] });
  });

  it("fails a request the worker couldn't compile", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker).compileCss;

    const result = compile(request([]));
    fake.answer({ type: "css-failed", id: fake.jobs[0]?.id });

    expect(await result).toEqual({ status: "failed", retry: false });
  });

  it("fails the request and stops the worker on an unexpected message (A14)", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker, 1_000).compileCss;

    const result = compile(request([]));
    fake.send({ message: "outcome", id: "not a number", outcome: { type: "css", css: 1 } });

    // The next try's job starts a new worker (#2595).
    expect(await result).toEqual({ status: "failed", retry: true });
    expect(fake.worker.kill).toHaveBeenCalled();
  });

  it("fails the request when it times out", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker, 1_000).compileCss;

    const result = compile(request([]));
    vi.advanceTimersByTime(1_000);

    expect(await result).toEqual({ status: "failed", retry: true });
    expect(fake.worker.kill).toHaveBeenCalled();
  });

  it("gives a compile 20 s and the other jobs 60 s (#2595)", async () => {
    const fake = fakeWorker();
    const styles = createCanvasStyles(() => fake.worker);

    const catalogue = styles.classCatalogue(DEFAULT_THEME);
    const css = styles.compileCss(request([]));
    let caught: unknown = "pending";
    void catalogue.then((answer) => {
      caught = answer;
    });
    await vi.advanceTimersByTimeAsync(20_000);

    expect(await css).toEqual({ status: "failed", retry: true });
    // Its worker is stopped with it, which fails the catalogue then too: so the catalogue alone.
    expect(caught).toEqual({ status: "failed" });
    const alone = fakeWorker();
    const others = createCanvasStyles(() => alone.worker);
    const slow = others.classCatalogue(DEFAULT_THEME);
    let answered = false;
    void slow.then(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await slow).toEqual({ status: "failed" });
  });

  it("times each compile from when it's sent, so a burst of previews can't make the canvas's run out (#2595)", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker).compileCss;

    // Five previews, then the canvas's: each takes 10 s, a minute in all, past any one's 20 s.
    const previews = [1, 2, 3, 4, 5].map((n) => compile(request([`preview-${n}`])));
    const canvas = compile(request(["canvas"]));
    for (let n = 0; n < 6; n++) {
      await vi.waitFor(() => expect(fake.jobs).toHaveLength(n + 1));
      await vi.advanceTimersByTimeAsync(10_000);
      fake.answer({ type: "css", id: fake.jobs[n]?.id, css: `.n${n}{}`, bodyClass: "" });
    }

    for (const preview of previews) expect(await preview).toMatchObject({ status: "compiled" });
    expect(await canvas).toEqual({ status: "compiled", css: ".n5{}", bodyClass: "" });
    expect(fake.worker.kill).not.toHaveBeenCalled();
  });

  it("fails what was pending when the worker exits, then starts a new one", async () => {
    const workers = [fakeWorker(), fakeWorker()];
    const start = vi.fn(
      () => (workers[start.mock.calls.length - 1] ?? workers[1])?.worker as WorkerProcess,
    );
    const compile = createCanvasStyles(start).compileCss;

    const lost = compile(request([]));
    workers[0]?.exit();
    const next = compile(request(["btn"]));
    await vi.waitFor(() => expect(workers[1]?.jobs).toHaveLength(1));
    workers[1]?.answer({ type: "css", id: workers[1].jobs[0]?.id, css: ".btn{}", bodyClass: "" });

    expect(await lost).toEqual({ status: "failed", retry: true });
    expect(await next).toMatchObject({ status: "compiled" });
    expect(start).toHaveBeenCalledTimes(2);
  });
});

describe("createCanvasStyles' failed compiles (#2595)", () => {
  /** The log's lines while a test runs. */
  let logged: [LogLevel, string][];
  beforeEach(() => {
    vi.useFakeTimers();
    logged = [];
    setLogSink((level, line) => logged.push([level, line]));
  });

  afterEach(() => {
    setLogSink();
    vi.useRealTimers();
  });

  it("says a worker's own unexpected failure may pass on another try, and logs its reason", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker).compileCss;

    const result = compile(request(["btn"]));
    fake.send({ message: "failed", id: fake.jobs[0]?.id, detail: "unexpected" });

    expect(await result).toEqual({ status: "failed", retry: true });
    expect(logged).toEqual([
      ["warn", "Webforge could not compile a site's styles (job=compile-css, reason=unexpected)"],
    ]);
  });

  it("says an invalid job would fail the same way again", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker).compileCss;

    const result = compile(request([]));
    fake.send({ message: "failed", id: fake.jobs[0]?.id, detail: "invalid-job" });

    expect(await result).toEqual({ status: "failed", retry: false });
    expect(logged.map(([, line]) => line)).toEqual([
      "Webforge could not compile a site's styles (job=compile-css, reason=invalid-job)",
    ]);
  });

  it("logs a failed compile's reason and nothing of the site", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker).compileCss;

    const result = compile({ ...request(["my-secret-class"]), variables: ["--my-colour"] });
    fake.answer({ type: "css-failed", id: fake.jobs[0]?.id });
    await result;

    expect(logged.map(([, line]) => line)).toEqual([
      "Webforge could not compile a site's styles (job=compile-css, reason=css-failed)",
    ]);
  });

  it("fails, to be tried again, when the downloaded fonts can't be listed, sending no job", async () => {
    const fake = fakeWorker();
    const start = vi.fn(() => fake.worker);
    const failure = Object.assign(new Error("C:\\Users\\someone\\fonts"), { code: "EBUSY" });
    const families = vi.fn(() => Promise.reject(failure));
    const compile = createCanvasStyles(start, 1_000, families).compileCss;

    expect(await compile(request(["btn"]))).toEqual({ status: "failed", retry: true });
    expect(fake.jobs).toEqual([]);
    expect(logged).toEqual([
      [
        "warn",
        "Webforge could not compile a site's styles (job=compile-css, reason=families-failed, code=Error EBUSY)",
      ],
    ]);
  });

  it("logs a timeout and an exit, each to be tried again", async () => {
    const fake = fakeWorker();
    const compile = createCanvasStyles(() => fake.worker, 1_000).compileCss;
    const stuck = compile(request([]));
    vi.advanceTimersByTime(1_000);
    expect(await stuck).toEqual({ status: "failed", retry: true });

    const next = fakeWorker();
    const lost = createCanvasStyles(() => next.worker).compileCss(request([]));
    next.exit();
    expect(await lost).toEqual({ status: "failed", retry: true });

    expect(logged.map(([, line]) => line.replace(/.*reason=([^,)]+).*/, "$1"))).toEqual([
      "timeout",
      expect.stringMatching(/^worker-exit-/),
    ]);
  });
});

describe("createCanvasStyles' start, while the editor loads (#894)", () => {
  it("starts the worker without a job, and the first request uses it", async () => {
    const fake = fakeWorker();
    const start = vi.fn(() => fake.worker);
    const styles = createCanvasStyles(start);

    styles.start();
    expect(start).toHaveBeenCalledOnce();
    expect(fake.sent).toEqual([]);
    // Started once, however often asked.
    styles.start();
    const result = styles.compileCss(request(["btn"]));
    await vi.waitFor(() => expect(fake.jobs).toHaveLength(1));
    fake.answer({ type: "css", id: fake.jobs[0]?.id, css: ".btn{}", bodyClass: "x" });

    expect(await result).toEqual({ status: "compiled", css: ".btn{}", bodyClass: "x" });
    expect(start).toHaveBeenCalledOnce();
  });

  it("starts a new worker for the first request when the early one exits before it", async () => {
    const early = fakeWorker();
    const next = fakeWorker();
    const start = vi.fn().mockReturnValueOnce(early.worker).mockReturnValueOnce(next.worker);
    const styles = createCanvasStyles(start);

    styles.start();
    early.exit();
    const result = styles.compileCss(request(["btn"]));
    await vi.waitFor(() => expect(next.jobs).toHaveLength(1));
    next.answer({ type: "css", id: next.jobs[0]?.id, css: ".btn{}", bodyClass: "x" });

    expect(await result).toMatchObject({ status: "compiled" });
    expect(early.jobs).toEqual([]);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("tries again with the first request when the early worker can't start", async () => {
    const fake = fakeWorker();
    const start = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("no process");
      })
      .mockReturnValueOnce(fake.worker);
    const styles = createCanvasStyles(start);

    expect(() => styles.start()).not.toThrow();
    const result = styles.compileCss(request(["btn"]));
    await vi.waitFor(() => expect(fake.jobs).toHaveLength(1));
    fake.answer({ type: "css", id: fake.jobs[0]?.id, css: ".btn{}", bodyClass: "x" });

    expect(await result).toMatchObject({ status: "compiled" });
    expect(start).toHaveBeenCalledTimes(2);
  });
});

describe("createCanvasStyles' compileCss after a timeout", () => {
  it("doesn't let the stopped worker's exit fail the new worker's requests", async () => {
    vi.useFakeTimers();
    const old = fakeWorker();
    const fresh = fakeWorker();
    const start = vi.fn().mockReturnValueOnce(old.worker).mockReturnValueOnce(fresh.worker);
    const compile = createCanvasStyles(start, 1_000).compileCss;

    const stuck = compile(request([]));
    vi.advanceTimersByTime(1_000);
    const next = compile(request(["btn"]));
    await vi.waitFor(() => expect(fresh.jobs).toHaveLength(1));
    old.exit();
    // A late answer from the stopped worker doesn't count either.
    old.answer({ type: "css", id: fresh.jobs[0]?.id, css: ".old{}", bodyClass: "" });
    fresh.answer({ type: "css", id: fresh.jobs[0]?.id, css: ".btn{}", bodyClass: "" });

    expect(await stuck).toEqual({ status: "failed", retry: true });
    expect(await next).toEqual({ status: "compiled", css: ".btn{}", bodyClass: "" });
    expect(old.worker.kill).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe("createCanvasStyles after another kind's answer (#1989)", () => {
  it("fails that request and the others on the worker, and the next starts a new one", async () => {
    const old = fakeWorker();
    const fresh = fakeWorker();
    const start = vi.fn().mockReturnValueOnce(old.worker).mockReturnValueOnce(fresh.worker);
    const styles = createCanvasStyles(start, 1_000);

    const catalogue = styles.classCatalogue(DEFAULT_THEME);
    const css = styles.compileCss(request(["btn"]));
    // A compile-css answer, to the class-catalogue job: a bug in the worker, never trusted.
    old.answer({ type: "css", id: old.jobs[0]?.id, css: ".btn{}", bodyClass: "" });

    expect(await catalogue).toEqual({ status: "failed" });
    // The canvas's CSS asked meanwhile fails too: the canvas keeps the styles it has, or asks
    // again if it has none yet (site-css, #2595).
    expect(await css).toEqual({ status: "failed", retry: true });
    expect(old.worker.kill).toHaveBeenCalledOnce();

    const next = styles.compileCss(request(["btn"]));
    fresh.answer({ type: "css", id: fresh.jobs[0]?.id, css: ".btn{}", bodyClass: "" });

    expect(await next).toEqual({ status: "compiled", css: ".btn{}", bodyClass: "" });
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("refuses a class-css answer to the class catalogue, though both are about classes", async () => {
    const old = fakeWorker();
    const start = vi.fn().mockReturnValueOnce(old.worker);
    const styles = createCanvasStyles(start, 1_000);

    const catalogue = styles.classCatalogue(DEFAULT_THEME);
    // The two class jobs answer apart, each with its own outcome: one is never taken for the other.
    old.answer({ type: "class-css", id: old.jobs[0]?.id, css: [] });

    expect(await catalogue).toEqual({ status: "failed" });
    expect(old.worker.kill).toHaveBeenCalledOnce();
  });
});

describe("createCanvasStyles' class catalogue (#276)", () => {
  it("asks the same worker for the catalogue and for classes' CSS", async () => {
    const fake = fakeWorker();
    const start = vi.fn(() => fake.worker);
    const styles = createCanvasStyles(start);

    const catalogue = styles.classCatalogue(DEFAULT_THEME);
    const css = styles.classCss(DEFAULT_THEME, ["p-4", "pading-4"]);
    const [a, b] = fake.jobs;
    fake.answer({
      type: "class-catalogue",
      id: a?.id,
      classes: ["p-4"],
      variants: ["md"],
      variables: ["--text-xl"],
    });
    fake.answer({ type: "class-css", id: b?.id, css: [".p-4 {}", null] });

    expect(start).toHaveBeenCalledOnce();
    expect(fake.jobs.map((job) => (job as unknown as { type: string }).type)).toEqual([
      "class-catalogue",
      "class-css",
    ]);
    expect(await catalogue).toEqual({
      status: "loaded",
      classes: ["p-4"],
      variants: ["md"],
      variables: ["--text-xl"],
    });
    expect(await css).toEqual({ status: "css", css: [".p-4 {}", null] });
  });

  it("fails a failed job, and an answer for a different number of classes", async () => {
    const fake = fakeWorker();
    const styles = createCanvasStyles(() => fake.worker);

    const catalogue = styles.classCatalogue(DEFAULT_THEME);
    const css = styles.classCss(DEFAULT_THEME, ["p-4", "m-2"]);
    const [a, b] = fake.jobs;
    fake.answer({ type: "classes-failed", id: a?.id });
    fake.answer({ type: "class-css", id: b?.id, css: [".p-4 {}"] });

    expect(await catalogue).toEqual({ status: "failed" });
    expect(await css).toEqual({ status: "failed" });
  });
});

describe("createCanvasStyles' item HTML (3.14)", () => {
  const item = { snapshot: sampleSite(), sizes: {}, pageId: "home", nodeId: "hero" };

  it("asks the worker for an item as the export writes it", async () => {
    const fake = fakeWorker();
    const styles = createCanvasStyles(() => fake.worker);

    const html = styles.itemHtml(item);
    const missing = styles.itemHtml({ ...item, nodeId: "gone" });
    const [a, b] = fake.jobs;
    fake.answer({ type: "item-html", id: a?.id, html: "<section></section>" });
    fake.answer({ type: "item-html", id: b?.id, html: null });

    expect(fake.jobs[0]).toMatchObject({ type: "item-html", pageId: "home", nodeId: "hero" });
    expect(await html).toEqual({ status: "html", html: "<section></section>" });
    expect(await missing).toEqual({ status: "html", html: null });
  });

  it("fails a failed job", async () => {
    const fake = fakeWorker();
    const styles = createCanvasStyles(() => fake.worker);

    const html = styles.itemHtml(item);
    fake.answer({ type: "item-html-failed", id: fake.jobs[0]?.id });

    expect(await html).toEqual({ status: "failed" });
  });

  it("has what a component drew read for its check, and says when it couldn't be (#2166)", async () => {
    const fake = fakeWorker();
    const styles = createCanvasStyles(() => fake.worker);
    const job = { source: "a", fields: {}, defaults: {}, draws: [{ html: "<p>a</p>", props: {} }] };

    const read = styles.checkTried(job);
    const unread = styles.checkTried(job);
    const problems = [{ code: "form" }];
    fake.answer({ type: "tried-checked", id: fake.jobs[0]?.id, problems });
    fake.answer({ type: "job-failed", id: fake.jobs[1]?.id });

    expect(fake.jobs[0]).toMatchObject({ type: "check-tried", ...job });
    expect(await read).toEqual(problems);
    expect(await unread).toBeUndefined();
  });

  it("compiles the canvas's styles after a check's read ran out of time (#2166)", async () => {
    const [stuck, next] = [fakeWorker(), fakeWorker()];
    const workers = [stuck.worker, next.worker];
    const styles = createCanvasStyles(
      () => workers.shift() ?? next.worker,
      shortLimit(20, "never answers"),
    );
    const job = { source: "a", fields: {}, defaults: {}, draws: [{ html: "<p>a</p>", props: {} }] };

    expect(await styles.checkTried(job)).toBeUndefined();
    const compiled = styles.compileCss(request(["btn"]));
    await vi.waitFor(() => expect(next.jobs).toHaveLength(1));
    next.answer({ type: "css", id: next.jobs[0]?.id, css: ".btn{}", bodyClass: "" });
    expect(await compiled).toMatchObject({ status: "compiled", css: ".btn{}" });
  });

  it("ends a stuck read well before the compile waiting beside it would, which is tried again (#2166)", async () => {
    vi.useFakeTimers();
    const [stuck, next] = [fakeWorker(), fakeWorker()];
    const start = vi.fn().mockReturnValueOnce(stuck.worker).mockReturnValueOnce(next.worker);
    const styles = createCanvasStyles(start);
    const job = { source: "a", fields: {}, defaults: {}, draws: [{ html: "<p>a</p>", props: {} }] };

    const read = styles.checkTried(job);
    const beside = styles.compileCss(request(["btn"]));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await read).toBeUndefined();
    expect(await beside).toEqual({ status: "failed", retry: true });
    const again = styles.compileCss(request(["btn"]));
    await vi.advanceTimersByTimeAsync(0);
    next.answer({ type: "css", id: next.jobs[0]?.id, css: ".btn{}", bodyClass: "" });
    expect(await again).toMatchObject({ status: "compiled" });
    vi.useRealTimers();
  });

  it("times a read from when the compile under way ends, which it can't end (#2166)", async () => {
    vi.useFakeTimers();
    const fake = fakeWorker();
    const styles = createCanvasStyles(() => fake.worker);
    const job = { source: "a", fields: {}, defaults: {}, draws: [{ html: "<p>a</p>", props: {} }] };

    const slow = styles.compileCss(request(["btn"]));
    const read = styles.checkTried(job);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fake.jobs).toHaveLength(1);
    fake.answer({ type: "css", id: fake.jobs[0]?.id, css: ".btn{}", bodyClass: "" });
    expect(await slow).toMatchObject({ status: "compiled" });

    await vi.advanceTimersByTimeAsync(9_000);
    expect(fake.jobs[1]).toMatchObject({ type: "check-tried" });
    fake.answer({ type: "tried-checked", id: fake.jobs[1]?.id, problems: [] });
    expect(await read).toEqual([]);
    vi.useRealTimers();
  });
});

describe("canvasStylesFeature", () => {
  it("compiles for the app's own page only", async () => {
    const fake = fakeIpc();
    const compile = vi.fn(async () => ({ status: "failed", retry: false }) as const);
    canvasStylesFeature({
      styles: {
        compileCss: compile,
        classCatalogue: vi.fn(),
        classCss: vi.fn(),
        itemHtml: vi.fn(),
        checkTried: vi.fn(),
        start: vi.fn(),
      },
      hasSite: () => false,
    }).register?.(fake.ipc, trustedSender);
    await expect(fake.invoke(canvasChannels.compileCss, request(["btn"]))).resolves.toEqual({
      status: "failed",
      retry: false,
    });
    await expect(
      fake.invokeFrom("https://evil.example", canvasChannels.compileCss, request([])),
    ).rejects.toThrow(IPC_FAILED);
    // A request the contract refuses, sent as it is.
    await expect(
      fake.invokeRaw(canvasChannels.compileCss, { theme: { name: "Bad Theme" } }),
    ).rejects.toThrow(IPC_FAILED);
    expect(compile).toHaveBeenCalledOnce();
  });
});

describe("canvasStylesFeature's started (#894, #2003)", () => {
  /** Styles whose worker start is counted, and nothing else used. */
  const counted = () => {
    const start = vi.fn();
    const styles = {
      start,
      compileCss: vi.fn(),
      classCatalogue: vi.fn(),
      classCss: vi.fn(),
      itemHtml: vi.fn(),
      checkTried: vi.fn(),
    } as Parameters<typeof canvasStylesFeature>[0]["styles"];
    return { start, styles };
  };

  it("starts the canvas's worker as the window opens with a site", () => {
    const { start, styles } = counted();

    canvasStylesFeature({ styles, hasSite: () => true }).started?.();

    expect(start).toHaveBeenCalledOnce();
  });

  it("starts none for the start screen, which may never open a site", () => {
    const { start, styles } = counted();

    canvasStylesFeature({ styles, hasSite: () => false }).started?.();

    expect(start).not.toHaveBeenCalled();
  });
});
