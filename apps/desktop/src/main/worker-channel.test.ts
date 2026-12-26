import { DEFAULT_THEME } from "@webforge/model";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type {
  ClassCatalogueJob,
  ClassCatalogueOutcome,
  ThumbnailJob,
  ThumbnailOutcome,
} from "../shared/export-worker-protocol.js";
import { fakeWorker } from "./fake-worker.test-helper.js";
import { createWorkerChannel } from "./worker-channel.js";

const thumbnail: ThumbnailJob = {
  type: "thumbnail",
  mimeType: "image/png",
  data: new Uint8Array([1]),
};
const catalogue: ClassCatalogueJob = { type: "class-catalogue", theme: DEFAULT_THEME };
const options = { timeoutMs: 1_000 };

/** A channel over workers the test makes, one per start. */
function channelOf() {
  const workers: ReturnType<typeof fakeWorker>[] = [];
  const start = vi.fn(() => {
    const made = fakeWorker();
    workers.push(made);
    return made.worker;
  });
  const channel = createWorkerChannel(start);
  const latest = () => workers.at(-1) ?? fakeWorker();
  return { channel, workers, latest, start };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createWorkerChannel (A14)", () => {
  it("matches each outcome to its job by id, whatever order they come in", async () => {
    const { channel, latest, start } = channelOf();

    const first = channel.run(thumbnail, options);
    const second = channel.run(thumbnail, options);
    const [a, b] = latest().jobs;
    latest().answer({ id: b?.id, type: "thumbnail", data: new Uint8Array([2]) });
    latest().answer({ id: a?.id, type: "thumbnail-failed" });

    expect(await first).toEqual({ ok: true, outcome: { type: "thumbnail-failed" } });
    expect(await second).toEqual({
      ok: true,
      outcome: { type: "thumbnail", data: new Uint8Array([2]) },
    });
    expect(start).toHaveBeenCalledOnce();
  });

  it("cancels the job its signal is for, and no other", async () => {
    const { channel, latest } = channelOf();
    const cancelled = new AbortController();

    const stopped = channel.run(thumbnail, { ...options, signal: cancelled.signal });
    const other = channel.run(thumbnail, options);
    const [a, b] = latest().jobs;
    cancelled.abort();
    latest().answer({ id: a?.id, type: "thumbnail-failed" });
    latest().answer({ id: b?.id, type: "thumbnail", data: new Uint8Array([3]) });

    expect(latest().sent.filter((message) => message.message === "cancel")).toEqual([
      { message: "cancel", id: a?.id },
    ]);
    expect(await stopped).toMatchObject({ ok: true });
    expect(await other).toEqual({
      ok: true,
      outcome: { type: "thumbnail", data: new Uint8Array([3]) },
    });
  });

  it("cancels a job whose signal was aborted before it was sent, once the worker has it", async () => {
    const { channel, latest } = channelOf();
    const stopped = channel.run(thumbnail, { ...options, signal: AbortSignal.abort() });
    expect(latest().sent.map(({ message }) => message)).toEqual(["job", "cancel"]);
    latest().answer({ id: latest().jobs[0]?.id, type: "thumbnail-failed" });
    expect(await stopped).toMatchObject({ ok: true });
  });

  it("gives each job's reads and progress to that job alone", async () => {
    const { channel, latest } = channelOf();
    const photo = { data: new Uint8Array([0xff]), mime: "image/png" };
    const readA = vi.fn(async () => photo);
    const readB = vi.fn(async () => undefined);
    const progressA = vi.fn();

    void channel.run(thumbnail, { ...options, readMedia: readA, onProgress: progressA });
    void channel.run(thumbnail, { ...options, readMedia: readB });
    const [a, b] = latest().jobs.map((job) => job.id);
    latest().send({ message: "read-blob", id: b ?? -1, read: 0, hash: "b".repeat(64) });
    latest().send({ message: "read-blob", id: a ?? -1, read: 1, hash: "a".repeat(64) });
    latest().send({ message: "progress", id: a ?? -1, progress: { stage: "writing" } });

    await vi.waitFor(() =>
      expect(latest().sent.filter((message) => message.message === "blob")).toHaveLength(2),
    );
    expect(readA).toHaveBeenCalledWith("a".repeat(64));
    expect(readB).toHaveBeenCalledWith("b".repeat(64));
    expect(latest().sent).toContainEqual({ message: "blob", id: a, read: 1, blob: photo });
    expect(latest().sent).toContainEqual({ message: "blob", id: b, read: 0 });
    expect(progressA).toHaveBeenCalledWith({ stage: "writing" });
  });

  it("passes the worker's own failure on: a job it doesn't take", async () => {
    const { channel, latest } = channelOf();

    const result = channel.run(catalogue, options);
    latest().send({ message: "failed", id: latest().jobs[0]?.id ?? -1, detail: "invalid-job" });

    expect(await result).toEqual({ ok: false, reason: "invalid-job" });
  });

  it("stops a worker that sends anything but the channel's, failing its jobs", async () => {
    const { channel, latest, workers } = channelOf();

    const result = channel.run(thumbnail, options);
    // A crash report is the crash handlers' (R3): not the channel's to judge.
    latest().send({
      type: "crashed",
      kind: "uncaught-exception",
      error: { name: "Error", frames: [] },
    });
    latest().send({ type: "thumbnail", path: "/secret" });

    expect(await result).toEqual({ ok: false, reason: "invalid-worker-message" });
    expect(workers[0]?.worker.kill).toHaveBeenCalledOnce();
    void channel.run(thumbnail, options);
    expect(workers).toHaveLength(2);
  });

  it("stops a worker whose outcome its job's schema doesn't take", async () => {
    const { channel, latest } = channelOf();

    const result = channel.run(thumbnail, options);
    latest().answer({ id: latest().jobs[0]?.id, type: "thumbnail", data: "not bytes" });

    expect(await result).toEqual({ ok: false, reason: "invalid-worker-message" });
    expect(latest().worker.kill).toHaveBeenCalled();
  });

  it("refuses another kind's outcome, one the same worker gives other jobs (#1989)", async () => {
    const { channel, latest, workers } = channelOf();

    const result = channel.run(catalogue, options);
    const other = channel.run(thumbnail, options);
    // A compile-css job's answer: the canvas styles worker gives it, but not to this job.
    latest().answer({ id: latest().jobs[0]?.id, type: "css", css: ".btn{}", bodyClass: "" });

    expect(await result).toEqual({ ok: false, reason: "invalid-worker-message" });
    expect(await other).toEqual({ ok: false, reason: "invalid-worker-message" });
    expect(workers[0]?.worker.kill).toHaveBeenCalledOnce();
    void channel.run(catalogue, options);
    expect(workers).toHaveLength(2);
  });

  it("types each job's outcome as its own kind's (#1989)", () => {
    // Never run: what matters is how these calls are typed.
    const typed = async (channel: ReturnType<typeof createWorkerChannel>) => {
      const result = await channel.run(thumbnail, options);
      if (!result.ok) return;
      expectTypeOf(result.outcome).toEqualTypeOf<ThumbnailOutcome>();
      // @ts-expect-error a thumbnail job's outcome is never the class catalogue's
      const wrong: ClassCatalogueOutcome = result.outcome;
      void wrong;
    };

    expect(typed).toBeTypeOf("function");
  });

  it("fails every job of a worker that exits, and of one that takes too long", async () => {
    vi.useFakeTimers();
    const { channel, workers, latest } = channelOf();

    const lost = [channel.run(thumbnail, options), channel.run(thumbnail, options)];
    latest().exit(3);
    expect(await Promise.all(lost)).toEqual([
      { ok: false, reason: "worker-exit-3" },
      { ok: false, reason: "worker-exit-3" },
    ]);

    const stuck = channel.run(thumbnail, options);
    vi.advanceTimersByTime(1_000);
    expect(await stuck).toEqual({ ok: false, reason: "timeout" });
    expect(workers[1]?.worker.kill).toHaveBeenCalled();
  });

  describe("the limit on a job", () => {
    const idle = { idleMs: 1_000 };
    const moving = (id: number | undefined) => ({
      message: "progress" as const,
      id: id ?? -1,
      progress: { stage: "writing" as const },
    });

    it("starts an idle limit again when a job says it's moving, telling nobody (#2850)", async () => {
      vi.useFakeTimers();
      const { channel, latest } = channelOf();
      const ended = vi.fn();
      const onProgress = vi.fn();

      void channel.run(thumbnail, { ...idle, onProgress }).then(ended);
      const id = latest().jobs[0]?.id ?? -1;
      for (let at = 0; at < 5; at++) {
        await vi.advanceTimersByTimeAsync(900);
        latest().send({ message: "moving", id });
      }
      await vi.advanceTimersByTimeAsync(999);
      expect(ended).not.toHaveBeenCalled();
      expect(onProgress).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveBeenCalledExactlyOnceWith({ ok: false, reason: "timeout" });
    });

    it("starts an idle limit again at each progress and each read, then ends a silent job (#2842)", async () => {
      vi.useFakeTimers();
      const { channel, latest } = channelOf();
      const ended = vi.fn();

      void channel.run(thumbnail, idle).then(ended);
      const id = latest().jobs[0]?.id;
      for (let read = 0; read < 5; read++) {
        await vi.advanceTimersByTimeAsync(900);
        latest().send(moving(id));
        await vi.advanceTimersByTimeAsync(900);
        latest().send({ message: "read-blob", id: id ?? -1, read, hash: "a".repeat(64) });
      }
      await vi.advanceTimersByTimeAsync(999);
      expect(ended).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveBeenCalledExactlyOnceWith({ ok: false, reason: "timeout" });
      expect(latest().worker.kill).toHaveBeenCalled();
    });

    it("doesn't start it again for another job's progress", async () => {
      vi.useFakeTimers();
      const { channel, latest } = channelOf();

      const silent = channel.run(thumbnail, idle);
      void channel.run(thumbnail, { idleMs: 60_000 });
      await vi.advanceTimersByTimeAsync(900);
      latest().send(moving(latest().jobs[1]?.id));
      await vi.advanceTimersByTimeAsync(100);

      expect(await silent).toEqual({ ok: false, reason: "timeout" });
    });

    it("keeps a limit over the whole job, however well it's moving", async () => {
      vi.useFakeTimers();
      const { channel, latest } = channelOf();

      const job = channel.run(thumbnail, options);
      await vi.advanceTimersByTimeAsync(900);
      latest().send(moving(latest().jobs[0]?.id));
      await vi.advanceTimersByTimeAsync(100);

      expect(await job).toEqual({ ok: false, reason: "timeout" });
    });

    it("doesn't end a job for the time the computer slept, only a step of it (#2842)", async () => {
      vi.useFakeTimers();
      const { channel } = channelOf();
      const ended = vi.fn();
      void channel.run(thumbnail, idle).then(ended);

      // Waking an hour later: the timer under way is overdue, and runs once.
      vi.setSystemTime(Date.now() + 60 * 60_000);
      await vi.advanceTimersToNextTimerAsync();
      expect(ended).not.toHaveBeenCalled();
      // The rest of the limit is still there, for a job that is stuck.
      await vi.advanceTimersByTimeAsync(899);
      expect(ended).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveBeenCalledExactlyOnceWith({ ok: false, reason: "timeout" });
    });

    it("leaves no timer behind once the job has ended", async () => {
      vi.useFakeTimers();
      const { channel, latest } = channelOf();

      const job = channel.run(thumbnail, idle);
      const id = latest().jobs[0]?.id;
      latest().send(moving(id));
      latest().answer({ id, type: "thumbnail-failed" });
      await job;
      latest().send(moving(id));

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("fails a job whose worker can't start or be sent it, and tries again next time", async () => {
    let starts = 0;
    const made = fakeWorker();
    const channel = createWorkerChannel(() => {
      starts += 1;
      if (starts === 1) throw new Error("fork failed");
      return made.worker;
    });
    expect(await channel.run(thumbnail, options)).toEqual({
      ok: false,
      reason: "worker-start-failed",
    });

    made.worker.postMessage = () => {
      throw new Error("channel closed");
    };
    expect(await channel.run(thumbnail, options)).toEqual({
      ok: false,
      reason: "worker-unreachable",
    });
    expect(made.worker.kill).toHaveBeenCalled();
  });

  it("tells its client of an exit it didn't ask for, and of no other (6.22)", () => {
    const made = [fakeWorker(), fakeWorker()];
    const workers = [...made];
    const onUnaskedExit = vi.fn();
    const channel = createWorkerChannel(
      () => (workers.shift() ?? fakeWorker()).worker,
      onUnaskedExit,
    );

    channel.start();
    made[0]?.exit(134);
    channel.start();
    channel.close();
    made[1]?.exit(0);

    expect(onUnaskedExit).toHaveBeenCalledExactlyOnceWith(134);
  });

  it("ends the jobs under way when closed, and ignores what their worker says after", async () => {
    const { channel, latest, workers } = channelOf();

    const result = channel.run(thumbnail, options);
    const worker = latest();
    channel.close();
    worker.answer({ id: worker.jobs[0]?.id, type: "thumbnail-failed" });

    expect(await result).toEqual({ ok: false, reason: "closed" });
    expect(worker.worker.kill).toHaveBeenCalled();
    void channel.run(thumbnail, options);
    expect(workers).toHaveLength(2);
  });
});
