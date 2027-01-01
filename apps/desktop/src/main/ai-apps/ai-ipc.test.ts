import { DEFAULT_REQUEST_TIMEOUT_MSEC } from "@modelcontextprotocol/sdk/shared/protocol.js";
import { type MessageKey, t } from "@webforge/i18n";
import { SHORT_AI_WAITS } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AiRequest, ANSWER_WITHIN_MS, aiInternalChannels } from "../../shared/ipc/ai.js";
import { PREVIEW_OPEN_WAIT_MS } from "../../shared/ipc/preview.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { IPC_FAILED } from "../ipc.js";
import {
  type AiWindow,
  aiFeature,
  COMMAND_TIMEOUT_MS,
  commandTimeoutMs,
  exposeForE2eTests,
} from "./ai-ipc.js";

/**
 * The bridge, its window's sent messages, and its calls, registered as the app registers them
 * (#1981): typed from the app's page, with `invokeRaw` and `invokeFrom` for the refusals.
 */
function bridge(options: { window?: AiWindow | undefined; ownLimits?: true } = {}) {
  const fake = fakeIpc();
  const sent: unknown[][] = [];
  const crashed = { value: false };
  const window: AiWindow = {
    webContents: {
      send: (...args) => sent.push(args),
      isCrashed: () => crashed.value,
    },
  };
  // The opening of the site that is open now.
  const open = { sessionId: SESSION as string | undefined };
  const codeSent = vi.fn();
  const ai = aiFeature({
    codeSent,
    window: () => ("window" in options ? options.window : window),
    site: {
      staleReason: (sessionId) =>
        open.sessionId === undefined
          ? "no-site"
          : sessionId === open.sessionId
            ? undefined
            : "stale-session",
    },
    timeouts: options.ownLimits
      ? {}
      : {
          queryMs: 1_000,
          commandMs: 2_000,
          answerWithinMs: ANSWER_WITHIN_MS,
          keepMs: 30 * 60_000,
        },
  });
  ai.register(fake.ipc, trustedSender);
  const { invoke, invokeRaw, invokeFrom } = fake;
  // The window's page, as its group passes it on (#2682): which loads count is `watchPage`'s.
  const load = () => ai.pageLoading();
  const gone = () => ai.pageGone();
  return { ai, sent, codeSent, crashed, invoke, invokeRaw, invokeFrom, open, load, gone };
}

/** The opening of the site the window was loaded for. */
const SESSION = "11111111-1111-4111-8111-111111111111";

/** A person's phone number, as a command carries what they told the assistant (#3075). */
const TOLD_PHONE = "phone:01134960071";

const outline: AiRequest = { kind: "query", name: "outline", input: {} };
const addHero: AiRequest = {
  kind: "command",
  name: "addNode",
  input: { type: "Hero" },
  app: "Claude",
};

/** A paired app (5.35), by its id, and its command, which names it. */
const CLAUDE = "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e";
const plan: AiRequest = {
  kind: "command",
  name: "plan",
  input: { title: "Build out the five pages", commands: [] },
  app: "Claude",
  appId: CLAUDE,
};

afterEach(() => {
  vi.useRealTimers();
});

/**
 * An answer the bridge gives itself, worded by `key`: each names the app as it's called (#1004), so
 * a renamed app's answers carry its new name.
 */
function said(status: string, key: MessageKey) {
  const message = t(key);
  expect(message).toContain(t("app.name"));
  expect(message).not.toContain("{appName}");
  return { status, message };
}

