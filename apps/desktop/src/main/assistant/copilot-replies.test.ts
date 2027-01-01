import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { AiRequest, AiResponse } from "../../shared/ipc/ai.js";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { assistantClient } from "../ai-apps/assistant-client.test-helper.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
import { engineOf } from "./assistant-engine.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import { fakeModel } from "./copilot/fake-model.test-helper.js";
import type {
  FakeTurn,
  ModelRequest,
  RuntimePlan,
} from "./copilot/fake-runtime-process.test-helper.js";
import { COPILOT_TOKEN, copilotService } from "./copilot-service.test-helper.js";
import { noNetwork, pairAnswer } from "./fake-github.test-helper.js";
import { replyRequest } from "./tool-layer.test-helper.js";

/**
 * Replies and drafts through Copilot, from the service down to a stand-in for its runtime (6.37c):
 * each row of the issue's table of what may go wrong, and what the person is told. What a reply
 * does either way is in `both-engines.test.ts`.
 */

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const OTHER_SESSION = "2c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const PROJECTS = new Map([
  [SESSION, "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e"],
  [OTHER_SESSION, "1b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e"],
]);
const REWRITE = { kind: "rewrite", how: "shorter", text: "We bake every single day." } as const;
/** A change to the site, as the model asks for one. */
const EDIT = {
  name: "editText",
  input: {
    ...{ location: { kind: "page", pageId: "home" }, nodeId: "hero", field: "title" },
    text: "Fresh bread",
  },
};

/** The window: each change made is one undo step. */
const edited = (request: AiRequest): AiResponse =>
  request.kind === "query"
    ? { status: "done", data: {} }
    : { status: "done", label: "Edited Hero", entryId: "h1", target: { pageId: "home" } };

/** The service over a stand-in runtime whose model says what `answer` does. */
async function setUp(
  answer: (call: number, request: ModelRequest) => FakeTurn | Promise<FakeTurn> = () => ({
    text: "Done.",
  }),
  {
    window = edited,
    plan = {},
    ...given
  }: Omit<NonNullable<Parameters<typeof copilotService>[1]>, "replies" | "plan"> & {
    readonly window?: (request: AiRequest) => AiResponse | Promise<AiResponse>;
    readonly plan?: RuntimePlan;
  } = {},
) {
  const model = await fakeModel(answer);
  const planned = { model: model.address, ...plan };
  const got = await copilotService(
    (dir) => createCredentialStore(join(dir, "credentials.json"), reversingCipher()),
    {
      ...given,
      plan: planned,
      replies: {
        projectOf: (session) => PROJECTS.get(session),
        connectTools: (beforeCommand) =>
          assistantClient(async (request) => {
            if (request.kind === "command") await beforeCommand();
            return window(request);
          }),
        saveVersionBefore: async () => ({ status: "saved", versionId: "version-1" }),
      },
    },
  );
  const { service, events } = got;
  for (const session of PROJECTS.keys()) await service.setSiteConsent(session, true);
  await service.update({ modelId: "model-a" });
  const send = async (message = "Make it friendlier", session = SESSION) => {
    const sent = await service.send(session, message, { pageId: "home" });
    if (sent.status !== "sending") throw new Error(`Not sent: ${sent.status}`);
    return sent.replyId;
  };
  const endOf = (replyId: string) =>
    vi.waitFor(
      () => {
        const end = events.find(
          (event) =>
            (event.type === "reply-done" || event.type === "reply-failed") &&
            event.replyId === replyId,
        );
        if (end === undefined) throw new Error("Still replying");
        return end;
      },
      { timeout: 15_000 },
    );
  return {
    ...got,
    model,
    /** Sends a message, and gives the reply's id. */
    send,
    /** How a reply ended. */
    endOf,
    /** Sends a message and waits for the reply's end. */
    reply: async (message?: string, session?: string) => endOf(await send(message, session)),
    /** Has the runtime do otherwise from its next request, its model kept. */
    plan: (next: RuntimePlan) => got.runtime.plan({ ...planned, ...next }),
    keptPair: () => got.credentials.get(COPILOT_KEY),
  };
}

