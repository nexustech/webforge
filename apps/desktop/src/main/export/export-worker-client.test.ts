import { DEFAULT_THEME } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExportJob } from "../../shared/export-worker-protocol.js";
import type { WorkerProcess } from "../worker-process.js";
import { createExportRunner, type ExportOptions } from "./export-worker-client.js";

const job: ExportJob = {
  type: "export",
  destination: "/sites/my-site",
  format: "folder",
  output: { minify: false, developerFiles: false },
  families: [],
  snapshot: {
    name: "Bakery",
    language: "en",
    theme: { ...DEFAULT_THEME, preset: "light" },
    layout: { header: [], footer: [] },
    pages: [
      { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
    ],
    media: [],
  },
  fonts: [],
};

const exported = {
  type: "exported",
  pages: 1,
  files: 5,
  bytes: 10,
  warnings: [],
  warningCount: 0,
  durationMs: 5,
} as const;

/** The main process's side: no stored bytes unless a test gives some. */
const options = (extra: Partial<ExportOptions> = {}): ExportOptions => ({
  readMedia: async () => undefined,
  ...extra,
});

/** `job` as the channel sends it, as job `id` (A14). */
const sentJob = (id: number) => ({ message: "job", id, job });

/**
 * A worker the test drives: it records what it was sent, answers the job it was sent last with
 * `reply`, and sends anything else with `send`.
 */
function fakeWorker() {
  const listeners: { message?: (message: unknown) => void; exit?: (code: number) => void } = {};
  const worker = {
    posted: [] as unknown[],
    postMessage: (message: unknown) => {
      worker.posted.push(message);
    },
    on: (event: "message" | "exit", listener: (value: never) => void) => {
      listeners[event] = listener as never;
      return worker;
    },
    kill: vi.fn(() => true),
  };
  /** The id of the job it was sent last. */
  const lastJob = () =>
    (
      worker.posted.filter((each) => (each as { message?: string }).message === "job").at(-1) as
        | { id: number }
        | undefined
    )?.id ?? -1;
  return {
    worker: worker as typeof worker & WorkerProcess,
    reply: (outcome: unknown) =>
      listeners.message?.({ message: "outcome", id: lastJob(), outcome }),
    send: (message: unknown) => listeners.message?.(message),
    lastJob,
    exit: (code: number) => listeners.exit?.(code),
  };
}

/** A runner over workers the test makes, one per start. */
function runnerOf(limits?: Parameters<typeof createExportRunner>[1]) {
  const workers: ReturnType<typeof fakeWorker>[] = [];
  const runner = createExportRunner(() => {
    const made = fakeWorker();
    workers.push(made);
    return made.worker;
  }, limits);
  const latest = () => workers.at(-1) ?? fakeWorker();
  /** Waits until the latest worker has been sent `count` messages: runs start once it's their turn. */
  const sent = (count = 1) =>
    vi.waitFor(() =>
      expect(workers.at(-1)?.worker.posted.length ?? 0).toBeGreaterThanOrEqual(count),
    );
  return { runner, workers, latest, sent };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createExportRunner's publish (4.5, ADR 0018 §1)", () => {
  const publishJob = {
    type: "publish",
    site: {},
    destination: {},
    signIn: { password: "test-only-password" },
    trust: {},
    target: { site: { projectId: "p", destinationId: "d" } },
    trustedCode: [],
    fonts: [],
    families: [],
  } as unknown as Parameters<ReturnType<typeof createExportRunner>["publish"]>[0];

  it("publishes in the export's worker, after the export before it, passing on its progress", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const progress = vi.fn();

    const exporting = runner.run(job, options());
    const publishing = runner.publish(publishJob, { ...options(), onProgress: progress });
    await sent();
    latest().reply(exported);
    await expect(exporting).resolves.toEqual(exported);

    await sent(2);
    const id = latest().lastJob();
    latest().send({ message: "progress", id, progress: { stage: "uploading", done: 1, total: 3 } });
    latest().reply({
      type: "published",
      url: "https://rosas.example/",
      uploaded: 3,
      unchanged: 0,
      removed: 0,
      check: "live",
      durationMs: 5,
    });
    await expect(publishing).resolves.toMatchObject({ type: "published", check: "live" });
    expect(progress).toHaveBeenCalledWith({ stage: "uploading", done: 1, total: 3 });
    expect(workers).toHaveLength(1);
  });

  it("weighs a site's pages in the same worker, one run at a time, and stops on Cancel (#2286)", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const { destination: _to, format: _format, output: _output, ...site } = job;
    const sizes = { pages: [], leftOut: { untrusted: true, other: false } };
    const weigh = (signal?: AbortSignal) =>
      runner.pageSizes(
        { ...site, type: "page-sizes" },
        options(signal === undefined ? {} : { signal }),
      );

    const exporting = runner.run(job, options());
    const weighing = weigh();
    await sent();
    latest().reply(exported);
    await exporting;
    await sent(2);
    latest().reply({ type: "measured", sizes });
    await expect(weighing).resolves.toEqual({ type: "measured", sizes });
    expect(workers).toHaveLength(1);

    const cancel = new AbortController();
    const stopped = weigh(cancel.signal);
    await sent(3);
    cancel.abort();
    latest().reply({ type: "cancelled" });
    await expect(stopped).resolves.toEqual({ type: "cancelled" });

    const broken = weigh();
    await sent(5);
    latest().reply(exported);
    await expect(broken).resolves.toMatchObject({ type: "failed", code: "build-failed" });
  });

  it("checks a site's drawings in the same worker, and says why it couldn't (C5, #2163)", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const drawings = { "a:1": { html: "<p>Cakes</p>" } };
    const check = () =>
      runner.checkDrawings({ type: "check-drawings", theme: DEFAULT_THEME, drawings }, {});

    const checking = check();
    await sent();
    latest().reply({ type: "drawings-checked", drawings });
    await expect(checking).resolves.toEqual({ type: "drawings-checked", drawings });
    expect(workers).toHaveLength(1);

    const failing = check();
    await sent(2);
    latest().exit(9);
    await expect(failing).resolves.toEqual({ type: "failed", detail: "worker-exit-9" });
  });

  it("lets a publish that keeps moving go on past an hour, and stops one silent for ten minutes (#2850)", async () => {
    vi.useFakeTimers();
    const { runner, latest } = runnerOf();
    const onProgress = vi.fn();
    const ended = vi.fn();
    const publishing = runner.publish(publishJob, { ...options(), onProgress });
    void publishing.then(ended);
    // One large file, over 81 minutes.
    for (let at = 0; at < 9; at++) {
      await vi.advanceTimersByTimeAsync(9 * 60_000);
      latest().send({ message: "moving", id: latest().lastJob() });
    }
    expect(ended).not.toHaveBeenCalled();
    // Nothing new to show for it.
    expect(onProgress).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await expect(publishing).resolves.toEqual({
      type: "failed",
      code: "failed",
      detail: "timeout",
    });
  });

  it.each([
    { passed: "changing", reached: "uploading", left: { partWay: true } },
    // Its old files being removed, or only its .htaccess written: nothing was sent (#3233).
    { passed: "changing", reached: "preparing", left: { partWay: true } },
    // Every file is there.
    { passed: "changing", reached: "verifying", left: {} },
    { passed: undefined, reached: "preparing", left: {} },
    // Netlify shows none of it until it has every file, then may make it live (#3178).
    { passed: undefined, reached: "uploading", left: {} },
    { passed: "may-go-live", reached: "uploading", left: { unsure: true } },
    { passed: "may-go-live", reached: "finishing", left: { unsure: true } },
  ])(
    "says what a publish whose worker stopped may have left: $passed, $reached (#3177, #3178)",
    async ({ passed, reached, left }) => {
      const { runner, latest, sent } = runnerOf();
      const onPoint = vi.fn();
      const { readMedia } = options();
      const publishing = runner.publish(publishJob, { readMedia, onPoint });
      await sent();
      const progress =
        reached === "uploading" ? { stage: reached, done: 1, total: 3 } : { stage: reached };
      const id = latest().lastJob();
      if (passed !== undefined) {
        const point = passed === "changing" ? { point: passed } : { point: passed, deploy: "d-1" };
        latest().send({ message: "point", id, point });
        expect(onPoint).toHaveBeenCalledExactlyOnceWith(point);
      }
      latest().send({ message: "progress", id, progress });
      latest().exit(9);

      await expect(publishing).resolves.toEqual({
        type: "failed",
        code: "failed",
        detail: "worker-exit-9",
        ...left,
      });
    },
  );

  it("fails a publish whose worker answers something else, by code only", async () => {
    const { runner, latest, sent } = runnerOf();
    const publishing = runner.publish(publishJob, { readMedia: async () => undefined });
    await sent();
    latest().reply({ type: "exported" });

    await expect(publishing).resolves.toMatchObject({ type: "failed", code: "failed" });
  });
});

