import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import type { Assistant } from "./assistant-service.js";
import { ACCOUNT_FILE } from "./copilot/fake-runtime-process.test-helper.js";
import type { CopilotHolder } from "./copilot-holder.js";
import { COPILOT_TOKEN, copilotService } from "./copilot-service.test-helper.js";
import { noNetwork } from "./fake-github.test-helper.js";

/** The runtime's module as loaded: what a sign-out, a turn-off or quitting must not load. */
const loaded = vi.hoisted(() => ({ runtime: 0 }));
vi.mock("./copilot/runtime.js", async (original) => {
  loaded.runtime += 1;
  return original();
});

const MODELS = [
  {
    id: "model-a",
    name: "Model A",
    vendor: "Acme",
    capabilities: { supports: { toolCalls: true } },
    billing: { multiplier: 1 },
  },
  { id: "model-b", name: "Model B", capabilities: {} },
  { id: "model-c", name: "Model C", vendor: "", capabilities: {} },
  { id: "model-d", name: "Model D", vendor: "D".repeat(101), capabilities: {} },
  { id: "off", name: "Off", capabilities: {}, policy: { state: "disabled" } },
  { id: "no-tools", name: "No tools", capabilities: { supports: { toolCalls: false } } },
  { name: "No id" },
];

/** The service with Copilot chosen: its lists are `MODELS`, unless a test's plan says otherwise. */
const setUp = (given: Parameters<typeof copilotService>[1] = {}) =>
  copilotService((dir) => createCredentialStore(join(dir, "credentials.json"), reversingCipher()), {
    plan: { models: MODELS },
    ...given,
  });

const model = (id: string, name: string, maker: string | null) => ({
  ...{ id, name, maker, tested: false, zdr: false },
  ...{ perReplyUsd: null, pricey: false },
});

