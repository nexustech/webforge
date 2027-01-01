// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { AssistantStatus, DraftRequest, DraftResult } from "../../shared/ipc/assistant.js";
import { FAKE_STATUS } from "../testing/fake-assistant.js";
import { failureContexts } from "../testing/log-watch.test-helper.js";
import { reachOf } from "./Consent.js";
import { type DraftApi, useDraft } from "./use-draft.js";

afterEach(cleanup);

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const REWRITE: DraftRequest = { kind: "rewrite", how: "shorter", text: "We bake every day." };

/**
 * A draft hook on calls whose drafts answer only when a test says, and what it was asked. With no
 * status, the draft is asked for at once, with no site question first.
 */
function setUp(status: AssistantStatus | null = null) {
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
  const hook = renderHook(() => useDraft(api, SESSION, "Rise Bakery", status));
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

  it("asks for no later part once its host has gone (#3155)", async () => {
    const { api, hook, answers } = setUp();
    const next = vi.fn(() => ({ request: REWRITE }));
    await act(() => {
      void hook.result.current.askFor({ request: REWRITE, next });
    });
    hook.unmount();
    await act(async () => answers[0]?.({ status: "ok", texts: ["Baked daily."], costUsd: 0 }));
    expect(next).not.toHaveBeenCalled();
    expect(api.draft).toHaveBeenCalledTimes(1);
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

type SiteAnswer = Awaited<ReturnType<DraftApi["siteConsent"]>>;

const NOT_ASKED: SiteAnswer = { asked: false, allowed: false };
const ALLOWED: SiteAnswer = { asked: true, allowed: true };

const SAVE_FAILED = new Error("The settings couldn't be saved");

/** A call whose every answer waits for the test: one held promise per call, in call order. */
function held<T>() {
  const calls: PromiseWithResolvers<T>[] = [];
  const call = () => {
    const each = Promise.withResolvers<T>();
    calls.push(each);
    return each.promise;
  };
  return { calls, call };
}

/**
 * A draft hook on a model away from this computer (OpenRouter), so a draft asks this site's
 * question first, with each read of the site's answer, and each save of one, held for the test.
 */
function setUpAway() {
  const { api, hook, answers } = setUp(FAKE_STATUS);
  const reading = held<SiteAnswer>();
  vi.mocked(api.siteConsent).mockImplementation(reading.call);
  const saving = held<null>();
  vi.mocked(api.setSiteConsent).mockImplementation(saving.call);
  const { calls: reads } = reading;
  const { calls: saves } = saving;
  const { logged, stop } = failureContexts();
  onTestFinished(stop);
  /** Asks for a draft, and answers its read of the site with `answer`. */
  const ask = async (answer: SiteAnswer = NOT_ASKED) => {
    await act(async () => {
      void hook.result.current.ask(REWRITE);
    });
    await act(async () => reads.at(-1)?.resolve(answer));
  };
  return { api, hook, answers, reads, saves, logged, ask };
}

const QUESTION = { step: "site", site: "Rise Bakery", reach: reachOf(FAKE_STATUS) };

describe("the answer to this site's question, for the turn it was asked in (#2582)", () => {
  it("shows nothing from a failed save once the dialog was closed and opened again", async () => {
    const { hook, saves, logged, ask } = setUpAway();
    await ask();
    expect(hook.result.current.state).toEqual(QUESTION);
    act(() => hook.result.current.answerSite(true));
    act(() => hook.result.current.close());
    await ask();

    await act(async () => saves[0]?.reject(SAVE_FAILED));
    // The new opening's own question, not a failure it never asked about.
    expect(hook.result.current.state).toEqual(QUESTION);
    expect(logged).toEqual(["assistant.siteConsent"]);
  });

  it("shows nothing from a failed save once the dialog was closed", async () => {
    const { hook, saves, logged, ask } = setUpAway();
    await ask();
    act(() => hook.result.current.answerSite(true));
    act(() => hook.result.current.close());

    await act(async () => saves[0]?.reject(SAVE_FAILED));
    expect(hook.result.current.state).toEqual(QUESTION);
    expect(logged).toEqual(["assistant.siteConsent"]);
  });

  it("still shows a failed save in the opening that asked", async () => {
    const { hook, saves, ask } = setUpAway();
    await ask();
    act(() => hook.result.current.answerSite(true));

    await act(async () => saves[0]?.reject(SAVE_FAILED));
    expect(hook.result.current.state).toEqual({ step: "failed", error: "failed" });
  });

  it("shows no earlier opening's no in the next one", async () => {
    const { hook, saves, ask } = setUpAway();
    await ask();
    act(() => hook.result.current.answerSite(false));
    act(() => hook.result.current.close());
    await ask();

    await act(async () => saves[0]?.resolve(null));
    expect(hook.result.current.state).toEqual(QUESTION);
  });
});

describe("Try Again after the site's answer failed to save (#2738)", () => {
  /** Asks, answers the site's question with `allowed`, and has the save fail. */
  async function failedAnswer(allowed: boolean) {
    const away = setUpAway();
    await away.ask();
    act(() => away.hook.result.current.answerSite(allowed));
    await act(async () => away.saves[0]?.reject(SAVE_FAILED));
    expect(away.hook.result.current.state).toEqual({ step: "failed", error: "failed" });
    return away;
  }

  it.each([
    ["yes", true],
    ["no", false],
  ])(
    "asks this site's question again after a %s that wasn't kept, drafting nothing",
    async (_, allowed) => {
      const { api, hook, reads } = await failedAnswer(allowed);
      act(() => hook.result.current.again());
      expect(hook.result.current.state).toEqual({ step: "writing" });
      expect(reads).toHaveLength(2);

      await act(async () => reads[1]?.resolve(NOT_ASKED));
      expect(hook.result.current.state).toEqual(QUESTION);
      expect(api.draft).not.toHaveBeenCalled();
    },
  );

  it("drafts if main kept the yes after all, without asking twice", async () => {
    const { api, hook, reads } = await failedAnswer(true);
    act(() => hook.result.current.again());

    await act(async () => reads[1]?.resolve(ALLOWED));
    expect(api.draft).toHaveBeenCalledTimes(1);
    expect(hook.result.current.state).toEqual({ step: "writing" });
  });

  it("drafts again after a draft's own failure, the site's yes kept", async () => {
    const { api, hook, answers, reads, ask } = setUpAway();
    await ask(ALLOWED);
    await act(async () => answers[0]?.({ status: "offline" }));
    expect(hook.result.current.state).toMatchObject({ step: "failed", error: "offline" });

    act(() => hook.result.current.again());
    await act(async () => reads[1]?.resolve(ALLOWED));
    expect(api.draft).toHaveBeenCalledTimes(2);
  });

  it("drops Try Again's read of the site once the dialog was closed and opened again", async () => {
    const { api, hook, reads, ask } = await failedAnswer(true);
    act(() => hook.result.current.again());
    act(() => hook.result.current.close());
    await ask();
    expect(reads).toHaveLength(3);

    // Try Again's read answers last, with a yes: the new opening asks its question, and drafts nothing.
    await act(async () => reads[1]?.resolve(ALLOWED));
    expect(hook.result.current.state).toEqual(QUESTION);
    expect(api.draft).not.toHaveBeenCalled();
  });
});

describe("Try Again after a no to this site's question (#3212)", () => {
  const DENIED: SiteAnswer = { asked: true, allowed: false };

  it("asks the question again on the press only, and drafts nothing until a yes", async () => {
    const { api, hook, answers, reads, saves, ask } = setUpAway();
    await ask(DENIED);
    // Asked for, not pressed: the site's no is kept.
    expect(hook.result.current.state).toEqual({ step: "denied" });

    act(() => hook.result.current.again());
    await act(async () => reads[1]?.resolve(DENIED));
    expect(hook.result.current.state).toEqual(QUESTION);
    expect(api.draft).not.toHaveBeenCalled();

    act(() => hook.result.current.answerSite(true));
    await act(async () => saves[0]?.resolve(null));
    await act(async () => reads[2]?.resolve(ALLOWED));
    expect(api.draft).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]?.({ status: "ok", texts: ["Baked daily."], costUsd: 0 }));
    expect(hook.result.current.state).toEqual({ step: "draft", texts: ["Baked daily."] });
  });

  it("says no again after a second no, drafting nothing", async () => {
    const { api, hook, reads, saves, ask } = setUpAway();
    await ask(DENIED);
    act(() => hook.result.current.again());
    await act(async () => reads[1]?.resolve(DENIED));
    act(() => hook.result.current.answerSite(false));
    await act(async () => saves[0]?.resolve(null));
    expect(hook.result.current.state).toEqual({ step: "denied" });
    expect(api.draft).not.toHaveBeenCalled();
  });

  it("asks it too when main says first that requests leave this computer now", async () => {
    // The change to a provider away from this computer was never heard here: main refuses the draft.
    const { api, hook, answers } = setUp();
    vi.mocked(api.siteConsent).mockResolvedValue(DENIED);
    vi.mocked(api.status).mockResolvedValue({ ...FAKE_STATUS, enabled: true });
    await act(async () => {
      void hook.result.current.ask(REWRITE);
    });
    await act(async () => answers[0]?.({ status: "consent-needed" }));
    expect(hook.result.current.state).toEqual({ step: "denied" });

    act(() => hook.result.current.again());
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]?.({ status: "consent-needed" }));
    expect(hook.result.current.state).toEqual(QUESTION);
  });
});
