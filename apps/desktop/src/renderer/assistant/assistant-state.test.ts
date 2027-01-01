import { describe, expect, it, vi } from "vitest";
import type { AssistantApi } from "../../shared/ipc/assistant.js";
import { createFakeAssistant, earlierTurn, FAKE_STATUS } from "../testing/fake-assistant.js";
import {
  type AssistantPanelModel,
  createAssistantPanel,
  questionWaiting,
} from "./assistant-state.js";

/** Lets the fake's events, sent a tick apart, all arrive. */
const settle = () => vi.waitFor(() => undefined).then(() => new Promise((r) => setTimeout(r, 20)));

/** The panel's state, telling main what's selected as it's given. */
const panelOn = (api: AssistantApi, session: string) =>
  createAssistantPanel(api, session, (selected) => selected);

const REPLY = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const MONTH = { spentUsd: 0.1, limitUsd: 5 };

describe("the assistant panel's state (6.9c, ADR 0026 §7)", () => {
  it("loads the status, the site's consent and its conversation, then streams a reply in", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    expect(panel.state.getState().site).toEqual({ asked: true, allowed: true });

    await panel.send("Say we open on Saturdays", { pageId: "home" });
    expect(panel.state.getState().replying).toBeDefined();
    await vi.waitFor(() => expect(panel.state.getState().replying).toBeUndefined());

    const [turn] = panel.state.getState().turns;
    expect(turn?.message).toBe("Say we open on Saturdays");
    expect(turn?.state).toBe("done");
    expect(turn?.reply).toMatch(/open on Saturdays/);
    expect(turn?.steps.map((step) => step.entryId)).toEqual(["fake-entry-1"]);
    expect(turn?.tools).toEqual([
      expect.objectContaining({ callId: "call-1", state: "done", step: expect.anything() }),
    ]);
    expect(turn?.costUsd).toBe(0.12);
    expect(panel.state.getState().status?.month.spentUsd).toBe(0.12);
    panel.dispose();
  });

  it("follows only this site's replies, and the app's status and limit whichever site", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());

    api.emit({ session: "site-2", type: "reply-started", replyId: "other", model: "m" });
    api.emit({ session: "site-2", type: "text", replyId: "other", delta: "not here" });
    api.emit({ type: "limit", level: "reached", month: { spentUsd: 5.1, limitUsd: 5 } });

    expect(panel.state.getState().turns).toEqual([]);
    expect(panel.state.getState().status?.month).toMatchObject({ spentUsd: 5.1, reached: true });
    api.emit({ type: "status", status: { ...FAKE_STATUS, enabled: false } });
    expect(panel.state.getState().status?.enabled).toBe(false);
    panel.dispose();
  });

  it("says why a message wasn't sent, and sends nothing while a reply is under way", async () => {
    const refusing = createFakeAssistant({ delayMs: 0, reply: { refuse: "consent-needed" } });
    const panel = panelOn(refusing, "site-1");
    await panel.send("Hello", {});
    expect(panel.state.getState()).toMatchObject({ refused: "consent-needed", turns: [] });
    panel.dispose();

    const api = createFakeAssistant({ delayMs: 5 });
    const send = vi.spyOn(api, "send");
    const busy = panelOn(api, "site-1");
    await busy.send("First", {});
    await busy.send("Second", {});
    expect(send).toHaveBeenCalledOnce();
    await busy.stop();
    await vi.waitFor(() => expect(busy.state.getState().turns[0]?.stop).toBe("stopped"));
    busy.dispose();
  });

  it("keeps the safety version, ends a failed reply, and forgets the conversation when asked", async () => {
    const api = createFakeAssistant({
      delayMs: 0,
      reply: {
        text: "Working",
        steps: [{ entryId: "e1", label: "AI (Assistant): Edited Hero text" }],
        safetyVersion: { versionId: "v1", label: "Before the assistant's changes" },
        fail: "offline",
      },
    });
    const panel = panelOn(api, "site-1");
    await panel.send("Hi", {});
    await vi.waitFor(() => expect(panel.state.getState().turns[0]?.state).toBe("failed"));
    await settle();

    expect(panel.state.getState()).toMatchObject({ safetyVersionId: "v1", replying: undefined });
    expect(panel.state.getState().turns[0]).toMatchObject({ error: "offline" });
    await panel.newConversation();
    expect(panel.state.getState()).toMatchObject({ turns: [], safetyVersionId: undefined });
    panel.dispose();
  });

  it("finds the safety version in a conversation it loads, and opens only a reply's own links", async () => {
    const api = createFakeAssistant({
      delayMs: 0,
      reply: {
        text: "See [our hours](https://bakery.example/hours).",
        steps: [{ entryId: "e1", label: "AI (Assistant): Edited Hero text" }],
        safetyVersion: { versionId: "v1", label: "Before the assistant's changes" },
      },
    });
    const sent = await api.send("site-1", "Hi", {});
    await settle();
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().safetyVersionId).toBe("v1"));
    const replyId = sent.status === "sending" ? sent.replyId : "";

    expect(await panel.openLink(replyId, "https://bakery.example/hours")).toBe("opened");
    expect(await panel.openLink(replyId, "https://evil.example/")).toBe("refused");
    vi.spyOn(api, "openLink").mockRejectedValueOnce(new Error("gone"));
    const again = panelOn(api, "site-1");
    expect(await again.openLink(replyId, "https://bakery.example/hours")).toBe("failed");
    panel.dispose();
    again.dispose();
  });

  it("ends a reply it opened on part way with all its words (#993 review)", async () => {
    const api = createFakeAssistant({ delayMs: 5, reply: { text: "one two three four five six" } });
    await api.send("site-1", "Hi", {});
    await new Promise((resolve) => setTimeout(resolve, 12));
    // Opened part way through: main's copy is taken, then words stream before the panel has it.
    const slow = {
      ...api,
      conversation: async (session: string) => {
        const copy = await api.conversation(session);
        await new Promise((resolve) => setTimeout(resolve, 15));
        return copy;
      },
    };
    const panel = panelOn(slow, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().turns[0]?.state).toBe("done"));
    await vi.waitFor(() =>
      expect(panel.state.getState().turns[0]?.reply).toBe("one two three four five six"),
    );
    panel.dispose();
  });

  it("says a message main couldn't take failed, and logs nothing of it unhandled", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const panel = panelOn({ ...api, send: () => Promise.reject(new Error("IPC")) }, "site-1");
    await panel.send("Hi", {});

    expect(panel.state.getState()).toMatchObject({
      refused: "failed",
      turns: [],
      replying: undefined,
    });
    panel.dispose();
  });

  it("records this site's answer", async () => {
    const api = createFakeAssistant({ siteConsent: { asked: false, allowed: false } });
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() =>
      expect(panel.state.getState().site).toEqual({ asked: false, allowed: false }),
    );

    await panel.answerSite(true);
    expect(panel.state.getState().site).toEqual({ asked: true, allowed: true });
    expect(await api.siteConsent("site-1")).toEqual({ asked: true, allowed: true });
    panel.dispose();
  });

  it.each([true, false])(
    "keeps where requests went when this site's answer (%s) couldn't be kept, until it is (#2749)",
    async (allowed) => {
      const api = createFakeAssistant({ siteConsent: { asked: false, allowed: false } });
      const panel = panelOn(api, "site-1");
      await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
      const keep = vi.spyOn(api, "setSiteConsent").mockRejectedValueOnce(new Error("disk"));

      await panel.answerSite(allowed);
      expect(panel.state.getState()).toMatchObject({
        site: { asked: false, allowed: false },
        // The question it was: through OpenRouter, to the model's maker.
        siteFailed: { kind: "openrouter", maker: "Example AI" },
      });

      const answering = panel.answerSite(allowed);
      // Asked again: not said while main has it.
      expect(panel.state.getState().siteFailed).toBeUndefined();
      await answering;
      expect(keep).toHaveBeenCalledTimes(2);
      expect(panel.state.getState()).toMatchObject({
        site: { asked: true, allowed },
        siteFailed: undefined,
      });
      panel.dispose();
    },
  );

  /** A panel whose `setSiteConsent` answers when the test says, one call at a time. */
  const answeredLater = async () => {
    const api = createFakeAssistant({ siteConsent: { asked: false, allowed: false } });
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    const answers: { keep: () => void; fail: () => void }[] = [];
    vi.spyOn(api, "setSiteConsent").mockImplementation(
      () =>
        new Promise<null>((resolve, reject) => {
          answers.push({ keep: () => resolve(null), fail: () => reject(new Error("disk")) });
        }),
    );
    return { api, panel, answers };
  };

  it("doesn't say an earlier answer's failure once a later one is kept (#2749)", async () => {
    const { panel, answers } = await answeredLater();
    const first = panel.answerSite(true);
    const second = panel.answerSite(false);
    answers[1]?.keep();
    await second;
    answers[0]?.fail();
    await first;
    expect(panel.state.getState()).toMatchObject({
      site: { asked: true, allowed: false },
      siteFailed: undefined,
    });
    panel.dispose();
  });

  it("says a failure against the question as it was answered (#2749)", async () => {
    const { api, panel, answers } = await answeredLater();
    const answering = panel.answerSite(true);
    // Requests go to a model on this computer while main is still answering.
    const ollama = {
      kind: "ollama",
      baseUrl: "http://localhost:11434/v1",
      onLocalNetwork: true,
    } as const;
    api.emit({ type: "status", status: { ...FAKE_STATUS, provider: ollama } });
    await vi.waitFor(() => expect(panel.state.getState().status?.provider.kind).toBe("ollama"));
    answers[0]?.fail();
    await answering;
    expect(panel.state.getState().siteFailed).toEqual({ kind: "openrouter", maker: "Example AI" });
    panel.dispose();
  });
});