describe("Copilot's models (6.37c)", () => {
  it("are those the person's subscription lists and the assistant can use, with no price", async () => {
    const { service, runtime } = await setUp();
    expect(await service.models()).toEqual({
      status: "ok",
      models: [
        model("model-a", "Model A", "Acme"),
        model("model-b", "Model B", null),
        // A vendor the window's list can't hold costs neither the model nor the list.
        model("model-c", "Model C", null),
        model("model-d", "Model D", null),
      ],
    });
    // The token goes as that one call's parameter, and nowhere else the program can be asked for.
    expect(runtime.asked("models.list")).toEqual([{ gitHubToken: COPILOT_TOKEN }]);
    expect(JSON.stringify(runtime.starts())).not.toContain(MARKER);
  });

  it("start the runtime at the first need, and not with the service", async () => {
    const { service, copilot, runtime } = await setUp();
    await service.status();
    await copilot.sweep();
    expect(runtime.starts()).toEqual([]);
    await Promise.all([service.models(), service.models()]);
    await service.models();
    expect(runtime.starts()).toHaveLength(1);
  });

  it("ask for no token and start nothing without the consent, whatever's kept", async () => {
    const { service, credentials, runtime } = await setUp({ consent: false });
    const read = vi.spyOn(credentials, "get");
    expect(await service.models()).toEqual({ status: "consent-needed" });
    expect(read).not.toHaveBeenCalledWith(COPILOT_KEY);
    expect(runtime.starts()).toEqual([]);
  });

  it("ask nothing after a turn-off that couldn't delete the pair", async () => {
    loggedLines();
    const { service, credentials, runtime } = await setUp();
    vi.spyOn(credentials, "delete").mockRejectedValue(new Error("locked"));
    await expect(service.setEnabled(false, ASSISTANT_CONSENT_VERSION)).rejects.toThrow("locked");
    expect(await credentials.has(COPILOT_KEY)).toBe(true);
    expect(await service.models()).toEqual({ status: "consent-needed" });
    expect(runtime.asked("models.list")).toEqual([]);
  });

  /** A list being asked for, its token on its way from GitHub until `answer`. */
  async function awaitingToken() {
    const set = await setUp({ hoursLeft: 0 });
    const { promise, resolve } = Promise.withResolvers<Response>();
    set.gitHub.once(() => promise);
    const listing = set.service.models();
    await vi.waitFor(() => expect(set.gitHub.asked).toEqual(["refresh"]));
    const answer = () =>
      resolve(
        Response.json({
          access_token: `${MARKER}-access-1`,
          expires_in: 28_800,
          refresh_token: `${MARKER}-refresh-1`,
        }),
      );
    return { ...set, listing, answer };
  }

  it("start nothing once another provider is chosen, for a list asked for before it", async () => {
    const { service, runtime, listing, answer } = await awaitingToken();
    await service.update({ provider: { kind: "openrouter" } });
    answer();
    expect((await listing).status).not.toBe("ok");
    expect(runtime.starts()).toEqual([]);
  });

  it("use no token GitHub gives after a turn-off that couldn't delete the pair", async () => {
    loggedLines();
    const { service, credentials, runtime, listing, answer } = await awaitingToken();
    vi.spyOn(credentials, "delete").mockRejectedValue(new Error("locked"));
    const turningOff = expect(service.setEnabled(false, ASSISTANT_CONSENT_VERSION)).rejects.toThrow(
      "locked",
    );
    await vi.waitFor(async () => expect((await service.status()).enabled).toBe(false));
    answer();
    expect(await listing).toEqual({ status: "consent-needed" });
    await turningOff;
    expect(runtime.starts()).toEqual([]);
  });

  it("say nothing more to GitHub of a token once turned off, when the list fails after it", async () => {
    loggedLines();
    const { service, credentials, gitHub, runtime } = await setUp({ plan: { models: "hangs" } });
    vi.spyOn(credentials, "delete").mockRejectedValue(new Error("locked"));
    const listing = service.models();
    await vi.waitFor(() => expect(runtime.asked("models.list")).toHaveLength(1));
    await expect(service.setEnabled(false, ASSISTANT_CONSENT_VERSION)).rejects.toThrow("locked");
    // The turn-off stops the runtime, which ends the call.
    expect(await listing).toEqual({ status: "consent-needed" });
    expect(gitHub.asked).toEqual([]);
  });

  it("say so when signed out, with nothing started", async () => {
    const { service, runtime } = await setUp({ signedIn: false });
    expect(await service.models()).toEqual({ status: "not-signed-in" });
    expect(runtime.starts()).toEqual([]);
  });

  it("keep the sign-in when the list is refused and GitHub still takes the token", async () => {
    const lines = loggedLines();
    const { service, gitHub, credentials } = await setUp({ plan: { models: "refused" } });
    gitHub.once(() => new Response("", { status: 200 }));
    expect(await service.models()).toEqual({ status: "provider-error" });
    expect(gitHub.asked).toEqual(["limits"]);
    expect(await credentials.has(COPILOT_KEY)).toBe(true);
    expect(lines).toEqual([expect.stringContaining("copilot-models")]);
    expect(lines.join("")).not.toMatch(new RegExp(`MADE-UP|${MARKER}`));
  });

  it("offer to sign in again once GitHub refuses the token and its refresh", async () => {
    loggedLines();
    const { service, gitHub, credentials, runtime } = await setUp({ plan: { models: "refused" } });
    // Nothing this GitHub knows: as after the permission was removed there.
    expect(await service.models()).toEqual({ status: "not-signed-in" });
    expect(gitHub.asked).toEqual(["limits", "refresh"]);
    expect(await credentials.has(COPILOT_KEY)).toBe(false);
    // Its sign-in gone, the runtime goes too.
    await expect.poll(runtime.running).toEqual([]);
  });

  it("say there's no network", async () => {
    loggedLines();
    const { service, gitHub, credentials } = await setUp({ plan: { models: "refused" } });
    gitHub.once(noNetwork);
    expect(await service.models()).toEqual({ status: "offline" });
    expect(await credentials.has(COPILOT_KEY)).toBe(true);
  });

  it("fail when the runtime can't start", async () => {
    loggedLines();
    const { service } = await setUp({ plan: { start: "exits" } });
    expect(await service.models()).toEqual({ status: "failed" });
  });
});

