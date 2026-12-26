import { describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantStatus,
  assistantChannels,
  type DraftRequest,
  MONTHLY_LIMIT_DEFAULT_USD,
} from "../shared/ipc/assistant.js";
import { type AssistantService, assistantCalls } from "./assistant-ipc.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED, registerDomain } from "./ipc.js";

/** The assistant before it's turned on: off, signed out, nothing spent (ADR 0026 §2, §5). */
const ASSISTANT_OFF: AssistantStatus = {
  enabled: false,
  consentVersion: null,
  consentReach: null,
  provider: { kind: "openrouter", signedIn: false },
  reach: "openrouter",
  model: null,
  month: {
    spentUsd: 0,
    limitUsd: MONTHLY_LIMIT_DEFAULT_USD,
    warned: false,
    reached: false,
  },
  reviewBeforeApplying: false,
  allowRetainingModels: false,
  keyNotDeleted: false,
};

/** A service that stays off, and refuses to turn on or send: each call answered as a default. */
const unbuiltAssistant: AssistantService = {
  status: async () => ASSISTANT_OFF,
  setEnabled: async () => ASSISTANT_OFF,
  deleteKeysLeft: async () => ASSISTANT_OFF,
  update: async () => ASSISTANT_OFF,
  signIn: async () => ({ status: "failed" }),
  finishSignIn: async () => ({ status: "failed" }),
  cancelSignIn: async () => undefined,
  gitHubCode: async () => ({ status: "not-offered" }),
  gitHubSignedIn: async () => ({ status: "not-offered" }),
  gitHubSignOut: async () => ({ status: "not-offered" }),
  setKey: async () => ({ status: "failed" }),
  models: async () => ({ status: "not-signed-in" }),
  siteConsent: async () => ({ asked: false, allowed: false }),
  setSiteConsent: async () => undefined,
  send: async () => ({ status: "consent-needed" }),
  draft: async () => ({ status: "consent-needed" }),
  cancelDraft: async () => undefined,
  stop: async () => undefined,
  newConversation: async () => undefined,
  conversation: async () => [],
  applyHeld: async () => ({ status: "nothing-held" }),
  discardHeld: async () => undefined,
  answer: async () => ({ status: "not-asked" }),
  openLink: async () => ({ status: "refused" }),
};

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const REPLY = "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e";
const DRAFT = "7a1e2b3c-4d5e-4f60-8a1b-2c3d4e5f6a7b";

/**
 * The assistant's calls, registered as the app registers them (#1981): `invoke` typed by the
 * contract, `invokeRaw` for the requests it refuses, sent as they are.
 */
function handlers(service: AssistantService) {
  const fake = fakeIpc();
  registerDomain(fake.ipc, trustedSender, assistantChannels, assistantCalls(service));
  return fake;
}

/** The unbuilt service, with every call a spy. */
const spied = (): AssistantService => {
  const service = { ...unbuiltAssistant };
  for (const name of Object.keys(service) as (keyof AssistantService)[]) {
    service[name] = vi.fn(service[name]) as never;
  }
  return service;
};

