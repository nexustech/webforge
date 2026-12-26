import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_CONSENT_VERSION,
  assistantChannels,
  type DraftRequest,
} from "../shared/ipc/assistant.js";
import type { AssistantFeatureDeps } from "./assistant/assistant-part.js";
import { fakeRuntime } from "./assistant/copilot/fake-runtime.test-helper.js";
import { chooseCopilot, signInToCopilot } from "./assistant/copilot-service.test-helper.js";
import { httpModel } from "./assistant/engines.test-helper.js";
import { assistantFeature } from "./assistant-feature.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { loggedLines } from "./log-capture.test-helper.js";

// What happens while the assistant's service loads, at its first call (#2884): through the feature's
// registered calls and hooks, with the real service and holder of Copilot's runtime.

const given = vi.hoisted(() => ({
  runtime: (): string => "",
  /** Held, so the removal of what a crash left is still going on. */
  sweeping: undefined as Promise<void> | undefined,
}));
vi.mock("./assistant/assistant-providers.js", async (original) => ({
  ...(await original<typeof import("./assistant/assistant-providers.js")>()),
  COPILOT_OFFERED: true,
}));
vi.mock("./assistant/copilot/runtime-path.js", () => ({ runtimePath: () => given.runtime() }));
vi.mock("./assistant/copilot/run-folder.js", async (original) => {
  const real = await original<typeof import("./assistant/copilot/run-folder.js")>();
  return {
    ...real,
    sweepRunFolders: async (userData: string) => {
      await given.sweeping;
      await real.sweepRunFolders(userData);
    },
  };
});

const tempDir = tempDirFactory("webforge-assistant-load-");
const open: ReturnType<typeof assistantFeature>[] = [];
afterEach(async () => {
  given.sweeping = undefined;
  await Promise.all(open.splice(0).map((feature) => feature.quit?.()));
});

const FIRST = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const NEXT = "2d3e4f5a-6b7c-4d8e-9fa0-b1c2d3e4f5a6";
const REWRITE: DraftRequest = { kind: "rewrite", how: "shorter", text: "We bake every day." };

/** Webforge started again over the data of a run that turned the assistant on, for `provider`. */
async function startedAgain(provider: "lmstudio" | "copilot") {
  const root = tempDir();
  const keys = new Map<string, string>();
  const credentials: AssistantFeatureDeps["credentials"] = {
    get: async (key) => keys.get(key) ?? null,
    has: async (key) => keys.has(key),
    names: async (prefix) => [...keys.keys()].filter((key) => key.startsWith(prefix)),
    set: async (key, secret) => {
      keys.set(key, secret);
    },
    delete: async (key) => {
      keys.delete(key);
    },
  };
  const model = httpModel(() => ({ text: "We bake daily." }));
  const fetchFn = vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
    if (String(url).includes("github.com")) return new Response("", { status: 503 });
    return model.fetchFn(url, init);
  });
  const runtime = fakeRuntime(join(root, "program"), {
    models: [{ id: "model-a", name: "Model A", capabilities: { supports: { toolCalls: true } } }],
  });
  given.runtime = runtime.path;
  /** The opening whose site is open now. */
  const site = { open: FIRST };
  const start = (load?: Parameters<typeof assistantFeature>[1]) => {
    const fake = fakeIpc();
    const feature = assistantFeature(
      {
        userData: root,
        credentials,
        electron: () => ({ net: { fetch: fetchFn }, shell: { openExternal: vi.fn() } }),
        window: () => undefined,
        site: {
          staleReason: (session) => (session === site.open ? undefined : "stale-session"),
          projectId: () => "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
        },
        tools: { connectAssistant: vi.fn(), cancel: vi.fn() },
        versions: { saveVersionBefore: async () => ({ status: "skipped" }) },
      },
      load,
    );
    feature.register?.(fake.ipc, trustedSender);
    open.push(feature);
    return { feature, invoke: fake.invoke };
  };

  const before = start();
  await before.invoke(assistantChannels.setEnabled, true, ASSISTANT_CONSENT_VERSION);
  await before.invoke(assistantChannels.update, { provider: { kind: "lmstudio" } });
  await before.invoke(assistantChannels.setEnabled, true, ASSISTANT_CONSENT_VERSION);
  await before.invoke(assistantChannels.models);
  await before.invoke(assistantChannels.update, { modelId: "model-a" });
  if (provider === "copilot") {
    chooseCopilot(root);
    await signInToCopilot(credentials);
  }

  /** Each load, for the test to let go on or fail. */
  const loads: PromiseWithResolvers<void>[] = [];
  const now = start(async () => {
    const gate = Promise.withResolvers<void>();
    loads.push(gate);
    await gate.promise;
    return import("./assistant/assistant-part.js");
  });
  /** What the last load started waits for. */
  const loaded = () => loads.at(-1)?.resolve();
  const draft = (session = FIRST) =>
    now.invoke(assistantChannels.draft, session, REWRITE, randomUUID());
  return { ...now, loads, loaded, draft, runtime, site };
}