describe("held changes in the panel (6.9e, Review before applying)", () => {
  const NEXT = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e";
  const held = [{ label: "AI (Assistant): Edited Hero text", target: { pageId: "home" } }];

  /** A panel with reply `replyId` ended, holding `held`. */
  const holding = async (replyId: string) => {
    const api = createFakeAssistant({ delayMs: 0 });
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    api.emit({ session: "site-1", type: "reply-started", replyId, model: "m" });
    api.emit({
      session: "site-1",
      type: "reply-done",
      replyId,
      stop: "end",
      costUsd: 0.1,
      month: MONTH,
      steps: [],
      links: [],
      held,
    });
    return { api, panel };
  };
  const turnOf = (panel: ReturnType<typeof createAssistantPanel>, replyId: string) =>
    panel.state.getState().turns.find((each) => each.replyId === replyId);

  it("holds a reply's changes, then takes its steps and the refused ones once applied", async () => {
    const { api, panel } = await holding(REPLY);
    expect(turnOf(panel, REPLY)?.held).toEqual(held);
    const applied = vi.spyOn(api, "applyHeld").mockResolvedValue({ status: "applied" });
    await panel.applyHeld(REPLY);
    expect(applied).toHaveBeenCalledWith("site-1", REPLY);
    expect(panel.state.getState().applying).toBe(REPLY);
    api.emit({
      session: "site-1",
      type: "held",
      replyId: REPLY,
      state: "applied",
      steps: [{ entryId: "e1", label: "AI (Assistant): Edited Hero text" }],
      refused: [{ label: "AI (Assistant): Removed Text" }],
    });
    expect(turnOf(panel, REPLY)).toMatchObject({
      held: [],
      steps: [{ entryId: "e1" }],
      refused: [{ label: "AI (Assistant): Removed Text" }],
    });
    expect(panel.state.getState().applying).toBeUndefined();
    panel.dispose();
  });

  it("keeps a waiting message until the reply's changes are applied or discarded (5.19, PR 1304's review)", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const send = vi.spyOn(api, "send");
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    api.emit({ session: "site-1", type: "reply-started", replyId: REPLY, model: "m" });
    panel.hold("And on Sundays", { pageId: "home" });
    api.emit({
      session: "site-1",
      type: "reply-done",
      replyId: REPLY,
      stop: "end",
      costUsd: 0.1,
      month: MONTH,
      steps: [],
      links: [],
      held,
    });
    await settle();
    // Not sent, which would drop the changes unseen: still waiting, and the changes still held.
    expect(send).not.toHaveBeenCalled();
    expect(panel.state.getState().waiting).toMatchObject({
      text: "And on Sundays",
      afterChanges: true,
    });
    expect(turnOf(panel, REPLY)?.held).toEqual(held);

    // Discarded (or applied): now it goes.
    api.emit({
      session: "site-1",
      type: "held",
      replyId: REPLY,
      state: "discarded",
      steps: [],
      refused: [],
    });
    await vi.waitFor(() =>
      expect(send).toHaveBeenCalledWith("site-1", "And on Sundays", { pageId: "home" }),
    );
    expect(panel.state.getState().waiting).toBeUndefined();
    panel.dispose();
  });

  it("says held changes were discarded, or dropped for a new message", async () => {
    const { api, panel } = await holding(REPLY);
    vi.spyOn(api, "discardHeld").mockImplementation(async () => {
      // As main does: its card is told before it answers.
      api.emit({
        session: "site-1",
        type: "held",
        replyId: REPLY,
        state: "discarded",
        steps: [],
        refused: [],
      });
      return null;
    });
    await panel.discardHeld(REPLY);
    expect(turnOf(panel, REPLY)).toMatchObject({ held: [], heldOutcome: "discarded" });

    // Main drops them itself when a newer reply's held changes replace them.
    const dropped = await holding(NEXT);
    dropped.api.emit({
      session: "site-1",
      type: "held",
      replyId: NEXT,
      state: "discarded",
      steps: [],
      refused: [],
    });
    expect(turnOf(dropped.panel, NEXT)).toMatchObject({ held: [], heldOutcome: "replaced" });
    panel.dispose();
    dropped.panel.dispose();
  });

  it("settles held changes main no longer has, so Apply doesn't do nothing (#1063's review)", async () => {
    const { api, panel } = await holding(REPLY);
    vi.spyOn(api, "applyHeld").mockResolvedValue({ status: "nothing-held" });
    await panel.applyHeld(REPLY);
    expect(turnOf(panel, REPLY)).toMatchObject({ held: [], heldOutcome: "unavailable" });
    expect(panel.state.getState().applying).toBeUndefined();
    panel.dispose();
  });

  it("says nothing of main's discard for a turn that holds nothing, as after the site was reopened (#1063)", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    // The reopened panel loaded the reply with nothing held: main had dropped them already.
    api.emit({ session: "site-1", type: "reply-started", replyId: REPLY, model: "m" });
    api.emit({
      session: "site-1",
      type: "reply-done",
      replyId: REPLY,
      stop: "end",
      costUsd: 0.1,
      month: MONTH,
      steps: [],
      links: [],
    });
    api.emit({
      session: "site-1",
      type: "held",
      replyId: REPLY,
      state: "discarded",
      steps: [],
      refused: [],
    });
    expect(turnOf(panel, REPLY)?.heldOutcome).toBeUndefined();
    expect(turnOf(panel, REPLY)?.held).toEqual([]);
    panel.dispose();
  });

  it("leaves held changes waiting when main can't apply them now", async () => {
    const { api, panel } = await holding(REPLY);
    vi.spyOn(api, "applyHeld").mockResolvedValue({ status: "busy" });
    await panel.applyHeld(REPLY);
    expect(panel.state.getState().applying).toBeUndefined();
    expect(turnOf(panel, REPLY)).toMatchObject({ held, heldProblem: "busy" });
    panel.dispose();
  });

  it("settles held changes main no longer has, so Discard doesn't do nothing (#3085)", async () => {
    const { api, panel } = await holding(REPLY);
    // Main holds none, so it answers and tells the card nothing.
    vi.spyOn(api, "discardHeld").mockResolvedValue(null);
    await panel.discardHeld(REPLY);
    expect(turnOf(panel, REPLY)).toMatchObject({ held: [], heldOutcome: "unavailable" });

    // Main was applying them, as before the window was loaded again: they're in the site now.
    const step = { entryId: "entry-1", label: "AI (Assistant): Edited Hero text" };
    api.emit({
      session: "site-1",
      type: "held",
      replyId: REPLY,
      state: "applied",
      steps: [step],
      refused: [],
    });
    expect(turnOf(panel, REPLY)?.steps).toContainEqual(step);
    expect(turnOf(panel, REPLY)?.heldOutcome).toBeUndefined();
    panel.dispose();
  });

  it("says that Discard or Apply failed until either is pressed again (#3085)", async () => {
    const { api, panel } = await holding(REPLY);
    vi.spyOn(api, "discardHeld").mockRejectedValueOnce(new Error("IPC failed"));
    await panel.discardHeld(REPLY);
    expect(turnOf(panel, REPLY)).toMatchObject({ held, heldProblem: "not-discarded" });

    const apply = Promise.withResolvers<{ status: "applied" }>();
    vi.spyOn(api, "applyHeld").mockReturnValueOnce(apply.promise);
    const applying = panel.applyHeld(REPLY);
    expect(turnOf(panel, REPLY)?.heldProblem).toBeUndefined();
    apply.reject(new Error("IPC failed"));
    await applying;
    expect(turnOf(panel, REPLY)).toMatchObject({ held, heldProblem: "failed" });
    // A later discard main made itself is dropped for a newer reply, not by the person.
    api.emit({
      session: "site-1",
      type: "held",
      replyId: REPLY,
      state: "discarded",
      steps: [],
      refused: [],
    });
    expect(turnOf(panel, REPLY)).toMatchObject({ held: [], heldOutcome: "replaced" });
    expect(turnOf(panel, REPLY)?.heldProblem).toBeUndefined();
    panel.dispose();
  });

  it("gives a waiting message back when New Conversation takes the changes it waits on (#3085)", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const send = vi.spyOn(api, "send");
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    api.emit({ session: "site-1", type: "reply-started", replyId: REPLY, model: "m" });
    panel.hold("And on Sundays", {});
    api.emit({
      session: "site-1",
      type: "reply-done",
      replyId: REPLY,
      stop: "end",
      costUsd: 0.1,
      month: MONTH,
      steps: [],
      links: [],
      held,
    });
    expect(panel.state.getState().waiting?.afterChanges).toBe(true);

    await panel.newConversation();
    expect(panel.state.getState()).toMatchObject({
      turns: [],
      waiting: undefined,
      returned: "And on Sundays",
    });
    expect(send).not.toHaveBeenCalled();
    panel.dispose();
  });
});