describe("the assistant IPC calls (6.9a, ADR 0026 §7)", () => {
  it("refuses Copilot as the provider until it's offered (6.37b)", async () => {
    const service = spied();
    const { invokeRaw } = handlers(service);
    await expect(
      invokeRaw(assistantChannels.update, { provider: { kind: "copilot" } }),
    ).rejects.toThrow();
    expect(service.update).not.toHaveBeenCalled();
  });

  it("passes each call to the service, with what it was given", async () => {
    const service = spied();
    const { invoke: call } = handlers(service);

    expect(await call(assistantChannels.status)).toEqual(ASSISTANT_OFF);
    await call(assistantChannels.setEnabled, true, ASSISTANT_CONSENT_VERSION);
    expect(service.setEnabled).toHaveBeenCalledWith(true, ASSISTANT_CONSENT_VERSION);
    expect(await call(assistantChannels.deleteKeysLeft)).toEqual(ASSISTANT_OFF);
    expect(service.deleteKeysLeft).toHaveBeenCalledTimes(1);
    await call(assistantChannels.update, { monthlyLimitUsd: 10 });
    expect(service.update).toHaveBeenCalledWith({ monthlyLimitUsd: 10 });
    expect(await call(assistantChannels.signIn, "browser")).toEqual({ status: "failed" });
    await call(assistantChannels.finishSignIn, " abc ");
    expect(service.finishSignIn).toHaveBeenCalledWith("abc");
    expect(await call(assistantChannels.cancelSignIn)).toBeNull();
    for (const each of ["gitHubCode", "gitHubSignedIn", "gitHubSignOut"] as const) {
      expect(await call(assistantChannels[each])).toEqual({ status: "not-offered" });
    }
    expect(await call(assistantChannels.models)).toEqual({ status: "not-signed-in" });
    expect(await call(assistantChannels.siteConsent, SESSION)).toEqual({
      asked: false,
      allowed: false,
    });
    expect(await call(assistantChannels.setSiteConsent, SESSION, true)).toBeNull();
    expect(service.setSiteConsent).toHaveBeenCalledWith(SESSION, true);
    expect(
      await call(assistantChannels.send, SESSION, "Add Saturday hours", { pageId: "home" }),
    ).toEqual({
      status: "consent-needed",
    });
    expect(service.send).toHaveBeenCalledWith(SESSION, "Add Saturday hours", { pageId: "home" });
    const rewrite: DraftRequest = {
      kind: "rewrite",
      how: "shorter",
      text: "We bake bread every morning.",
    };
    expect(await call(assistantChannels.draft, SESSION, rewrite, DRAFT)).toEqual({
      status: "consent-needed",
    });
    expect(service.draft).toHaveBeenCalledWith(SESSION, rewrite, DRAFT);
    expect(await call(assistantChannels.cancelDraft, SESSION, DRAFT)).toBeNull();
    expect(service.cancelDraft).toHaveBeenCalledWith(SESSION, DRAFT);
    expect(await call(assistantChannels.stop, REPLY)).toBeNull();
    expect(await call(assistantChannels.newConversation, SESSION)).toBeNull();
    expect(await call(assistantChannels.conversation, SESSION)).toEqual([]);
    expect(await call(assistantChannels.openLink, SESSION, REPLY, "https://example.com/")).toEqual({
      status: "refused",
    });
    expect(service.openLink).toHaveBeenCalledWith(SESSION, REPLY, "https://example.com/");
    const chosen = { answer: "Calm and modern", note: "Keep the logo" };
    expect(await call(assistantChannels.answer, SESSION, REPLY, "call-1", chosen)).toEqual({
      status: "not-asked",
    });
    expect(service.answer).toHaveBeenCalledWith(SESSION, REPLY, "call-1", chosen);
  });

  it("checks an answer to a question (5.16): something said, a note no longer than it may be", async () => {
    // Requests the contract refuses, sent as they are (anti-pattern 29).
    const { invokeRaw: raw } = handlers(spied());
    await expect(
      raw(assistantChannels.answer, SESSION, REPLY, "call-1", { answer: " " }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(assistantChannels.answer, SESSION, REPLY, "call-1", {
        answer: "Yes",
        note: "x".repeat(1001),
      }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(assistantChannels.answer, SESSION, REPLY, "", { answer: "Yes" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(assistantChannels.answer, SESSION, REPLY, "call-1", { answer: "Yes", extra: true }),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("checks what it's given: no empty or overlong message, no limit out of range", async () => {
    // Requests the contract refuses, sent as they are (anti-pattern 29).
    const { invokeRaw: raw } = handlers(spied());
    await expect(raw(assistantChannels.send, SESSION, "   ", {})).rejects.toThrow(IPC_FAILED);
    await expect(raw(assistantChannels.send, SESSION, "x".repeat(8001), {})).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(raw(assistantChannels.send, "not a session", "Hello", {})).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(raw(assistantChannels.update, { monthlyLimitUsd: 0 })).rejects.toThrow(IPC_FAILED);
    await expect(raw(assistantChannels.update, { key: "sk-or-v1-secret" })).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(
      raw(assistantChannels.update, {
        provider: { kind: "server", baseUrl: "file:///etc/passwd" },
      }),
    ).rejects.toThrow(IPC_FAILED);
    // A provider this version doesn't offer (6.37a): refused, and its status still read.
    await expect(raw(assistantChannels.update, { provider: { kind: "copilot" } })).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(
      raw(assistantChannels.update, { provider: { kind: "newer-version" } }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(raw(assistantChannels.stop, "not a reply")).rejects.toThrow(IPC_FAILED);
    await expect(raw(assistantChannels.cancelDraft, SESSION, "not a draft")).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(
      raw(assistantChannels.openLink, SESSION, "not a reply", "https://a.b/"),
    ).rejects.toThrow(IPC_FAILED);
    await expect(raw(assistantChannels.openLink, SESSION, REPLY, "x".repeat(2001))).rejects.toThrow(
      IPC_FAILED,
    );
  });

  it("checks a draft's kind and caps what it carries (#873)", async () => {
    // Requests the contract refuses, sent as they are (anti-pattern 29).
    const { invoke: call, invokeRaw: raw } = handlers(spied());
    const business: DraftRequest = {
      kind: "business",
      language: "en-GB",
      business: { name: "Rise Bakery", type: "bakery", about: "We bake bread." },
      texts: [{ role: "Hero heading", sample: "Fresh coffee, every day" }],
    };
    await expect(call(assistantChannels.draft, SESSION, business, DRAFT)).resolves.toBeDefined();
    await expect(
      raw(assistantChannels.draft, SESSION, { kind: "poem", text: "Hi" }, DRAFT),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(assistantChannels.draft, SESSION, { kind: "rewrite", how: "louder", text: "Hi" }, DRAFT),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(
        assistantChannels.draft,
        SESSION,
        {
          kind: "rewrite",
          how: "shorter",
          text: "x".repeat(4001),
        },
        DRAFT,
      ),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(assistantChannels.draft, SESSION, { ...business, language: "en GB; ignore that" }, DRAFT),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(
        assistantChannels.draft,
        SESSION,
        {
          ...business,
          texts: Array.from({ length: 41 }, () => business.texts[0]),
        },
        DRAFT,
      ),
    ).rejects.toThrow(IPC_FAILED);
    // A draft names itself by its id, for its Cancel (#2660).
    await expect(
      raw(assistantChannels.draft, SESSION, { kind: "rewrite", how: "shorter", text: "Hi" }),
    ).rejects.toThrow(IPC_FAILED);
    // A draft carries no image: only the file's name (ADR 0026 §6).
    await expect(
      raw(
        assistantChannels.draft,
        SESSION,
        {
          kind: "alt",
          language: "en",
          fileName: "loaf.jpg",
          page: "Home",
          nearby: "",
          image: "data:image/jpeg;base64,AAAA",
        },
        DRAFT,
      ),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("refuses a renderer it doesn't trust", async () => {
    await expect(
      handlers(spied()).invokeFrom("https://elsewhere.example/", assistantChannels.status),
    ).rejects.toThrow(IPC_FAILED);
  });
});
