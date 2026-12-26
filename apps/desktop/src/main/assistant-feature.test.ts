import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assistantChannels, type DraftRequest } from "../shared/ipc/assistant.js";
import type { SaveVersionResult } from "../shared/ipc/versions.js";
import type { AssistantServiceOptions } from "./assistant/assistant-service.js";
import type { CopilotHolder } from "./assistant/copilot-holder.js";
import { assistantFeature } from "./assistant-feature.js";
import type { FileCredentialStore } from "./credential-store.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";

const given = vi.hoisted(() => ({
  options: undefined as AssistantServiceOptions | undefined,
  /** The holder of Copilot's runtime the feature made last. */
  copilot: undefined as Pick<CopilotHolder, "sweep" | "stop"> | undefined,
  /** The service the feature made last: what ends what's under way. */
  service: undefined as
    | {
        readonly endAll: () => void;
        readonly endGitHubSignIn: () => void;
      }
    | undefined,
}));
vi.mock("./assistant/assistant-service.js", () => ({
  createAssistantService: (options: AssistantServiceOptions) => {
    given.options = options;
    // A site that's no longer open: each call answers at once.
    given.service = {
      endAll: vi.fn(),
      endGitHubSignIn: vi.fn(),
    };
    return {
      ...given.service,
      status: vi.fn(async () => undefined),
      send: vi.fn(async () => ({ status: "no-site" })),
      draft: vi.fn(async () => ({ status: "no-site" })),
    };
  },
}));

vi.mock("./assistant/copilot-holder.js", () => ({
  createCopilotHolder: () => {
    given.copilot = { sweep: vi.fn(async () => undefined), stop: vi.fn(async () => undefined) };
    return given.copilot;
  },
}));

/** The label OpenRouter's sign-in was given for its key: the real one starts a server for it. */
const signInWith = vi.hoisted(() => ({ keyLabel: (): string => "" }));
vi.mock("./assistant/openrouter-sign-in.js", () => ({
  createOpenRouterSignIn: ({ keyLabel }: { readonly keyLabel: () => string }) => {
    signInWith.keyLabel = keyLabel;
    return { start: vi.fn(), finishWithCode: vi.fn(), cancel: vi.fn() };
  },
}));

const OPENING = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
const REWRITE: DraftRequest = { kind: "rewrite", how: "shorter", text: "We bake every day." };

/** The assistant as registered and loaded, with Version History answering `saved`. */
async function registered(saved: SaveVersionResult) {
  const fake = fakeIpc();
  const tools = { connectAssistant: vi.fn(), cancel: vi.fn() };
  const window = { webContents: { send: vi.fn() } };
  const feature = assistantFeature({
    userData: "/no/such/folder",
    credentials: {} as FileCredentialStore,
    electron: () => ({ net: { fetch: vi.fn() }, shell: { openExternal: vi.fn() } }),
    window: () => window,
    site: { staleReason: () => "stale-session", projectId: () => "project" },
    tools,
    versions: { saveVersionBefore: async () => saved },
  });
  feature.register?.(fake.ipc, trustedSender);
  // The first call loads it, whatever it answers. What a load meets is in `assistant-load.test.ts`.
  await fake.invoke(assistantChannels.draft, OPENING, REWRITE, randomUUID());
  if (given.options === undefined || given.service === undefined || given.copilot === undefined) {
    throw new Error("No service was made");
  }
  return {
    options: given.options,
    channels: fake.channels(),
    tools,
    feature,
    endAll: vi.mocked(given.service.endAll),
    endGitHubSignIn: vi.mocked(given.service.endGitHubSignIn),
    copilot: given.copilot,
    fake,
  };
}