describe("a call main couldn't answer (#3085)", () => {
  const ready = async (api: AssistantApi) => {
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().status).toBeDefined());
    return panel;
  };
  /** A panel whose reply asks a question, and waits for the answer. */
  const asking = async () => {
    const api = createFakeAssistant({
      delayMs: 0,
      reply: { question: { question: "Which look?", answers: ["Calm", "Bold"] } },
    });
    const panel = await ready(api);
    await panel.send("Make it better", {});
    const waitingFor = () => {
      const { turns, replying } = panel.state.getState();
      return questionWaiting(turns, replying);
    };
    await vi.waitFor(() => expect(waitingFor()).toBeDefined());
    const question = waitingFor();
    if (question === undefined) throw new Error("no question");
    return { api, panel, question };
  };

  it("says what it opens with couldn't be read, and reads it again", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    vi.spyOn(api, "conversation").mockRejectedValueOnce(new Error("IPC failed"));
    const panel = panelOn(api, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().loadFailed).toBe(true));
    expect(panel.state.getState().status).toBeUndefined();

    const again = panel.load();
    expect(panel.state.getState().loadFailed).toBe(false);
    await again;
    expect(panel.state.getState()).toMatchObject({ loadFailed: false, site: { allowed: true } });
    panel.dispose();
  });

  it("says nothing of an answer that failed once another message has gone", async () => {
    const { api, panel, question } = await asking();
    const answer = Promise.withResolvers<never>();
    vi.spyOn(api, "answer").mockReturnValueOnce(answer.promise);
    const answered = panel.answer(question.replyId, question.callId, { answer: "Calm" });
    await panel.stop();
    await vi.waitFor(() => expect(panel.state.getState().replying).toBeUndefined());
    expect(await panel.send("Make it warmer", {})).toBe(true);

    answer.reject(new Error("IPC failed"));
    expect(await answered).toBe(false);
    expect(panel.state.getState()).toMatchObject({ answering: undefined, answerFailed: undefined });
    panel.dispose();
  });

  it("says so too when what main answered can't be read", async () => {
    const api = createFakeAssistant({ delayMs: 0 });
    const nothing = (async () => undefined) as unknown as AssistantApi["conversation"];
    const panel = panelOn({ ...api, conversation: nothing }, "site-1");
    await vi.waitFor(() => expect(panel.state.getState().loadFailed).toBe(true));
    panel.dispose();
  });

  it("says Stop failed until it's pressed again or the reply ends", async () => {
    const { api, panel, question } = await asking();
    const stop = vi.spyOn(api, "stop").mockRejectedValue(new Error("IPC failed"));
    await panel.stop();
    expect(panel.state.getState().stopFailed).toBe(true);
    const pressed = panel.stop();
    expect(panel.state.getState().stopFailed).toBe(false);
    await pressed;
    expect(panel.state.getState().stopFailed).toBe(true);
    stop.mockRestore();
    api.emit({
      session: "site-1",
      type: "reply-failed",
      replyId: question.replyId,
      error: "offline",
      steps: [],
    });
    expect(panel.state.getState().stopFailed).toBe(false);
    panel.dispose();
  });

  it("says nothing of a Stop that failed once its reply has ended", async () => {
    const { api, panel, question } = await asking();
    const stop = Promise.withResolvers<null>();
    vi.spyOn(api, "stop").mockReturnValueOnce(stop.promise);
    const pressed = panel.stop();
    api.emit({
      session: "site-1",
      type: "reply-failed",
      replyId: question.replyId,
      error: "offline",
      steps: [],
    });
    stop.reject(new Error("IPC failed"));
    await pressed;
    expect(panel.state.getState().stopFailed).toBe(false);
    panel.dispose();
  });

  it("says New Conversation failed until a message is sent, and keeps the conversation", async () => {
    const api = createFakeAssistant({ delayMs: 0, conversation: [earlierTurn("Hi", "Hello.")] });
    const panel = await ready(api);
    vi.spyOn(api, "newConversation").mockRejectedValueOnce(new Error("IPC failed"));
    await panel.newConversation();
    expect(panel.state.getState()).toMatchObject({ newFailed: true, turns: [{ message: "Hi" }] });
    await panel.send("Say we open on Saturdays", {});
    expect(panel.state.getState().newFailed).toBe(false);
    panel.dispose();
  });

  /** What the panel says couldn't be done, by the press each belongs to. */
  const FAILED = {
    refused: undefined,
    newFailed: false,
    siteFailed: undefined,
  };

  /** A panel whose three presses each fail as often as they're made. */
  const failing = async () => {
    const api = createFakeAssistant({ delayMs: 0, conversation: [earlierTurn("Hi", "Hello.")] });
    const panel = await ready(api);
    vi.spyOn(api, "newConversation").mockRejectedValue(new Error("IPC failed"));
    vi.spyOn(api, "setSiteConsent").mockRejectedValue(new Error("disk"));
    const send = vi.spyOn(api, "send").mockResolvedValue({ status: "offline" });
    const said = () => {
      const { refused, newFailed, siteFailed } = panel.state.getState();
      return { refused, newFailed, siteFailed };
    };
    return { api, panel, send, said };
  };
  const PRESSES = {
    refused: (panel: AssistantPanelModel) => panel.send("Say we open on Saturdays", {}),
    newFailed: (panel: AssistantPanelModel) => panel.newConversation(),
    siteFailed: (panel: AssistantPanelModel) => panel.answerSite(false),
  };
  type Press = keyof typeof PRESSES;
  const pairs = (Object.keys(PRESSES) as Press[]).flatMap((first) =>
    (Object.keys(PRESSES) as Press[])
      .filter((then) => then !== first)
      .map((then) => [first, then] as const),
  );

  it.each(pairs)(
    "says one failure at a time: %s goes as %s is pressed (#3134)",
    async (first, then) => {
      const { panel, said } = await failing();
      await PRESSES[first](panel);
      expect(said()[first]).toBeTruthy();
      const pressed = PRESSES[then](panel);
      // As it starts, not only once it has failed too.
      expect(said()).toEqual(FAILED);
      await pressed;
      expect(said()).toEqual({ ...FAILED, [then]: said()[then] });
      expect(said()[then]).toBeTruthy();
      panel.dispose();
    },
  );

  it.each(pairs)(
    "says one failure when two presses overlap: %s, then %s (#3134)",
    async (first, then) => {
      const { api, panel, send, said } = await failing();
      const fails = {
        refused: Promise.withResolvers<never>(),
        newFailed: Promise.withResolvers<never>(),
        siteFailed: Promise.withResolvers<never>(),
      };
      send.mockReturnValue(fails.refused.promise);
      vi.spyOn(api, "newConversation").mockReturnValue(fails.newFailed.promise);
      vi.spyOn(api, "setSiteConsent").mockReturnValue(fails.siteFailed.promise);
      const pressed = { [first]: PRESSES[first](panel), [then]: PRESSES[then](panel) };
      // Both are on their way; each fails in turn.
      for (const press of [first, then]) {
        fails[press].reject(new Error("IPC failed"));
        await pressed[press];
        expect(said()).toEqual({ ...FAILED, [press]: said()[press] });
        expect(said()[press]).toBeTruthy();
      }
      panel.dispose();
    },
  );

  it.each(
    (["applyHeld", "discardHeld"] as const).flatMap((press) =>
      (Object.keys(PRESSES) as Press[]).map((first) => [first, press] as const),
    ),
  )("stops saying %s once %s has failed too (#3134)", async (first, press) => {
    const { api, panel, said } = await failing();
    vi.spyOn(api, press).mockRejectedValue(new Error("IPC failed"));
    await PRESSES[first](panel);
    expect(said()[first]).toBeTruthy();
    // Stop Using's stays while they're on their way: done, they send the waiting message by itself,
    // and the site's answer is still the old one.
    const before = said();
    const pressed = panel[press](REPLY);
    expect(said()).toEqual({ ...FAILED, siteFailed: before.siteFailed });
    await pressed;
    expect(said()).toEqual(FAILED);
    panel.dispose();
  });

  it.each([
    ["applyHeld", { status: "applied" }],
    ["discardHeld", undefined],
  ] as const)("keeps Stop Using's failure said once %s is done (#3134)", async (press, answer) => {
    const { api, panel, said } = await failing();
    vi.spyOn(api, press).mockResolvedValue(answer as never);
    await panel.answerSite(false);
    await panel[press](REPLY);
    expect(said().siteFailed).toBeDefined();
    panel.dispose();
  });

  it("keeps a failure said when a press starts nothing (#3134)", async () => {
    const { panel, said, send } = await failing();
    await panel.newConversation();
    expect(await panel.send("  ", {})).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(said().newFailed).toBe(true);
    panel.dispose();
  });

  it("keeps Stop Using's failure said when a waiting message goes by itself (#3134)", async () => {
    const { api, panel, said, send } = await failing();
    api.emit({ session: "site-1", type: "reply-started", replyId: REPLY, model: "m" });
    panel.hold("And on Sundays", {});
    await panel.answerSite(false);
    api.emit({
      session: "site-1",
      type: "reply-done",
      replyId: REPLY,
      stop: "end",
      costUsd: 0.1,
      month: MONTH,
      steps: [],
      links: [],
    });
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(said().siteFailed).toBeDefined();
    panel.dispose();
  });

  it("says part of a reply may be missing when it couldn't be read again (#3138)", async () => {
    // Loaded part-way through the reply, so it's read again once done.
    const half = { ...earlierTurn("Hi", "Hel"), state: "replying" as const };
    const api = createFakeAssistant({ delayMs: 0, conversation: [half] });
    const panel = await ready(api);
    vi.spyOn(api, "conversation").mockRejectedValueOnce(new Error("IPC failed"));
    api.emit({
      session: "site-1",
      type: "reply-done",
      replyId: half.replyId,
      stop: "end",
      costUsd: 0,
      month: { spentUsd: 0, limitUsd: 5 },
      steps: [],
      links: [],
    });
    await vi.waitFor(() =>
      expect(panel.state.getState().turns).toMatchObject([{ reply: "Hel", partMissing: true }]),
    );
    panel.dispose();
  });

  it("takes away only the turns there when New Conversation was pressed", async () => {
    const api = createFakeAssistant({ delayMs: 0, conversation: [earlierTurn("Hi", "Hello.")] });
    const panel = await ready(api);
    const made = Promise.withResolvers<null>();
    vi.spyOn(api, "newConversation").mockReturnValueOnce(made.promise);
    const pressed = panel.newConversation();
    await panel.send("Say we open on Saturdays", {});
    made.resolve(null);
    await pressed;
    expect(panel.state.getState().turns.map((each) => each.message)).toEqual([
      "Say we open on Saturdays",
    ]);
    panel.dispose();
  });

  it("says an answer failed while it can be sent again, and that it can't once the reply ended", async () => {
    const { api, panel, question } = await asking();
    const { replyId, callId } = question;
    vi.spyOn(api, "answer").mockRejectedValueOnce(new Error("IPC failed"));
    expect(await panel.answer(replyId, callId, { answer: "Calm" })).toBe(false);
    expect(panel.state.getState().answerFailed).toBe("failed");

    const sent = Promise.withResolvers<{ status: "answered" }>();
    vi.mocked(api.answer).mockReturnValueOnce(sent.promise);
    const answering = panel.answer(replyId, callId, { answer: "Calm" });
    expect(panel.state.getState().answerFailed).toBeUndefined();
    api.emit({ session: "site-1", type: "reply-failed", replyId, error: "offline", steps: [] });
    sent.reject(new Error("IPC failed"));
    expect(await answering).toBe(false);
    expect(panel.state.getState().answerFailed).toBe("not-asked");

    // It stays until the message is sent, as it says.
    const typed = panel.send("Calm", {});
    expect(panel.state.getState().answerFailed).toBeUndefined();
    await typed;
    panel.dispose();
  });

  it("drops an answer that could be sent again once the reply ends", async () => {
    const { api, panel, question } = await asking();
    const { replyId, callId } = question;
    vi.spyOn(api, "answer").mockRejectedValueOnce(new Error("IPC failed"));
    await panel.answer(replyId, callId, { answer: "Calm" });
    api.emit({ session: "site-1", type: "reply-failed", replyId, error: "offline", steps: [] });
    expect(panel.state.getState().answerFailed).toBeUndefined();
    panel.dispose();
  });
});

