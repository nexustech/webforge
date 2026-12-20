import { describe, expect, it, vi } from "vitest";
import { assistantChannels } from "../shared/ipc/assistant.js";
import type { SaveVersionResult } from "../shared/ipc/versions.js";
import type { AssistantServiceOptions } from "./assistant/assistant-service.js";
import { assistantFeature } from "./assistant-feature.js";
import type { CredentialStore } from "./credential-store.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { fakePageWindow } from "./window-pages.test-helper.js";

const given = vi.hoisted(() => ({
  options: undefined as AssistantServiceOptions | undefined,
  /** The service's `endAll`, made afresh for each feature. */
  endAll: undefined as (() => void) | undefined,
}));
vi.mock("./assistant/assistant-service.js", () => ({
  createAssistantService: (options: AssistantServiceOptions) => {
    given.options = options;
    return { endAll: given.endAll };
  },
}));

const OPENING = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";

/** The assistant's service as registered, with Version History answering `saved`. */
function registered(saved: SaveVersionResult, page = fakePageWindow()) {
  const fake = fakeIpc();
  const tools = { connectAssistant: vi.fn(), cancel: vi.fn() };
  const endAll = vi.fn();
  given.endAll = endAll;
  // One window, its `webContents` the same object each time, as Electron's.
  const window = { webContents: Object.assign(page.window.webContents, { send: vi.fn() }) };
  const feature = assistantFeature({
    userData: "/no/such/folder",
    credentials: {} as CredentialStore,
    electron: () => ({ net: { fetch: vi.fn() }, shell: { openExternal: vi.fn() } }),
    window: () => window,
    site: { staleReason: () => "stale-session", projectId: () => "project" },
    tools,
    versions: { saveVersionBefore: async () => saved },
  });
  feature.register?.(fake.ipc, trustedSender);
  if (given.options === undefined) throw new Error("No service was made");
  return { options: given.options, channels: fake.channels(), tools, feature, endAll, page };
}

describe("assistantFeature (6.9a, #985)", () => {
  it("registers the assistant's calls once Electron is ready", () => {
    expect(registered({ status: "skipped" }).channels).toContain(assistantChannels.status.channel);
  });

  it("gives the conversation's safety version's id, or says one was held or failed", async () => {
    const version = { id: "v1" } as Extract<SaveVersionResult, { status: "saved" }>["version"];
    const save = (saved: SaveVersionResult) =>
      registered(saved).options.saveVersionBefore(OPENING, "Before the assistant's changes");

    expect(await save({ status: "saved", version })).toEqual({ status: "saved", versionId: "v1" });
    expect(await save({ status: "skipped" })).toEqual({ status: "held" });
    expect(await save({ status: "failed", reason: "unknown" })).toEqual({ status: "failed" });
  });

  it("asks for no project of a renderer loaded for another opening", () => {
    expect(registered({ status: "skipped" }).options.projectOf(OPENING)).toBeUndefined();
  });

  it("stops the assistant's own questions only, by its id", () => {
    const { options, tools } = registered({ status: "skipped" });
    options.cancelQuestions();
    expect(tools.cancel).toHaveBeenCalledWith("assistant");
  });
});

describe("the end of an opening's drafts and replies (#2671)", () => {
  it("ends them as the window reloads, closes or loses its renderer, once watched", () => {
    const { options, endAll, page } = registered({ status: "skipped" });
    // Not watched until a draft or a reply is asked for: the window's first load ends nothing.
    page.navigate();
    expect(endAll).not.toHaveBeenCalled();
    options.watchPage();
    options.watchPage();
    page.navigate({ isMainFrame: true, isSameDocument: true });
    page.navigate({ isMainFrame: false, isSameDocument: false });
    expect(endAll).not.toHaveBeenCalled();
    page.navigate();
    expect(endAll).toHaveBeenCalledTimes(1);
    page.fire("render-process-gone");
    page.fire("destroyed");
    expect(endAll).toHaveBeenCalledTimes(3);
  });

  it("ends them as the site closes, or another opens over it", () => {
    const { feature, endAll } = registered({ status: "skipped" });
    feature.site?.closed?.();
    expect(endAll).toHaveBeenCalledTimes(1);
  });
});