describe("assistantFeature (6.9a, #985)", () => {
  it("registers the assistant's calls once Electron is ready", async () => {
    expect((await registered({ status: "skipped" })).channels).toContain(
      assistantChannels.status.channel,
    );
  });

  it("gives the conversation's safety version's id, or says one was held or failed", async () => {
    const version = { id: "v1" } as Extract<SaveVersionResult, { status: "saved" }>["version"];
    const save = async (saved: SaveVersionResult) =>
      (await registered(saved)).options.saveVersionBefore(
        OPENING,
        "Before the assistant's changes",
      );

    expect(await save({ status: "saved", version })).toEqual({ status: "saved", versionId: "v1" });
    expect(await save({ status: "skipped" })).toEqual({ status: "held" });
    expect(await save({ status: "failed", reason: "unknown" })).toEqual({ status: "failed" });
  });

  it("asks for no project of a renderer loaded for another opening", async () => {
    expect((await registered({ status: "skipped" })).options.projectOf(OPENING)).toBeUndefined();
  });

  it("stops the assistant's own questions only, by its id", async () => {
    const { options, tools } = await registered({ status: "skipped" });
    options.cancelQuestions();
    expect(tools.cancel).toHaveBeenCalledWith("assistant");
  });
});

describe("a sign-in to GitHub (6.37b)", () => {
  it("isn't offered yet", async () => {
    expect((await registered({ status: "skipped" })).options.gitHub.offered).toBe(false);
  });

  it("ends with the window's page, which shows its code, and not with a site", async () => {
    const { feature, endGitHubSignIn } = await registered({ status: "skipped" });
    feature.site?.closed?.();
    expect(endGitHubSignIn).not.toHaveBeenCalled();
    feature.page?.loading?.();
    feature.page?.gone?.();
    expect(endGitHubSignIn).toHaveBeenCalledTimes(2);
  });
});

describe("Copilot's runtime (6.37c)", () => {
  it("has what a crash left swept once the window is open, and stops as Webforge quits", async () => {
    const { feature, copilot } = await registered({ status: "skipped" });
    expect(copilot.sweep).not.toHaveBeenCalled();
    feature.started?.();
    expect(copilot.sweep).toHaveBeenCalledTimes(1);
    // Never waited for before the site closes: only once it has.
    vi.mocked(copilot.stop).mockReturnValueOnce(new Promise(() => undefined));
    await feature.closing?.();
    expect(copilot.stop).toHaveBeenCalledTimes(1);
    // Then waited for: the run's folder, which says who is signed in, goes before Webforge does.
    const { promise: folderGone, resolve } = Promise.withResolvers<void>();
    vi.mocked(copilot.stop).mockReturnValueOnce(folderGone);
    const quit = vi.fn();
    const quitting = Promise.resolve(feature.quit?.()).then(quit);
    await new Promise((done) => setImmediate(done));
    expect(copilot.stop).toHaveBeenCalledTimes(2);
    expect(quit).not.toHaveBeenCalled();
    resolve();
    await quitting;
  });
});

describe("the end of an opening's drafts and replies (#2671)", () => {
  it("ends them as the window's page loads again or goes, a draft or a reply asked for or not (#2682)", async () => {
    const { feature, endAll, fake } = await registered({ status: "skipped" });
    // Which loads count is `watchPage`'s; the window tells every feature's `page` (app.test.ts).
    feature.page?.loading?.();
    expect(endAll).toHaveBeenCalledTimes(1);
    await fake.invoke(assistantChannels.draft, OPENING, REWRITE, randomUUID());
    await fake.invoke(assistantChannels.send, OPENING, "Make the header blue", {});
    feature.page?.loading?.();
    feature.page?.gone?.();
    expect(endAll).toHaveBeenCalledTimes(3);
  });

  it("ends them as the site closes, or another opens over it", async () => {
    const { feature, endAll } = await registered({ status: "skipped" });
    feature.site?.closed?.();
    expect(endAll).toHaveBeenCalledTimes(1);
  });
});

describe("the label of an OpenRouter key (#2783)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  // Last in the file, and keep it last: on Windows, Node stays in the stubbed time zone after
  // `unstubAllEnvs` deletes TZ (see `local-day.test.ts`).
  it("has the day on this computer, not UTC's", async () => {
    vi.stubEnv("TZ", "Pacific/Auckland");
    vi.useFakeTimers({ now: new Date("2026-10-28T11:00:00Z") });
    await registered({ status: "skipped" });
    expect(signInWith.keyLabel()).toBe("Webforge, 2026-10-29");
  });
});