/** Something a test waits for, and what lets it go on. */
function gate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { reached: vi.fn(), wait: promise, open: () => resolve() };
}

const FAILED = (error: string) => expect.objectContaining({ type: "reply-failed", error });

describe("a reply and a draft through Copilot (6.37c)", () => {
  it("share one run of the runtime, and count no spend", async () => {
    const { service, events, reply, runtime } = await setUp((_call, { tools }) =>
      tools.length === 0 ? { text: "We bake daily." } : { text: "Done." },
    );
    const [end, draft] = await Promise.all([
      reply(),
      service.draft(SESSION, REWRITE, "draft-1"),
      service.models(),
    ]);
    expect(end).toMatchObject({ type: "reply-done", stop: "end", costUsd: null });
    expect(events).toContainEqual(
      expect.objectContaining({ type: "reply-started", model: "model-a" }),
    );
    expect(draft).toEqual({ status: "ok", texts: ["We bake daily."], costUsd: null });
    expect((await service.status()).month.spentUsd).toBe(0);
    expect(runtime.starts()).toHaveLength(1);
  });

  it("read the consent before a token is asked for, the engine by itself too", async () => {
    const { service, credentials, runtime } = await setUp(undefined, { consent: false });
    const target = await service.endpoint();
    if (target.status !== "ok") throw new Error("No engine");
    const read = vi.spyOn(credentials, "get");
    const engine = engineOf(target, fetch);
    const { client } = await assistantClient(async () => ({ status: "done", data: {} }));
    const outcome = await engine.runReply(replyRequest(client));
    expect(outcome).toMatchObject({ status: "failed", error: "consent-needed" });
    const drafted = await engine.runDraft(REWRITE, {
      signal: new AbortController().signal,
      countCutCost: async () => undefined,
    });
    expect(drafted).toEqual({ status: "consent-needed" });
    expect(read).not.toHaveBeenCalledWith(COPILOT_KEY);
    expect(runtime.starts()).toEqual([]);
  });

  it("give each site's reply a session of its own, with nothing of the other's", async () => {
    const { reply, runtime, model } = await setUp();
    await reply(`About ${MARKER}`);
    await reply("About us", OTHER_SESSION);
    expect(runtime.starts()).toHaveLength(1);
    expect(runtime.asked("session.create")).toHaveLength(2);
    expect(JSON.stringify(model.requests[0])).toContain(MARKER);
    expect(JSON.stringify(model.requests[1])).not.toContain(MARKER);
  });

  it("close their session as they end", async () => {
    const { service, reply, runtime } = await setUp();
    await reply();
    await service.draft(SESSION, REWRITE, "draft-1");
    await expect.poll(() => runtime.asked("session.detach")).toHaveLength(2);
  });

  it("keep both tokens and the site's words out of the program's start, files and the logs", async () => {
    const lines = loggedLines();
    const { reply, runtime, dir, plan, gitHub, keptPair } = await setUp((call) =>
      call === 1 ? { text: `Reading ${MARKER}.`, calls: [EDIT] } : { text: MARKER },
    );
    await reply(`Please change ${MARKER}`);
    plan({ session: "refused" });
    // GitHub still takes the token: refused, the sign-in would go, and the runtime's folder with it.
    gitHub.once(() => new Response("", { status: 200 }));
    expect(await reply(`Again ${MARKER}`)).toEqual(FAILED("provider-error"));
    expect(runtime.asked("gitHubToken.getToken")[0]).toMatchObject({ accessToken: COPILOT_TOKEN });
    expect(JSON.stringify(runtime.starts())).not.toContain(MARKER);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("")).not.toMatch(new RegExp(`MADE-UP|${MARKER}`));
    // Still signed in, so the runtime still runs, and its folder is there to look in.
    expect(await keptPair()).not.toBeNull();
    expect(runtime.running()).toHaveLength(1);
    expect(readdirSync(join(dir, "copilot-runs"))).toHaveLength(1);
    expect(wordsIn(join(dir, "copilot-runs"))).not.toContain(MARKER);
  });
});

