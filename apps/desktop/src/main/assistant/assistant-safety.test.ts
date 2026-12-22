import { describe, expect, it } from "vitest";
import type { AssistantEvent, ConversationTurn } from "../../shared/ipc/assistant.js";
import { createSafetyVersions, type SafetyOptions } from "./assistant-safety.js";

type SafetySave = Awaited<ReturnType<SafetyOptions["saveVersionBefore"]>>;

const SESSION = "session-1";
const PROJECT = "project-1";
const LABEL = "Before the assistant's changes";

/** A reply's turn, as the replies keep it. */
const turnOf = (replyId: string): ConversationTurn => ({
  replyId,
  message: "Make it brighter",
  reply: "",
  state: "replying",
  costUsd: null,
  steps: [],
  links: [],
});

/** The safety versions, over saves the test settles one by one, in the order they were asked. */
function setUp() {
  const events: AssistantEvent[] = [];
  const saves: { resolve: (saved: SafetySave) => void; reject: (error: Error) => void }[] = [];
  const safety = createSafetyVersions({
    emit: (event) => events.push(event),
    saveVersionBefore: (_session, _name) =>
      new Promise<SafetySave>((resolve, reject) => {
        saves.push({ resolve, reject });
      }),
  });
  /** Settles save `n` (from 0) as `saved`, or throws `saved`, then lets each change go on. */
  const settle = async (n: number, saved: SafetySave | Error) => {
    const save = saves[n];
    if (save === undefined) throw new Error(`no save ${n}`);
    if (saved instanceof Error) save.reject(saved);
    else save.resolve(saved);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { safety, events, saves, settle };
}

const saved = (versionId: string): SafetySave => ({ status: "saved", versionId });
const FAILED: SafetySave = { status: "failed" };

describe("the conversation's safety version (S20, #2557)", () => {
  it("is saved once for a conversation's changes, named by the change that saved it", async () => {
    const { safety, events, saves, settle } = setUp();
    const turn = turnOf("reply-1");
    const firstChange = safety.first(SESSION, PROJECT, turn);
    await settle(0, saved("version-1"));
    await firstChange;
    await safety.first(SESSION, PROJECT, turnOf("reply-2"));

    expect(saves).toHaveLength(1);
    expect(turn.safetyVersion).toEqual({ versionId: "version-1", label: LABEL });
    expect(events).toEqual([
      {
        session: SESSION,
        type: "safety-version",
        replyId: "reply-1",
        versionId: "version-1",
        label: LABEL,
      },
    ]);
  });

  it("has two changes at once wait for the one save, and only the first names it", async () => {
    const { safety, events, saves, settle } = setUp();
    const one = turnOf("reply-1");
    const two = turnOf("reply-2");
    const both = Promise.all([
      safety.first(SESSION, PROJECT, one),
      safety.first(SESSION, PROJECT, two),
    ]);
    await settle(0, saved("version-1"));
    await both;

    expect(saves).toHaveLength(1);
    expect(events.map((event) => event.type === "safety-version" && event.replyId)).toEqual([
      "reply-1",
    ]);
    expect(two).not.toHaveProperty("safetyVersion");
  });

  it("keeps a recent version that holds the site already, unnamed, and saves no other", async () => {
    const { safety, events, saves, settle } = setUp();
    const turn = turnOf("reply-1");
    const firstChange = safety.first(SESSION, PROJECT, turn);
    await settle(0, { status: "held" });
    await firstChange;
    await safety.first(SESSION, PROJECT, turnOf("reply-2"));

    expect(saves).toHaveLength(1);
    expect(events).toEqual([]);
    expect(turn).not.toHaveProperty("safetyVersion");
  });

  it("tries again at the next change after one that failed, naming nothing for the failure", async () => {
    const { safety, events, saves, settle } = setUp();
    const failing = turnOf("reply-1");
    const firstChange = safety.first(SESSION, PROJECT, failing);
    await settle(0, FAILED);
    await firstChange;
    expect(events).toEqual([]);
    expect(failing).not.toHaveProperty("safetyVersion");

    const next = safety.first(SESSION, PROJECT, turnOf("reply-2"));
    await settle(1, saved("version-2"));
    await next;
    expect(saves).toHaveLength(2);
    expect(events).toMatchObject([{ type: "safety-version", replyId: "reply-2" }]);
  });

  it("counts a save that throws as failed, and tries again", async () => {
    const { safety, events, saves, settle } = setUp();
    const firstChange = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    await settle(0, new Error("disk full"));
    await firstChange;
    const next = safety.first(SESSION, PROJECT, turnOf("reply-2"));
    await settle(1, saved("version-2"));
    await next;

    expect(saves).toHaveLength(2);
    expect(events).toMatchObject([{ type: "safety-version", replyId: "reply-2" }]);
  });

  it("has a change that waited on a save that failed try again itself", async () => {
    const { safety, events, saves, settle } = setUp();
    const one = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    const two = safety.first(SESSION, PROJECT, turnOf("reply-2"));
    await settle(0, FAILED);
    await one;
    // The change that waited saves again, as the next change after a failure does.
    expect(saves).toHaveLength(2);
    await settle(1, saved("version-2"));
    await two;

    expect(events).toMatchObject([{ type: "safety-version", replyId: "reply-2" }]);
  });

  it("has changes that waited on a failure share one save again", async () => {
    const { safety, saves, settle } = setUp();
    const changes = Promise.all(
      ["reply-1", "reply-2", "reply-3"].map((id) => safety.first(SESSION, PROJECT, turnOf(id))),
    );
    await settle(0, FAILED);
    await settle(1, saved("version-2"));
    await changes;

    expect(saves).toHaveLength(2);
  });

  it("saves anew for a new conversation", async () => {
    const { safety, saves, settle } = setUp();
    const firstChange = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    await settle(0, saved("version-1"));
    await firstChange;
    safety.forget(PROJECT);
    const next = safety.first(SESSION, PROJECT, turnOf("reply-2"));
    await settle(1, saved("version-2"));
    await next;

    expect(saves).toHaveLength(2);
  });

  it("leaves a new conversation's save when one from before it fails late (#2557)", async () => {
    const { safety, saves, settle } = setUp();
    // A reply's first change starts saving, slowly; the person starts a new conversation.
    const stale = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    safety.forget(PROJECT);
    // The reply goes on: its next change starts the new conversation's save, which is made.
    const next = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    await settle(1, saved("version-2"));
    await next;
    // The first save fails only now.
    await settle(0, FAILED);
    await stale;

    // The new conversation's save is still its own: a further change saves nothing more.
    const later = safety.first(SESSION, PROJECT, turnOf("reply-2"));
    expect(saves).toHaveLength(2);
    await later;
  });

  it("leaves a new conversation's first change to save and name its own (#2557's review)", async () => {
    const { safety, events, saves, settle } = setUp();
    // The last conversation's change saves slowly, and another of its changes waits on it.
    const saving = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    const waiting = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    safety.forget(PROJECT);
    // The save fails once the new conversation has begun: the change that waited saves nothing.
    await settle(0, FAILED);
    await saving;
    expect(saves).toHaveLength(1);
    await waiting;

    const turn = turnOf("reply-2");
    const firstChange = safety.first(SESSION, PROJECT, turn);
    await settle(1, saved("version-2"));
    await firstChange;
    expect(turn.safetyVersion).toEqual({ versionId: "version-2", label: LABEL });
    expect(events).toMatchObject([{ type: "safety-version", replyId: "reply-2" }]);
  });

  it("keeps each site's apart", async () => {
    const { safety, saves, settle } = setUp();
    const one = safety.first(SESSION, PROJECT, turnOf("reply-1"));
    const other = safety.first("session-2", "project-2", turnOf("reply-2"));
    expect(saves).toHaveLength(2);
    await settle(0, saved("version-1"));
    await settle(1, saved("version-2"));
    await Promise.all([one, other]);
  });
});