describe("an export or a publish still waiting its turn (#2850)", () => {
  it("ends at once when cancelled, unheard of by the worker, and the others carry on", async () => {
    const { runner, latest, sent } = runnerOf();
    const cancel = new AbortController();
    const ahead = runner.run(job, options());
    const waiting = runner.run(job, options({ signal: cancel.signal }));
    const behind = runner.run(job, options());
    await sent();

    cancel.abort();
    // The one ahead is still going.
    await expect(waiting).resolves.toEqual({ type: "cancelled" });

    latest().reply(exported);
    await expect(ahead).resolves.toEqual(exported);
    await sent(2);
    latest().reply(exported);
    await expect(behind).resolves.toEqual(exported);
    expect(latest().worker.posted).toEqual([sentJob(0), sentJob(1)]);
  });

  it("starts nothing for one cancelled already, and doesn't count it as waiting", async () => {
    const { runner, workers } = runnerOf();

    const outcome = runner.run(job, options({ signal: AbortSignal.abort() }));

    await runner.whenIdle();
    await expect(outcome).resolves.toEqual({ type: "cancelled" });
    expect(workers).toHaveLength(0);
  });

  it("ends as the one under way does when the site closes, starting no new worker", async () => {
    const { runner, workers, sent } = runnerOf();
    const running = runner.run(job, options());
    const waiting = runner.run(job, options());
    const publishing = runner.publish({} as Parameters<typeof runner.publish>[0], {
      readMedia: options().readMedia,
    });
    await sent();

    runner.close();

    const closed = { type: "failed", code: "build-failed", detail: "closed" };
    await expect(running).resolves.toEqual(closed);
    await expect(waiting).resolves.toEqual(closed);
    await expect(publishing).resolves.toEqual({ ...closed, code: "failed" });
    await runner.whenIdle();
    expect(workers).toHaveLength(1);
  });
});