describe("the assistant's load (#2884)", () => {
  it("is none of a start, a site's close, the page's going or a quit", async () => {
    const { feature, loads } = await startedAgain("lmstudio");
    feature.started?.();
    feature.site?.closed?.();
    feature.page?.loading?.();
    feature.page?.gone?.();
    await feature.closing?.();
    await feature.quit?.();
    expect(loads).toHaveLength(0);
  });

  it("ends what the page that went asked for during it, and not what the next one asks", async () => {
    const { feature, invoke, loads, loaded, draft } = await startedAgain("lmstudio");
    const ended = draft();
    const sent = invoke(assistantChannels.send, FIRST, "Make it blue", {});
    const code = invoke(assistantChannels.gitHubCode);
    feature.page?.loading?.();
    const next = draft();
    loaded();
    expect(await ended).toEqual({ status: "offline" });
    expect(await sent).toEqual({ status: "offline" });
    expect(await code).toEqual({ status: "cancelled" });
    expect(await next).toMatchObject({ status: "ok", texts: ["We bake daily."] });
    expect(loads).toHaveLength(1);
  });

  it("ends what the site that closed asked for during it, and not what the next one asks", async () => {
    const { feature, loaded, draft, site } = await startedAgain("lmstudio");
    const ended = draft();
    feature.site?.closed?.();
    site.open = NEXT;
    const next = draft(NEXT);
    loaded();
    expect(await ended).toEqual({ status: "no-site" });
    expect(await next).toMatchObject({ status: "ok" });
  });

  it("keeps a turn-off sent just before the page went", async () => {
    const { feature, invoke, loaded } = await startedAgain("lmstudio");
    const off = invoke(assistantChannels.setEnabled, false, ASSISTANT_CONSENT_VERSION);
    feature.page?.loading?.();
    loaded();
    expect((await off).enabled).toBe(false);
    expect((await invoke(assistantChannels.status)).enabled).toBe(false);
  });

  it("that fails is the calls' own failure, and the next call loads it again", async () => {
    loggedLines();
    const { feature, invoke, loads, loaded } = await startedAgain("lmstudio");
    const failing = expect(invoke(assistantChannels.status)).rejects.toThrow();
    feature.page?.loading?.();
    loads[0]?.reject(new Error("No file"));
    await failing;
    // With nothing asked for since, the page's going starts no load.
    feature.page?.gone?.();
    expect(loads).toHaveLength(1);
    const next = invoke(assistantChannels.status);
    loaded();
    expect((await next).enabled).toBe(true);
    expect(loads).toHaveLength(2);
  });

  it("starts no runtime of Copilot's for a list that waited on it as Webforge quit", async () => {
    loggedLines();
    const { feature, invoke, loaded, runtime } = await startedAgain("copilot");
    const listing = invoke(assistantChannels.models);
    await feature.closing?.();
    await feature.quit?.();
    loaded();
    expect((await listing).status).not.toBe("ok");
    expect(runtime.starts()).toEqual([]);
  });

  it("has Copilot's runtime wait for the start's own removal of what a crash left", async () => {
    const { feature, invoke, loaded, runtime } = await startedAgain("copilot");
    const { promise, resolve } = Promise.withResolvers<void>();
    given.sweeping = promise;
    feature.started?.();
    // Only the start's removal is held: one of the service's own would be over at once.
    await new Promise((done) => setTimeout(done, 20));
    given.sweeping = undefined;
    const listing = invoke(assistantChannels.models);
    loaded();
    expect(await Promise.race([listing, new Promise((done) => setTimeout(done, 1_000))])).toBe(
      undefined,
    );
    expect(runtime.starts()).toEqual([]);
    resolve();
    expect((await listing).status).toBe("ok");
  });
});
