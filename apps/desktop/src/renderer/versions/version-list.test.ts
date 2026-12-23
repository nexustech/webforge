import { describe, expect, it, vi } from "vitest";
import type { ListVersionsResult } from "../../shared/ipc/versions.js";
import { createVersionList } from "./version-list.js";

vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

const ok = (bytes: number): ListVersionsResult => ({ status: "ok", versions: [], bytes });

describe("the open site's versions, as the panel shows them (4.6)", () => {
  it("is loading until main lists them, then shows them", async () => {
    const list = createVersionList(async () => ok(10));
    expect(list.state.getState()).toEqual({ status: "loading" });

    await list.refresh();

    expect(list.state.getState()).toEqual({ status: "ready", value: { versions: [], bytes: 10 } });
  });

  it("shows the newest listing, never one that comes back after it", async () => {
    let answerFirst: (result: ListVersionsResult) => void = () => undefined;
    const answers = [
      new Promise<ListVersionsResult>((resolve) => {
        answerFirst = resolve;
      }),
      Promise.resolve(ok(2)),
    ];
    const list = createVersionList(() => answers.shift() ?? Promise.resolve(ok(0)));

    const first = list.refresh();
    await list.refresh();
    answerFirst(ok(1));
    await first;

    expect(list.state.getState()).toMatchObject({ value: { bytes: 2 } });
  });

  it("keeps the newest listing when an older one fails after it (#2499)", async () => {
    let failFirst: (error: Error) => void = () => undefined;
    const answers = [
      new Promise<ListVersionsResult>((_, reject) => {
        failFirst = reject;
      }),
      Promise.resolve(ok(2)),
    ];
    const list = createVersionList(() => answers.shift() ?? Promise.resolve(ok(0)));

    const first = list.refresh();
    await list.refresh();
    failFirst(new Error("main went away"));
    await first;

    expect(list.state.getState()).toMatchObject({ status: "ready", value: { bytes: 2 } });
  });

  it("suggests Clean up while main says it's worth it, until dismissed for this opening (#2247)", async () => {
    const list = createVersionList(async () => ({ ...ok(10), cleanUpFrees: 9_000_000 }));
    await list.refresh();
    expect(list.state.getState()).toMatchObject({ value: { cleanUpFrees: 9_000_000 } });

    list.dismissCleanUp();
    expect(list.state.getState()).toEqual({ status: "ready", value: { versions: [], bytes: 10 } });
    // Listed again, as each time the panel shows: still not suggested this opening.
    await list.refresh();
    expect(list.state.getState()).not.toHaveProperty("value.cleanUpFrees");
  });

  it("says it failed when main can't list them, or the call fails", async () => {
    const refused = createVersionList(async () => ({ status: "failed", reason: "unknown" }));
    await refused.refresh();
    expect(refused.state.getState()).toEqual({ status: "failed" });

    const thrown = createVersionList(() => Promise.reject(new Error("gone")));
    await thrown.refresh();
    expect(thrown.state.getState()).toEqual({ status: "failed" });
  });
});