describe("a message held while a reply is under way (5.19, OL-4)", () => {
  it("is held, added to by another, and sent by itself when the reply finishes", async () => {
    const api = createFakeAssistant({ delayMs: 5 });
    const send = vi.spyOn(api, "send");
    const panel = panelOn(api, "site-1");
    await panel.send("Say we open on Saturdays", { pageId: "home" });
    expect(panel.state.getState().replying).toBeDefined();

    panel.hold("And on Sundays", { pageId: "about" });
    panel.hold("Thanks", { pageId: "about" });
    expect(panel.state.getState().waiting).toEqual({
      text: "And on Sundays\n\nThanks",
      context: { pageId: "about" },
    });

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenLastCalledWith("site-1", "And on Sundays\n\nThanks", {
      pageId: "about",
    });
    expect(panel.state.getState().waiting).toBeUndefined();
    await vi.waitFor(() => expect(panel.state.getState().turns).toHaveLength(2));
    panel.dispose();
  });

  it("goes back to the box unsent when the reply is stopped or fails", async () => {
    const api = createFakeAssistant({ delayMs: 5 });
    const send = vi.spyOn(api, "send");
    const stopped = panelOn(api, "site-1");
    await stopped.send("First", {});
    stopped.hold("Second", {});
    await stopped.stop();
    await vi.waitFor(() => expect(stopped.state.getState().returned).toBe("Second"));
    expect(stopped.state.getState().waiting).toBeUndefined();
    expect(send).toHaveBeenCalledOnce();
    stopped.taken();
    expect(stopped.state.getState().returned).toBeUndefined();
    stopped.dispose();

    const failing = panelOn(
      createFakeAssistant({ delayMs: 5, reply: { fail: "provider-error" } }),
      "site-2",
    );
    await failing.send("First", {});
    failing.hold("Second", {});
    await vi.waitFor(() => expect(failing.state.getState().returned).toBe("Second"));
    failing.dispose();
  });

  it("can be taken back to edit, or removed, before it's sent", async () => {
    const api = createFakeAssistant({ delayMs: 5 });
    const send = vi.spyOn(api, "send");
    const panel = panelOn(api, "site-1");
    await panel.send("First", {});
    panel.hold("Second", {});
    panel.editWaiting();
    expect(panel.state.getState()).toMatchObject({ waiting: undefined, returned: "Second" });

    panel.hold("Third", {});
    panel.removeWaiting();
    expect(panel.state.getState().waiting).toBeUndefined();
    await vi.waitFor(() => expect(panel.state.getState().replying).toBeUndefined());
    await settle();
    expect(send).toHaveBeenCalledOnce();
    panel.dispose();
  });
});

