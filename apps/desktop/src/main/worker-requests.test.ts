import { DEFAULT_THEME } from "@webforge/model";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ClassCatalogueOutcome, ThumbnailOutcome } from "../shared/export-worker-protocol.js";
import type { WorkerProcess } from "./worker-process.js";
import { createWorkerRequests } from "./worker-requests.js";

/** A worker that answers each job with the outcome `answer` makes, as the real one would. */
function answeringWorker(answer: (job: unknown) => unknown): WorkerProcess {
  const listeners: ((message: unknown) => void)[] = [];
  return {
    postMessage: (message) => {
      const { id, job } = message as { id: number; job: unknown };
      queueMicrotask(() => {
        for (const listener of listeners)
          listener({ message: "outcome", id, outcome: answer(job) });
      });
    },
    on: ((event: string, listener: (message: unknown) => void) => {
      if (event === "message") listeners.push(listener);
    }) as WorkerProcess["on"],
    kill: () => true,
  };
}

describe("createWorkerRequests", () => {
  it("sends a job, and gives the worker's answer to it", async () => {
    const request = createWorkerRequests<"thumbnail">(
      () => answeringWorker(() => ({ type: "thumbnail", data: new Uint8Array([7]) })),
      1_000,
    );

    await expect(
      request({ type: "thumbnail", mimeType: "image/png", data: new Uint8Array([1]) }),
    ).resolves.toEqual({ type: "thumbnail", data: new Uint8Array([7]) });
  });

  it("takes only the jobs its worker takes: any other fails to compile (R13c)", () => {
    // Never run: what matters is that these lines don't typecheck.
    const misuse = (request: ReturnType<typeof createWorkerRequests<"thumbnail">>) => {
      // @ts-expect-error a job of another kind than this worker's
      void request({ type: "compile-css", css: "" });
      // @ts-expect-error another kind's job, whole and valid: still not this worker's (#1989)
      void request({ type: "class-catalogue", theme: DEFAULT_THEME });
      // @ts-expect-error a thumbnail job without its bytes
      void request({ type: "thumbnail", mimeType: "image/png" });
      // @ts-expect-error a field the job doesn't have
      void request({ type: "thumbnail", mimeType: "image/png", data: new Uint8Array(), size: 1 });
      // @ts-expect-error an id: the channel gives each job its own
      void request({ type: "thumbnail", mimeType: "image/png", data: new Uint8Array(), id: 3 });
    };

    expect(misuse).toBeTypeOf("function");
  });

  it("types each answer as its own job's outcome (#1989)", () => {
    // Never run: what matters is how these calls are typed.
    const typed = (
      request: ReturnType<typeof createWorkerRequests<"thumbnail" | "class-catalogue">>,
    ) => {
      const image = { type: "thumbnail", mimeType: "image/png", data: new Uint8Array() } as const;
      expectTypeOf(request(image)).resolves.toEqualTypeOf<ThumbnailOutcome | null>();
      expectTypeOf(
        request({ type: "class-catalogue", theme: DEFAULT_THEME }),
      ).resolves.toEqualTypeOf<ClassCatalogueOutcome | null>();
    };

    expect(typed).toBeTypeOf("function");
  });
});