describe("aiFeature", () => {
  it("forwards a request to the window and resolves with its answer", async () => {
    const { ai, sent, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const answer = ai.ask(addHero);
    expect(sent).toEqual([["ai:request", 1, addHero]]);
    await invoke(aiInternalChannels.answer, 1, {
      status: "done",
      label: "AI (Claude): Added Hero",
      id: "n1",
    });
    expect(await answer).toEqual({ status: "done", label: "AI (Claude): Added Hero", id: "n1" });

    const second = ai.ask(outline);
    await invoke(aiInternalChannels.answer, 2, { status: "done", data: { name: "Rosa's" } });
    // An answer to a request no one waits for any more changes nothing.
    await invoke(aiInternalChannels.answer, 1, { status: "busy", message: "late" });
    expect(await second).toEqual({ status: "done", data: { name: "Rosa's" } });
  });

  it("tells of the code an AI sends the window for a component, and of nothing else (#2170)", async () => {
    const { ai, codeSent, invoke } = bridge();
    const writes = (name: string, input: Record<string, unknown>): AiRequest => ({
      kind: "command",
      name,
      input,
      app: "Claude",
    });
    // Nothing is sent before the window listens.
    await ai.ask(writes("createComponent", { source: "early" }));
    await invoke(aiInternalChannels.listening, SESSION, true);
    const requests = [
      writes("createComponent", { source: "new" }),
      writes("changeComponent", { component: "x", source: "changed" }),
      writes("createComponent", { source: 1 }),
      writes("addSection", { source: "not code" }),
    ];
    for (const [at, request] of requests.entries()) {
      const answer = ai.ask(request);
      await invoke(aiInternalChannels.answer, at + 1, { status: "busy", message: "a" });
      await answer;
    }
    expect(codeSent.mock.calls).toEqual([["new"], ["changed"]]);
  });

  it("cancels an app's commands waiting for the window, by its id and only its (6.9b)", async () => {
    const { ai, sent, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const assistant = ai.ask({ ...addHero, app: "Assistant" }, "assistant");
    // A paired app's question stays, whatever its name: only the id counts (#1050's review).
    const claude = ai.ask(addHero, "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e");
    ai.ask(outline, "assistant");
    sent.length = 0;
    ai.cancel("assistant");
    expect(sent).toEqual([["ai:cancel", 1]]);
    // It still answers, as the window declines it.
    await invoke(aiInternalChannels.answer, 1, { status: "declined", message: "Stopped." });
    expect(await assistant).toEqual({ status: "declined", message: "Stopped." });
    sent.length = 0;
    ai.cancel("assistant");
    expect(sent).toEqual([]);
    await invoke(aiInternalChannels.answer, 2, {
      status: "done",
      label: "AI (Claude): Added Hero",
    });
    expect((await claude).status).toBe("done");
  });

  it("says no site is open until the renderer listens, and after it stops or crashes", async () => {
    const { ai, sent, crashed, invoke } = bridge();
    expect(await ai.ask(outline)).toEqual(said("not-found", "aiApps.answer.noSite"));
    await invoke(aiInternalChannels.listening, SESSION, true);
    crashed.value = true;
    expect((await ai.ask(outline)).status).toBe("not-found");
    crashed.value = false;
    await invoke(aiInternalChannels.listening, SESSION, false);
    expect((await ai.ask(outline)).status).toBe("not-found");
    expect(sent).toEqual([]);

    const closed = bridge({ window: undefined });
    await closed.invoke(aiInternalChannels.listening, SESSION, true);
    expect((await closed.ai.ask(outline)).status).toBe("not-found");
  });

  it("settles waiting requests as not-found at once when the window reloads, and sends no more (#663)", async () => {
    const { ai, sent, invoke, load } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const query = ai.ask(outline);
    const command = ai.ask(addHero);
    expect(sent).toHaveLength(2);

    load();
    expect(await query).toEqual(said("not-found", "aiApps.answer.reloaded"));
    expect(await command).toEqual(said("not-found", "aiApps.answer.reloaded"));
    // Its answers, if they come, change nothing; and nothing more is sent until it listens again.
    await invoke(aiInternalChannels.answer, 1, { status: "done", data: {} });
    expect((await ai.ask(outline)).status).toBe("not-found");
    expect(sent).toHaveLength(2);
    await invoke(aiInternalChannels.listening, SESSION, true);
    void ai.ask(outline);
    expect(sent).toHaveLength(3);
  });

  it("sends nothing for an opening of the site a hand-off has replaced (#663)", async () => {
    const { ai, sent, invoke, open } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    open.sessionId = "22222222-2222-4222-8222-222222222222";
    expect((await ai.ask(addHero)).status).toBe("not-found");
    open.sessionId = undefined;
    expect((await ai.ask(addHero)).status).toBe("not-found");
    expect(sent).toEqual([]);
  });

  it("stops listening only for the opening that listens", async () => {
    const { ai, sent, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    await invoke(aiInternalChannels.listening, "22222222-2222-4222-8222-222222222222", false);
    void ai.ask(outline);
    expect(sent).toHaveLength(1);
  });

  it("lets a command wait for the person however long it takes, once the window is asking (5.34)", async () => {
    vi.useFakeTimers();
    const { ai, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    let settled = false;
    const command = ai.ask(addHero).finally(() => {
      settled = true;
    });
    await invoke(aiInternalChannels.asking, 1);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(settled).toBe(false);
    await invoke(aiInternalChannels.answer, 1, {
      status: "done",
      label: "AI (Claude): Added Hero",
    });
    expect((await command).status).toBe("done");
    // One no longer waiting changes nothing.
    await invoke(aiInternalChannels.asking, 1);
  });

  it("ends a request still waiting once its site closes or its window goes, as no decline (5.34)", async () => {
    const { ai, invoke, gone } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const command = ai.ask(addHero);
    await invoke(aiInternalChannels.asking, 1);
    await invoke(aiInternalChannels.listening, SESSION, false);
    expect(await command).toEqual(said("not-found", "aiApps.answer.siteClosed"));

    await invoke(aiInternalChannels.listening, SESSION, true);
    const another = ai.ask(addHero);
    await invoke(aiInternalChannels.asking, 2);
    gone();
    expect(await another).toEqual(said("not-found", "aiApps.answer.siteClosed"));
    // Gone, it listens no more.
    expect((await ai.ask(outline)).status).toBe("not-found");
  });

  it("tells a paired app its change waits by id before its call gives up, and the outcome later (#1364)", async () => {
    vi.useFakeTimers();
    const { ai, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const late = vi.fn();
    const command = ai.ask(plan, CLAUDE, late);
    await invoke(aiInternalChannels.asking, 1);
    await vi.advanceTimersByTimeAsync(44_999);
    await invoke(aiInternalChannels.answer, 99, { status: "done", data: {} });
    // Before an MCP client's 60 s, it's told the change's id, and the question stays.
    await vi.advanceTimersByTimeAsync(1);
    const waiting = {
      status: "waiting",
      data: { changeId: 1 },
      message: t("aiApps.answer.waiting"),
    };
    expect(await command).toEqual(waiting);
    expect(waiting.message).toContain(t("app.name"));
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(waiting);
    // The app's call would have timed out long before the person answers.
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(waiting);

    const made = {
      status: "done",
      label: "AI (Claude): Changed “Prices”",
      // What a component's next change needs comes with a late answer too (#3203).
      codeVersion: "1x2y3z",
    } as const;
    expect(late).not.toHaveBeenCalled();
    await invoke(aiInternalChannels.answer, 1, made);
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(made);
    // The app's limits hear the person's answer too.
    expect(late).toHaveBeenCalledExactlyOnceWith(made);
    // Read as often as the app asks, by that app alone, for half an hour.
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(made);
    expect(ai.changeStatus({ changeId: 1 }, "4c1e9e10-0b0c-4f4e-8a6d-3f6b1b2c4d5e")).toEqual(
      said("not-found", "aiApps.answer.noChange"),
    );
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(
      said("not-found", "aiApps.answer.noChange"),
    );
    expect(ai.changeStatus({ changeId: "1" }, CLAUDE).status).toBe("invalid");
  });

  it("never makes a change sent again while the person decides twice (#1364)", async () => {
    const { ai, invoke, sent } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const late = vi.fn();
    const first = ai.ask(plan, CLAUDE, late);
    // Sent again before it's asked: the window may still refuse it, so this one waits its turn.
    expect(await ai.ask(plan, CLAUDE)).toEqual(said("busy", "aiApps.answer.tooMany"));
    await invoke(aiInternalChannels.asking, 1);
    sent.length = 0;

    expect(await ai.ask(plan, CLAUDE)).toEqual({
      ...said("waiting", "aiApps.answer.sentAgain"),
      data: { changeId: 1 },
    });
    // Another change of the app's waits for the person's answer to this one.
    expect(await ai.ask({ ...plan, input: { title: "Other", commands: [] } }, CLAUDE)).toEqual(
      said("busy", "aiApps.answer.anotherWaits"),
    );
    expect(sent).toEqual([]);

    const made = { status: "done", label: "AI (Claude): Build out the five pages" } as const;
    await invoke(aiInternalChannels.answer, 1, made);
    // The first call still open hears it, once, and so does changeStatus.
    expect(await first).toEqual(made);
    expect(late).not.toHaveBeenCalled();
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(made);
    // Once answered, the same change may be sent again: it's a new one.
    void ai.ask(plan, CLAUDE);
    expect(sent).toEqual([["ai:request", 2, plan]]);
  });

  it("keeps the question once the app has its id, until the site closes (#1364)", async () => {
    vi.useFakeTimers();
    const { ai, invoke, sent } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const command = ai.ask(plan, CLAUDE);
    await invoke(aiInternalChannels.asking, 1);
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);
    expect((await command).status).toBe("waiting");
    sent.length = 0;
    // The app's connection closing gives up on nothing: it has the change's id.
    ai.cancel(CLAUDE);
    expect(sent).toEqual([]);

    await invoke(aiInternalChannels.listening, SESSION, false);
    expect(ai.changeStatus({ changeId: 1 }, CLAUDE)).toEqual(
      said("not-found", "aiApps.answer.siteClosed"),
    );
  });

  it("answers no waiting for a question asked for the assistant, which waits in its panel", async () => {
    vi.useFakeTimers();
    const { ai, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    let settled = false;
    void ai.ask({ ...addHero, app: "Assistant" }, "assistant").finally(() => {
      settled = true;
    });
    await invoke(aiInternalChannels.asking, 1);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(settled).toBe(false);
  });

  it("gives up on a query sooner than on a command, which may wait for the person (D7)", async () => {
    vi.useFakeTimers();
    const { ai, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const query = ai.ask(outline);
    const command = ai.ask(addHero);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await query).toEqual(said("busy", "aiApps.answer.noAnswer"));
    await invoke(aiInternalChannels.answer, 2, { status: "declined", message: "No" });
    expect((await command).status).toBe("declined");

    const slow = ai.ask(addHero);
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await slow).status).toBe("busy");
  });

  it("waits on openPreview as long as the preview may take to open, past a query's time (#1255)", async () => {
    vi.useFakeTimers();
    const { ai, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const opening = ai.ask({ kind: "query", name: "openPreview", input: {} });
    // The person answers the question about code to trust, and the first build finishes.
    await vi.advanceTimersByTimeAsync(PREVIEW_OPEN_WAIT_MS);
    const address = "http://127.0.0.1:54321/0123456789abcdef/index.html";
    await invoke(aiInternalChannels.answer, 1, { status: "done", data: { opened: true, address } });
    expect(await opening).toEqual({ status: "done", data: { opened: true, address } });

    // Still answered for, a while after the preview gives up.
    const never = ai.ask({ kind: "query", name: "openPreview", input: {} });
    await vi.advanceTimersByTimeAsync(PREVIEW_OPEN_WAIT_MS + 5_000);
    expect(await never).toEqual(said("busy", "aiApps.answer.noAnswer"));
  });

  it("is on main's globals only in an unpackaged app the E2E tests launch", () => {
    const { ai } = bridge();
    const exposed = () => "webforgeAi" in globalThis;
    try {
      exposeForE2eTests(ai, true, { WEBFORGE_E2E_AI: "1" });
      expect(exposed()).toBe(false);
      exposeForE2eTests(ai, false, {});
      expect(exposed()).toBe(false);
      exposeForE2eTests(ai, false, { WEBFORGE_E2E_AI: "1" });
      expect(exposed()).toBe(true);
    } finally {
      Reflect.deleteProperty(globalThis, "webforgeAi");
    }
  });

  it("refuses a renderer it does not trust, and answers outside the contract", async () => {
    const { invokeFrom, invokeRaw } = bridge();
    await expect(
      invokeFrom("https://elsewhere.example/", aiInternalChannels.listening, SESSION, true),
    ).rejects.toThrow(IPC_FAILED);
    // A request the contract refuses, sent as it is.
    await expect(invokeRaw(aiInternalChannels.answer, 1, { status: "maybe" })).rejects.toThrow(
      IPC_FAILED,
    );
  });

  it("lets one command per app and a few queries wait, answering the rest busy at once (S21)", async () => {
    const { ai, sent, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const first = ai.ask(addHero);
    // The same app's next command waits for the first; another app's goes.
    expect(await ai.ask(addHero)).toEqual(said("busy", "aiApps.answer.tooMany"));
    void ai.ask({ ...addHero, app: "Copilot" });
    const queries = [0, 1, 2, 3].map(() => ai.ask(outline));
    expect(await ai.ask(outline)).toMatchObject({ status: "busy" });
    expect(sent).toHaveLength(6);

    // Once answered, its place is free again.
    await invoke(aiInternalChannels.answer, 1, {
      status: "done",
      label: "AI (Claude): Added Hero",
    });
    await first;
    void ai.ask(addHero);
    await invoke(aiInternalChannels.answer, 3, { status: "done", data: {} });
    await queries[0];
    void ai.ask(outline);
    expect(sent).toHaveLength(8);
  });
});

describe("the limits an AI app's request meets (#1252, #3084)", () => {
  const launched = (value: string | undefined) => ({ WEBFORGE_E2E_AI_COMMAND_WAIT: value });

  it("come in the same order in the app and in the E2E test that waits them out", () => {
    // The window says it's still waiting, before the client gives up, before main does.
    const { clientMs, commandMs, chosenMs } = SHORT_AI_WAITS;
    for (const waits of [
      [ANSWER_WITHIN_MS, DEFAULT_REQUEST_TIMEOUT_MSEC, COMMAND_TIMEOUT_MS],
      [ANSWER_WITHIN_MS, clientMs, commandMs, chosenMs],
    ]) {
      expect(waits).toEqual(waits.toSorted((a, b) => a - b));
      expect(new Set(waits).size).toBe(waits.length);
    }
    expect(commandTimeoutMs(false, launched(String(commandMs)))).toBe(commandMs);
  });

  it("are the app's own in the installed app, and for a wait that would change the order", () => {
    expect(commandTimeoutMs(true, launched(String(SHORT_AI_WAITS.commandMs)))).toBe(75_000);
    for (const value of [undefined, "", "soon", "0", String(ANSWER_WITHIN_MS), "75001"]) {
      expect(commandTimeoutMs(false, launched(value))).toBe(75_000);
    }
  });
});

describe("a command the window never answers (#3084)", () => {
  it("waits the app's own limit, not a second less", async () => {
    vi.useFakeTimers();
    const { ai, invoke } = bridge({ ownLimits: true });
    await invoke(aiInternalChannels.listening, SESSION, true);
    const answered = vi.fn();
    void ai.ask(addHero).then(answered);
    await vi.advanceTimersByTimeAsync(COMMAND_TIMEOUT_MS - 1);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toHaveBeenCalledWith(expect.objectContaining({ status: "busy" }));
  });
});

describe("what the person told the assistant, in a command (#3075)", () => {
  it("reaches the window as it is, and is never said in why a request was refused", async () => {
    const { ai, sent, invoke } = bridge();
    await invoke(aiInternalChannels.listening, SESSION, true);
    const command = { ...addHero, app: "Assistant" };
    void ai.ask({ ...command, told: [TOLD_PHONE] }, "assistant");
    expect(sent[0]?.at(-1)).toMatchObject({ told: [TOLD_PHONE] });
    // Too long a detail, too many of them, and one that isn't text.
    for (const told of [
      [TOLD_PHONE, `${TOLD_PHONE}${"0".repeat(400)}`],
      Array.from({ length: 2001 }, () => TOLD_PHONE),
      [{ key: TOLD_PHONE }],
      TOLD_PHONE,
    ]) {
      const refused = await ai.ask({ ...command, told }, "assistant");
      expect(refused.status).toBe("invalid");
      expect(JSON.stringify(refused)).toContain("told");
      expect(JSON.stringify(refused)).not.toContain("1134960071");
    }
    expect(sent).toHaveLength(1);
  });
});