describe("the end of Copilot's runtime (6.37c)", () => {
  it.each<[string, (service: Assistant, copilot: CopilotHolder) => unknown]>([
    ["a sign-out", (service) => service.gitHubSignOut()],
    ["a turn-off", (service) => service.setEnabled(false, ASSISTANT_CONSENT_VERSION)],
    ["another provider", (service) => service.update({ provider: { kind: "openrouter" } })],
    ["quitting", (_service, copilot) => copilot.stop()],
  ])("comes at once with %s, and takes its folder", async (_what, ending) => {
    const { service, copilot, runtime, dir } = await setUp();
    await service.models();
    expect(runtime.running()).toHaveLength(1);
    await ending(service, copilot);
    await expect.poll(runtime.running).toEqual([]);
    await expect.poll(() => readdirSync(join(dir, "copilot-runs"))).toEqual([]);
  });

  it("loads none of the runtime's code when none was started", async () => {
    const { service, copilot, runtime } = await setUp();
    const before = loaded.runtime;
    vi.resetModules();
    await service.update({ provider: { kind: "openrouter" } });
    await service.gitHubSignOut();
    await service.setEnabled(false, ASSISTANT_CONSENT_VERSION);
    await copilot.stop();
    expect(loaded.runtime).toBe(before);
    expect(runtime.starts()).toEqual([]);
  });

  it("has removed who was signed in by the time a quit goes on", async () => {
    const { service, copilot, dir } = await setUp();
    await service.models();
    const [run = ""] = readdirSync(join(dir, "copilot-runs"));
    expect(existsSync(accountIn(dir, run))).toBe(true);
    await copilot.stop();
    // Not waited for here: Webforge ends as the stop does (`app-lifecycle.ts`).
    expect(readdirSync(join(dir, "copilot-runs"))).toEqual([]);
  });
});

/** Where the runtime of the run `name` writes who is signed in. */
const accountIn = (dir: string, name: string) =>
  join(dir, "copilot-runs", name, "cache", "copilot", ACCOUNT_FILE);

/** Leaves a run's folder in the app's data, as a crash does, with who was signed in. */
function crashLeft(dir: string): string {
  const file = accountIn(dir, "left");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify({ login: "made-up-person" }));
  return file;
}

describe("what a crash left of Copilot's runtime (6.37c)", () => {
  it.each<[string, Parameters<typeof setUp>[0], (service: Assistant) => unknown]>([
    ["Copilot still chosen", {}, () => undefined],
    ["the person signed out", { signedIn: false }, () => undefined],
    ["Copilot not offered", { offered: false }, () => undefined],
    [
      "another provider chosen",
      {},
      (service) => service.update({ provider: { kind: "openrouter" } }),
    ],
    ["the assistant turned off", { signedIn: false, consent: false }, () => undefined],
  ])("goes at Webforge's next start with %s, starting nothing", async (_what, given, before) => {
    const { service, copilot, runtime, dir } = await setUp(given);
    await before(service);
    crashLeft(dir);
    await copilot.sweep();
    expect(readdirSync(join(dir, "copilot-runs"))).toEqual([]);
    expect(runtime.starts()).toEqual([]);
  });

  it.each<[string, (service: Assistant) => unknown]>([
    ["a sign-out", (service) => service.gitHubSignOut()],
    ["a turn-off", (service) => service.setEnabled(false, ASSISTANT_CONSENT_VERSION)],
  ])("goes at once with %s, though the start's own removal has been", async (_what, ending) => {
    const { service, copilot, dir } = await setUp();
    await copilot.sweep();
    // As one Windows held at the start: still there after it.
    crashLeft(dir);
    await service.models();
    expect(readdirSync(join(dir, "copilot-runs"))).toHaveLength(2);
    await ending(service);
    await expect.poll(() => readdirSync(join(dir, "copilot-runs"))).toEqual([]);
  });
});

describe("Copilot while it isn't offered (6.37c)", () => {
  it("reads as a provider only a newer version knows, and asks nothing", async () => {
    const { service, gitHub, runtime } = await setUp({ offered: false });
    expect(await service.status()).toMatchObject({
      enabled: false,
      provider: { kind: "newer-version" },
      reach: "newer-version",
    });
    expect(await service.models()).toEqual({ status: "consent-needed" });
    expect(gitHub.asked).toEqual([]);
    expect(runtime.starts()).toEqual([]);
  });
});
