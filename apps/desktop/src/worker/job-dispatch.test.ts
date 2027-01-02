import { DEFAULT_THEME } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import type { FromWorker } from "../shared/worker-channel-protocol.js";
import { createJobDispatch, type JobContext, type JobHandlers } from "./job-dispatch.js";

/** A handler for every kind, failing the test if one it doesn't expect runs. */
const unexpected = () => {
  throw new Error("not this handler");
};

function dispatchOf(handlers: Partial<JobHandlers>) {
  const posted: FromWorker[] = [];
  const dispatch = createJobDispatch(
    {
      export: unexpected,
      "page-sizes": unexpected,
      preview: unexpected,
      publish: unexpected,
      "check-drawings": unexpected,
      "check-tried": unexpected,
      thumbnail: unexpected,
      "class-catalogue": unexpected,
      "class-css": unexpected,
      "item-html": unexpected,
      "compile-css": unexpected,
      "compile-component": unexpected,
      "check-types": unexpected,
      ...handlers,
    },
    (message) => posted.push(message),
  );
  return { dispatch, posted };
}

const thumbnail = { type: "thumbnail", mimeType: "image/png", data: new Uint8Array([1]) };

describe("createJobDispatch (A14)", () => {
  it("gives each job to its kind's handler, and its outcome back with its id", async () => {
    const { dispatch, posted } = dispatchOf({
      thumbnail: () => ({ type: "thumbnail-failed" }),
      "class-catalogue": async () => ({ type: "classes-failed" }),
    });

    dispatch({ message: "job", id: 7, job: thumbnail });
    dispatch({ message: "job", id: 8, job: { type: "class-catalogue", theme: DEFAULT_THEME } });

    await vi.waitFor(() => expect(posted).toHaveLength(2));
    expect(posted).toEqual([
      { message: "outcome", id: 7, outcome: { type: "thumbnail-failed" } },
      { message: "outcome", id: 8, outcome: { type: "classes-failed" } },
    ]);
  });

  it("answers a job another process takes as one it doesn't (6.22)", async () => {
    const posted: FromWorker[] = [];
    const dispatch = createJobDispatch<"thumbnail">({ thumbnail: unexpected }, (message) =>
      posted.push(message),
    );

    dispatch({ message: "job", id: 3, job: { type: "compile-component", source: "" } });

    await vi.waitFor(() =>
      expect(posted).toEqual([{ message: "failed", id: 3, detail: "invalid-job" }]),
    );
  });

  it("answers a job it doesn't take, and one whose handler throws, with its id", async () => {
    const { dispatch, posted } = dispatchOf({
      thumbnail: () => {
        throw new Error("C:\\Sites\\Bakery");
      },
    });

    dispatch({ message: "job", id: 1, job: { type: "format-disk" } });
    dispatch({ message: "job", id: 2, job: thumbnail });
    // Not the channel's: left, as the main process leaves what it didn't ask for.
    dispatch({ type: "cancel" });

    await vi.waitFor(() => expect(posted).toHaveLength(2));
    expect(posted).toEqual([
      { message: "failed", id: 1, detail: "invalid-job" },
      { message: "failed", id: 2, detail: "unexpected" },
    ]);
  });

  it("cancels the job a cancel names, and no other", async () => {
    const signals = new Map<number, AbortSignal>();
    const finish = new Map<number, () => void>();
    const { dispatch, posted } = dispatchOf({
      thumbnail: (job, { signal }) => {
        const which = job.data[0] ?? -1;
        signals.set(which, signal);
        return new Promise((resolve) => {
          finish.set(which, () => resolve({ type: "thumbnail-failed" }));
        });
      },
    });
    const image = (which: number) => ({ ...thumbnail, data: new Uint8Array([which]) });

    dispatch({ message: "job", id: 1, job: image(1) });
    dispatch({ message: "job", id: 2, job: image(2) });
    await vi.waitFor(() => expect(signals.size).toBe(2));
    dispatch({ message: "cancel", id: 1 });

    expect(signals.get(1)?.aborted).toBe(true);
    expect(signals.get(2)?.aborted).toBe(false);
    finish.get(1)?.();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    // Once it has finished, a cancel of it reaches nothing.
    dispatch({ message: "cancel", id: 1 });
    expect(signals.get(2)?.aborted).toBe(false);
  });

  it("tells that a job is moving with its id, at most once a second (#2850)", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    let context: JobContext | undefined;
    const { dispatch, posted } = dispatchOf({
      thumbnail: (_job, given) => {
        context = given;
        return new Promise(() => undefined);
      },
    });
    dispatch({ message: "job", id: 5, job: thumbnail });
    await vi.waitFor(() => expect(context).toBeDefined());

    for (; now < 2_000; now += 100) context?.movedOn();

    expect(posted).toEqual([
      { message: "moving", id: 5 },
      { message: "moving", id: 5 },
    ]);
    vi.restoreAllMocks();
  });

  it("asks for a job's bytes with its id, and tells its progress with it", async () => {
    let context: JobContext | undefined;
    const { dispatch, posted } = dispatchOf({
      thumbnail: (_job, given) => {
        context = given;
        return new Promise(() => undefined);
      },
    });
    dispatch({ message: "job", id: 4, job: thumbnail });
    await vi.waitFor(() => expect(context).toBeDefined());

    const first = context?.readMedia("a".repeat(64));
    const second = context?.readMedia("b".repeat(64));
    context?.onProgress({ stage: "writing" });
    context?.onPoint({ point: "changing" });
    const photo = { data: new Uint8Array([0xff]), mime: "image/png" };
    dispatch({ message: "blob", id: 4, read: 1 });
    dispatch({ message: "blob", id: 4, read: 0, blob: photo });

    expect(await first).toEqual(photo);
    expect(await second).toBeUndefined();
    expect(posted).toEqual([
      { message: "read-blob", id: 4, read: 0, hash: "a".repeat(64) },
      { message: "read-blob", id: 4, read: 1, hash: "b".repeat(64) },
      { message: "progress", id: 4, progress: { stage: "writing" } },
      { message: "point", id: 4, point: { point: "changing" } },
    ]);
  });

  it("takes for each kind only a handler that answers its outcome (#1989)", () => {
    // Never run: what matters is that these lines don't typecheck.
    const misuse = (): Partial<JobHandlers> => ({
      // @ts-expect-error a compile-css job's answer, from the class catalogue's handler
      "class-catalogue": () => ({ type: "css", css: ".btn{}", bodyClass: "" }),
      // @ts-expect-error an export's answer to a preview
      preview: async () => ({ type: "cancelled" }),
      // @ts-expect-error an item's HTML for a thumbnail
      thumbnail: async () => ({ type: "item-html", html: null }),
    });

    expect(misuse).toBeTypeOf("function");
  });
});