describe("a question before acting (5.16, OL-1)", () => {
  const ASKING = {
    text: "First:",
    question: { question: "Which look?", answers: ["Calm", "Bold"] },
  };

  it("keeps the question in its turn, waits on it, and keeps the answer once main takes it", async () => {
    const api = createFakeAssistant({ delayMs: 0, reply: ASKING });
    const panel = panelOn(api, "site-1");
    await panel.send("Make it look more professional", {});
    await vi.waitFor(() => expect(panel.state.getState().turns[0]?.questions).toHaveLength(1));
    const { turns, replying } = panel.state.getState();
    const waiting = questionWaiting(turns, replying);
    expect(waiting).toMatchObject({ callId: "question-1", question: "Which look?" });
    if (waiting === undefined) throw new Error("no question");

    // An answer to a question it doesn't wait on: main doesn't take it, and nothing is kept.
    expect(await panel.answer(waiting.replyId, "question-2", { answer: "Calm" })).toBe(false);
    expect(await panel.answer(waiting.replyId, "question-1", { answer: "Calm" })).toBe(true);
    expect(panel.state.getState().turns[0]?.questions[0]?.answer).toEqual({ answer: "Calm" });
    await vi.waitFor(() => expect(panel.state.getState().replying).toBeUndefined());
    expect(questionWaiting(panel.state.getState().turns, undefined)).toBeUndefined();
    panel.dispose();
  });

  it("shows a question asked before the panel opened again, with its answer", async () => {
    const api = createFakeAssistant({ delayMs: 0, reply: ASKING });
    const first = panelOn(api, "site-1");
    await first.send("Make it look more professional", {});
    await vi.waitFor(() => expect(first.state.getState().turns[0]?.questions).toHaveLength(1));
    first.dispose();

    const again = panelOn(api, "site-1");
    await vi.waitFor(() => expect(again.state.getState().turns).toHaveLength(1));
    const { turns, replying } = again.state.getState();
    expect(turns[0]?.questions).toEqual([
      { callId: "question-1", question: "Which look?", answers: ["Calm", "Bold"] },
    ]);
    expect(questionWaiting(turns, replying)?.callId).toBe("question-1");
    again.dispose();
  });
});