describe("createExportRunner", () => {
  it("runs an export in its worker and keeps the worker for the next one (R15)", async () => {
    const { runner, workers, latest, sent } = runnerOf();

    const first = runner.run(job, options());
    await sent();
    latest().reply(exported);
    await expect(first).resolves.toEqual(exported);

    const second = runner.run(job, options());
    await vi.waitFor(() => expect(latest().worker.posted).toHaveLength(2));
    latest().reply(exported);
    await expect(second).resolves.toEqual(exported);

    // One worker, for both, still running: its cache serves the second export.
    expect(workers).toHaveLength(1);
    expect(latest().worker.posted).toEqual([sentJob(0), sentJob(1)]);
    expect(latest().worker.kill).not.toHaveBeenCalled();
  });

  it("says when no export is running or waiting, for work that can wait (#1682)", async () => {
    const { runner, latest, sent } = runnerOf();
    await runner.whenIdle();

    const first = runner.run(job, options());
    const second = runner.run(job, options());
    let idle = false;
    const idling = runner.whenIdle().then(() => {
      idle = true;
    });
    await sent();
    latest().reply(exported);
    await first;
    await vi.waitFor(() => expect(latest().worker.posted).toHaveLength(2));
    // One is done; the one queued behind it isn't.
    expect(idle).toBe(false);

    latest().reply({ type: "cancelled" });
    await second;
    await idling;
    expect(idle).toBe(true);
  });

  it("isn't idle until an export asked for while it's waited on is done too", async () => {
    const { runner, latest, sent } = runnerOf();
    const first = runner.run(job, options());
    let idle = false;
    const idling = runner.whenIdle().then(() => {
      idle = true;
    });
    const second = runner.run(job, options());
    await sent();
    latest().reply(exported);
    await first;
    await vi.waitFor(() => expect(latest().worker.posted).toHaveLength(2));
    expect(idle).toBe(false);

    latest().reply(exported);
    await second;
    await idling;
  });

  it("runs one export at a time, the next once the one before is done", async () => {
    const { runner, latest, sent } = runnerOf();

    const first = runner.run(job, options());
    const second = runner.run(job, options());
    await sent();
    expect(latest().worker.posted).toEqual([sentJob(0)]);

    latest().reply(exported);
    await first;
    await vi.waitFor(() => expect(latest().worker.posted).toEqual([sentJob(0), sentJob(1)]));
    latest().reply({ type: "cancelled" });
    await expect(second).resolves.toEqual({ type: "cancelled" });
  });

  it("treats an unexpected message as a failed build, and starts a fresh worker next time", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const outcome = runner.run(job, options());
    await sent();

    latest().reply({ type: "exported", path: "/secret" });

    await expect(outcome).resolves.toEqual({
      type: "failed",
      code: "build-failed",
      detail: "invalid-worker-message",
    });
    expect(latest().worker.kill).toHaveBeenCalled();
    void runner.run(job, options());
    await vi.waitFor(() => expect(workers).toHaveLength(2));
  });

  it("fails if the worker exits without answering, and starts a fresh one next time", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const crash = runner.run(job, options());
    await sent();

    latest().exit(3);

    await expect(crash).resolves.toEqual({
      type: "failed",
      code: "build-failed",
      detail: "worker-exit-3",
    });
    void runner.run(job, options());
    await vi.waitFor(() => expect(workers).toHaveLength(2));
  });

  it("fails an export whose worker can't start, and runs the next one (3.1 review)", async () => {
    const made = fakeWorker();
    let starts = 0;
    const runner = createExportRunner(() => {
      starts += 1;
      if (starts === 1) throw new Error("fork failed");
      return made.worker;
    });

    await expect(runner.run(job, options())).resolves.toEqual({
      type: "failed",
      code: "build-failed",
      detail: "worker-start-failed",
    });
    const next = runner.run(job, options());
    await vi.waitFor(() => expect(made.worker.posted).toEqual([sentJob(0)]));
    made.reply(exported);
    await expect(next).resolves.toEqual(exported);
  });

  it("fails an export its worker can't be sent, and starts a fresh one next time", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const first = runner.run(job, options());
    await sent();
    latest().reply(exported);
    await first;
    latest().worker.postMessage = () => {
      throw new Error("channel closed");
    };

    await expect(runner.run(job, options())).resolves.toEqual({
      type: "failed",
      code: "build-failed",
      detail: "worker-unreachable",
    });
    expect(latest().worker.kill).toHaveBeenCalled();
    void runner.run(job, options());
    await vi.waitFor(() => expect(workers).toHaveLength(2));
  });

  it("stops a worker that reports nothing for the limit", async () => {
    vi.useFakeTimers();
    const { runner, latest } = runnerOf({ idleMs: 1_000 });
    const outcome = runner.run(job, options());

    await vi.advanceTimersByTimeAsync(1_000);

    await expect(outcome).resolves.toEqual({
      type: "failed",
      code: "build-failed",
      detail: "timeout",
    });
    expect(latest().worker.kill).toHaveBeenCalled();
  });

  it("lets an export that keeps moving finish, past ten minutes, and cancels one (#2842)", async () => {
    vi.useFakeTimers();
    // The app's own limit: each picture takes nine of its ten minutes.
    const { runner, latest } = runnerOf();
    const picture = async (done: number) => {
      await vi.advanceTimersByTimeAsync(9 * 60_000);
      const progress = { stage: "images", done, total: 4 };
      latest().send({ message: "progress", id: latest().lastJob(), progress });
    };
    const outcome = runner.run(job, options());
    for (let done = 0; done < 4; done++) await picture(done);
    latest().reply(exported);
    await expect(outcome).resolves.toEqual(exported);

    const controller = new AbortController();
    const cancelled = runner.run(job, options({ signal: controller.signal }));
    for (let done = 0; done < 2; done++) await picture(done);
    controller.abort();
    expect(latest().worker.posted.at(-1)).toEqual({ message: "cancel", id: 1 });
    latest().reply({ type: "cancelled" });
    await expect(cancelled).resolves.toEqual({ type: "cancelled" });
    expect(latest().worker.kill).not.toHaveBeenCalled();
  });

  it("stops the worker when the site closes, so its cached images go too (R15)", async () => {
    const { runner, workers, latest, sent } = runnerOf();
    const outcome = runner.run(job, options());
    await sent();
    latest().reply(exported);
    await outcome;

    runner.close();

    expect(latest().worker.kill).toHaveBeenCalled();
    void runner.run(job, options());
    await vi.waitFor(() => expect(workers).toHaveLength(2));
    // Closing with no worker running does nothing.
    runnerOf().runner.close();
  });

  it("answers the worker's requests for stored bytes as they come, with only the bytes and type (R15)", async () => {
    const { runner, latest } = runnerOf();
    const photo = { data: new Uint8Array([0xff, 0xd8]), mime: "image/jpeg", extra: "not sent" };
    const readMedia = vi.fn(async (hash: string) => {
      if (hash === "c".repeat(64)) throw new Error("locked");
      return hash === "a".repeat(64) ? photo : undefined;
    });
    void runner.run(job, options({ readMedia }));
    await vi.waitFor(() => expect(latest().worker.posted).toHaveLength(1));
    // Nothing is read before the worker asks.
    expect(readMedia).not.toHaveBeenCalled();

    const id = latest().lastJob();
    latest().send({ message: "read-blob", id, read: 0, hash: "a".repeat(64) });
    latest().send({ message: "read-blob", id, read: 1, hash: "b".repeat(64) });
    latest().send({ message: "read-blob", id, read: 2, hash: "c".repeat(64) });
    await vi.waitFor(() => expect(latest().worker.posted).toHaveLength(4));

    expect(latest().worker.posted.slice(1)).toEqual([
      { message: "blob", id, read: 0, blob: { data: photo.data, mime: "image/jpeg" } },
      // Not stored, or not readable: the build leaves it out.
      { message: "blob", id, read: 1 },
      { message: "blob", id, read: 2 },
    ]);
  });

  it("passes the worker's progress on, for the export under way only (3.1)", async () => {
    const { runner, latest, sent } = runnerOf();
    const onProgress = vi.fn();
    const outcome = runner.run(job, options({ onProgress }));
    await sent();

    const id = latest().lastJob();
    latest().send({ message: "progress", id, progress: { stage: "pages", done: 0, total: 1 } });
    latest().send({ message: "progress", id, progress: { stage: "writing" } });
    latest().reply(exported);
    await outcome;
    latest().send({ message: "progress", id, progress: { stage: "fonts" } });

    expect(onProgress.mock.calls).toEqual([
      [{ stage: "pages", done: 0, total: 1 }],
      [{ stage: "writing" }],
    ]);
  });

  it("tells the worker to stop when cancelled, and resolves with its cancelled outcome (R15)", async () => {
    const { runner, latest } = runnerOf();
    const controller = new AbortController();
    const outcome = runner.run(job, options({ signal: controller.signal }));
    await vi.waitFor(() => expect(latest().worker.posted).toHaveLength(1));

    controller.abort();
    latest().reply({ type: "cancelled" });

    await expect(outcome).resolves.toEqual({ type: "cancelled" });
    expect(latest().worker.posted).toEqual([sentJob(0), { message: "cancel", id: 0 }]);
  });
});