/** Everything written in the files under `folder`. */
function wordsIn(folder: string): string {
  if (!existsSync(folder)) return "";
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile())
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
}

describe("a reply through Copilot that can't go on (6.37c)", () => {
  /** The first model call changes the site; what comes after is the test's. */
  const thenEdit =
    (next: FakeTurn) =>
    (call: number): FakeTurn =>
      call === 1 ? { calls: [EDIT] } : next;

  it.each<[string, FakeTurn["refused"], string, readonly string[]]>([
    ["the plan's limit", 402, "no-credit", []],
    ["the plan's limit, by its name", "quota", "no-credit", []],
    ["no Copilot on that account", 403, "provider-error", []],
    ["a fault at GitHub", 500, "provider-error", []],
    ["something it can't name", "made_up_type", "provider-error", ["limits"]],
  ])("says so at %s, its steps and the sign-in kept", async (_what, refused, error, asked) => {
    loggedLines();
    const { reply, gitHub, keptPair } = await setUp(
      thenEdit(refused === undefined ? {} : { refused }),
    );
    const before = await keptPair();
    if (asked.length > 0) gitHub.once(() => new Response("", { status: 200 }));
    expect(await reply()).toMatchObject({
      ...{ type: "reply-failed", error, steps: [expect.objectContaining({ entryId: "h1" })] },
    });
    expect(gitHub.asked).toEqual(asked);
    expect(await keptPair()).toBe(before);
  });

  it("offers Sign In once GitHub refuses the token and its refresh, part way through", async () => {
    loggedLines();
    const { reply, gitHub, keptPair, runtime } = await setUp(thenEdit({ refused: 401 }));
    expect(await reply()).toEqual(FAILED("not-signed-in"));
    // The model's own 401 is GitHub's word on the token: only the refresh is asked for.
    expect(gitHub.asked).toEqual(["refresh"]);
    expect(await keptPair()).toBeNull();
    await expect.poll(runtime.running).toEqual([]);
  });

  it("uses the new pair for the next message, when only the token had ended", async () => {
    loggedLines();
    let refused = true;
    const { reply, gitHub, runtime } = await setUp(() =>
      refused ? { refused: 401 } : { text: "Done." },
    );
    gitHub.once(() => pairAnswer(`${MARKER}-access-1`, `${MARKER}-refresh-1`));
    expect(await reply()).toEqual(FAILED("provider-error"));
    refused = false;
    expect(await reply()).toMatchObject({ type: "reply-done" });
    expect(runtime.asked("gitHubToken.getToken").at(-1)).toMatchObject({
      accessToken: `${MARKER}-access-1`,
    });
  });

  it("asks nothing for an old token a draft beside it has replaced", async () => {
    loggedLines();
    const replying = gate();
    const { service, send, endOf, gitHub, keptPair } = await setUp(async (_call, { tools }) => {
      if (tools.length === 0) return { refused: 401 };
      replying.reached();
      await replying.wait;
      return { refused: 401 };
    });
    const replyId = await send();
    await vi.waitFor(() => expect(replying.reached).toHaveBeenCalled(), { timeout: 10_000 });
    gitHub.once(() => pairAnswer(`${MARKER}-access-1`, `${MARKER}-refresh-1`));
    expect(await service.draft(SESSION, REWRITE, "draft-1")).toEqual({ status: "provider-error" });
    const refreshed = await keptPair();
    replying.open();
    expect(await endOf(replyId)).toEqual(FAILED("provider-error"));
    expect(gitHub.asked).toEqual(["refresh"]);
    expect(await keptPair()).toBe(refreshed);
  });

  it("asks GitHub about the token when no session opens, and says what it says", async () => {
    loggedLines();
    const { reply, gitHub, keptPair } = await setUp(undefined, { plan: { session: "refused" } });
    gitHub.once(() => new Response("", { status: 200 }));
    expect(await reply()).toEqual(FAILED("provider-error"));
    gitHub.once(noNetwork);
    expect(await reply()).toEqual(FAILED("offline"));
    expect(await keptPair()).not.toBeNull();
    // Nothing this GitHub knows, as once the permission was removed there.
    expect(await reply()).toEqual(FAILED("not-signed-in"));
    expect(await keptPair()).toBeNull();
  });

  it("starts nothing with no network to get a token", async () => {
    loggedLines();
    const { reply, gitHub, runtime } = await setUp(undefined, { hoursLeft: 0 });
    gitHub.once(noNetwork);
    expect(await reply()).toEqual(FAILED("offline"));
    expect(runtime.starts()).toEqual([]);
  });

  it("fails when the program is blocked, and doesn't try again within the minute", async () => {
    const lines = loggedLines();
    const { reply, runtime } = await setUp(undefined, { plan: { start: "exits" } });
    expect(await reply()).toEqual(FAILED("failed"));
    expect(await reply()).toEqual(FAILED("failed"));
    expect(runtime.starts()).toHaveLength(1);
    expect(lines.join("")).toContain("copilot-start");
    expect(lines.join("")).not.toContain("MADE-UP");
  });

  it("fails when the runtime crashes in a change, its step kept, and the next starts another", async () => {
    const lines = loggedLines();
    const changing = gate();
    let first = true;
    const { send, endOf, reply, runtime, model } = await setUp(
      (call) => (call === 1 ? { calls: [EDIT] } : { text: "Done." }),
      {
        window: async (request) => {
          if (request.kind === "command" && first) {
            first = false;
            changing.reached();
            await changing.wait;
          }
          return edited(request);
        },
      },
    );
    const replyId = await send();
    await vi.waitFor(() => expect(changing.reached).toHaveBeenCalled(), { timeout: 10_000 });
    await runtime.crash();
    changing.open();
    expect(await endOf(replyId)).toMatchObject({
      ...{ type: "reply-failed", error: "failed" },
      steps: [expect.objectContaining({ entryId: "h1" })],
    });
    expect(lines.join("")).toContain("copilot-exit");
    // Nothing is sent again by itself.
    expect(model.requests).toHaveLength(1);
    expect(await reply()).toMatchObject({ type: "reply-done" });
    expect(runtime.starts()).toHaveLength(2);
  });

  it("leaves no conversation behind when it's killed part way through", async () => {
    loggedLines();
    const { send, endOf, runtime, dir } = await setUp(() => ({ text: MARKER, hangs: true }));
    const replyId = await send(`About ${MARKER}`);
    await expect
      .poll(() => runtime.asked("session.sendAndWait"), { timeout: 10_000 })
      .toHaveLength(1);
    // Its run's folder is there while it runs, and its conversation is in none of its files.
    expect(readdirSync(join(dir, "copilot-runs"))).toHaveLength(1);
    await runtime.crash();
    expect(await endOf(replyId)).toEqual(FAILED("failed"));
    expect(wordsIn(join(dir, "copilot-runs"))).not.toContain(MARKER);
  });

  it.each<[string, RuntimePlan, FakeTurn, string]>([
    ["a tool of its own in its list", { ownTool: "shell" }, { text: "Hi" }, "list"],
    ["another system text", { system: "You are a programmer." }, { text: "Hi" }, "text"],
    [
      "a call it answers with a tool of its own",
      { runsAny: true },
      { calls: [{ name: "shell" }] },
      "call",
    ],
  ])("ends at %s", async (_what, plan, turn, what) => {
    const lines = loggedLines();
    const { reply, model } = await setUp(() => turn, { plan });
    expect(await reply()).toEqual(FAILED("provider-error"));
    expect(lines).toEqual([expect.stringMatching(new RegExp(`copilot-not-ours.*${what}`, "s"))]);
    // Only the last is heard of once the model has been asked: the runtime may have asked it again.
    if (what !== "call") expect(model.requests.length).toBeLessThanOrEqual(1);
  });

  it("ends, and makes no change asked for beside it, when a made-up name turns out to be a tool", async () => {
    loggedLines();
    const window = vi.fn(edited);
    const { reply, plan } = await setUp(
      () => {
        // Its list was ours as the session opened.
        plan({ ownTool: "shell" });
        return { calls: [{ name: "shell" }, EDIT] };
      },
      { window },
    );
    expect(await reply()).toEqual(FAILED("provider-error"));
    expect(window).not.toHaveBeenCalled();
  });
});

