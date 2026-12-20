// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftRequest, DraftResult } from "../../shared/ipc/assistant.js";
import { type DraftApi, useDraft } from "./use-draft.js";

afterEach(cleanup);

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const REWRITE: DraftRequest = { kind: "rewrite", how: "shorter", text: "We bake every day." };

/** A draft hook on calls whose drafts answer only when a test says, and what it was asked. */
function setUp() {
  const answers: ((result: DraftResult) => void)[] = [];
  const api: DraftApi = {
    status: vi.fn(() => new Promise<never>(() => undefined)),
    onEvent: vi.fn(() => () => undefined),
    siteConsent: vi.fn(async () => ({ asked: true, allowed: true })),
    setSiteConsent: vi.fn(async () => null),
    draft: vi.fn(
      () =>
        new Promise<DraftResult>((resolve) => {
          answers.push(resolve);
        }),
    ),
    cancelDraft: vi.fn(async () => null),
  };
  // No status yet: the draft is asked for at once, with no site question first.
  const hook = renderHook(() => useDraft(api, SESSION, "Rise Bakery", null));
  /** The id main was given for the `n`th draft. */
  const idOf = (n: number) => vi.mocked(api.draft).mock.calls[n]?.[2];
  return { api, hook, answers, idOf };
}

describe("a draft's Cancel (#2660)", () => {
  it("tells main to stop waiting when its dialog closes mid-draft, naming the draft", async () => {
    const { api, hook, idOf } = setUp();
    await act(() => {
      void hook.result.current.ask(REWRITE);
    });
    expect(api.draft).toHaveBeenCalledWith(SESSION, REWRITE, expect.any(String));
    act(() => hook.result.current.close());
    await vi.waitFor(() => expect(api.cancelDraft).toHaveBeenCalledWith(SESSION, idOf(0)));
    // Closed twice, or the host gone after: told once.
    act(() => hook.result.current.close());
    hook.unmount();
    await Promise.resolve();
    expect(api.cancelDraft).toHaveBeenCalledTimes(1);
  });

  it("cancels nothing once the draft has answered", async () => {
    const { api, hook, answers } = setUp();
    await act(() => {
      void hook.result.current.ask(REWRITE);
    });
    await act(async () => answers[0]?.({ status: "ok", texts: ["Baked daily."], costUsd: 0 }));
    expect(hook.result.current.state).toEqual({ step: "draft", texts: ["Baked daily."] });
    act(() => hook.result.current.close());
    hook.unmount();
    await Promise.resolve();
    expect(api.cancelDraft).not.toHaveBeenCalled();
  });

  it("tells main when its host goes mid-draft, with no Cancel", async () => {
    const { api, hook, idOf } = setUp();
    await act(() => {
      void hook.result.current.ask(REWRITE);
    });
    hook.unmount();
    await vi.waitFor(() => expect(api.cancelDraft).toHaveBeenCalledWith(SESSION, idOf(0)));
  });

  it("cancels its earlier draft when it asks for another, each by its own id", async () => {
    const { api, hook, idOf } = setUp();
    await act(() => {
      void hook.result.current.ask(REWRITE);
    });
    await act(() => {
      void hook.result.current.ask({ ...REWRITE, how: "friendlier" });
    });
    expect(api.cancelDraft).toHaveBeenCalledWith(SESSION, idOf(0));
    expect(idOf(1)).not.toBe(idOf(0));
    expect(api.cancelDraft).toHaveBeenCalledTimes(1);
    // The Cancel goes before the next draft, so main has freed the site when that one comes.
    const [cancelled] = vi.mocked(api.cancelDraft).mock.invocationCallOrder;
    const [, second] = vi.mocked(api.draft).mock.invocationCallOrder;
    expect(cancelled).toBeLessThan(second ?? 0);
  });
});