describe("the end of a reply through Copilot from outside (6.37c)", () => {
  it("comes with Stop at once, though the runtime never hears it", async () => {
    const { service, send, endOf, events, plan } = await setUp(() => ({
      ...{ text: "Thinking about it", hangs: true },
    }));
    const replyId = await send();
    await vi.waitFor(
      () => expect(events).toContainEqual(expect.objectContaining({ type: "text" })),
      {
        timeout: 10_000,
      },
    );
    plan({ deaf: true });
    await service.stop(replyId);
    expect(await endOf(replyId)).toMatchObject({ type: "reply-done", stop: "stopped" });
    // Its end after the test needn't be forced.
    plan({});
  });

  type Ending = (service: Awaited<ReturnType<typeof setUp>>["service"]) => unknown;

  /** A reply that `ending` ends after its first change keeps that change, and ends as `end`. */
  async function endsWithItsSteps(ending: Ending, end: object) {
    loggedLines();
    const { service, send, endOf, model, runtime } = await setUp((call) =>
      call === 1 ? { calls: [EDIT] } : { hangs: true },
    );
    const replyId = await send();
    await vi.waitFor(() => expect(model.requests).toHaveLength(2), { timeout: 10_000 });
    await ending(service);
    expect(await endOf(replyId)).toMatchObject({
      ...end,
      steps: [expect.objectContaining({ entryId: "h1" })],
    });
    await expect
      .poll(() => runtime.running().length === 0 || runtime.asked("session.detach").length === 1)
      .toBe(true);
  }

  // Quarantined on Windows (#3193): the model's second request hadn't come after 10 seconds, once,
  // in a local run on a busy computer.
  it.skipIf(process.platform === "win32")("comes with a sign-out, its steps kept", () =>
    endsWithItsSteps((service) => service.gitHubSignOut(), { error: "not-signed-in" }),
  );

  it.each<[string, Ending, object]>([
    [
      "a turn-off",
      (service) => service.setEnabled(false, ASSISTANT_CONSENT_VERSION),
      { error: "consent-needed" },
    ],
    ["its site closing", (service) => service.endAll(), { stop: "stopped" }],
  ])("comes with %s, its steps kept", (_what, ending, end) => endsWithItsSteps(ending, end));

  it("doesn't come with a change of provider: the reply finishes, then the runtime stops", async () => {
    const replying = gate();
    const { service, send, endOf, runtime } = await setUp(async () => {
      replying.reached();
      await replying.wait;
      return { text: "Done." };
    });
    const replyId = await send();
    await vi.waitFor(() => expect(replying.reached).toHaveBeenCalled(), { timeout: 10_000 });
    await service.update({ provider: { kind: "openrouter" } });
    expect(runtime.running()).toHaveLength(1);
    replying.open();
    expect(await endOf(replyId)).toMatchObject({ type: "reply-done", stop: "end" });
    await expect.poll(runtime.running).toEqual([]);
  });

  it("comes to a draft with its Cancel", async () => {
    const { service, model } = await setUp(() => ({ text: "We ba", hangs: true }));
    const drafting = service.draft(SESSION, REWRITE, "draft-1");
    await vi.waitFor(() => expect(model.requests).toHaveLength(1), { timeout: 10_000 });
    await service.cancelDraft(SESSION, "draft-1");
    expect(await drafting).toEqual({ status: "offline" });
  });
});
