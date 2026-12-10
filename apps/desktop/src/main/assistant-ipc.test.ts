import { describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantStatus,
  MONTHLY_LIMIT_DEFAULT_USD,
} from "../shared/ipc/assistant.js";
import { type IpcRequest, ipcContract } from "../shared/ipc-contract.js";
import { type AssistantService, registerAssistantHandlers } from "./assistant-ipc.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";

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
};

/** A service that stays off, and refuses to turn on or send: each call answered as a default. */
const unbuiltAssistant: AssistantService = {
  status: async () => ASSISTANT_OFF,
  setEnabled: async () => ASSISTANT_OFF,
  update: async () => ASSISTANT_OFF,
  signIn: async () => ({ status: "failed" }),
  finishSignIn: async () => ({ status: "failed" }),
  cancelSignIn: async () => undefined,
  setKey: async () => ({ status: "failed" }),
  models: async () => ({ status: "not-signed-in" }),
  siteConsent: async () => ({ asked: false, allowed: false }),
  setSiteConsent: async () => undefined,
  send: async () => ({ status: "consent-needed" }),
  draft: async () => ({ status: "consent-needed" }),
  stop: async () => undefined,
  newConversation: async () => undefined,
  conversation: async () => [],
  applyHeld: async () => ({ status: "nothing-held" }),
  discardHeld: async () => undefined,
  answer: async () => ({ status: "not-asked" }),
  openLink: async () => ({ status: "refused" }),
};

/** A draft the assistant is asked for, as the contract takes it. */
type Draft = IpcRequest<"assistantDraft">[1];

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const REPLY = "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e";

/**
 * The assistant's calls, registered as the app registers them (#1981): `invoke` typed by the
 * contract, `invokeRaw` for the requests it refuses, sent as they are.
 */
function handlers(service: AssistantService) {
  const fake = fakeIpc();
  registerAssistantHandlers(fake.ipc, trustedSender, service);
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
  it("passes each call to the service, with what it was given", async () => {
    const service = spied();
    const { invoke: call } = handlers(service);

    expect(await call(ipcContract.assistantStatus)).toEqual(ASSISTANT_OFF);
    await call(ipcContract.assistantSetEnabled, true, ASSISTANT_CONSENT_VERSION);
    expect(service.setEnabled).toHaveBeenCalledWith(true, ASSISTANT_CONSENT_VERSION);
    await call(ipcContract.assistantUpdate, { monthlyLimitUsd: 10 });
    expect(service.update).toHaveBeenCalledWith({ monthlyLimitUsd: 10 });
    expect(await call(ipcContract.assistantSignIn, "browser")).toEqual({ status: "failed" });
    await call(ipcContract.assistantFinishSignIn, " abc ");
    expect(service.finishSignIn).toHaveBeenCalledWith("abc");
    expect(await call(ipcContract.assistantCancelSignIn)).toBeNull();
    expect(await call(ipcContract.assistantModels)).toEqual({ status: "not-signed-in" });
    expect(await call(ipcContract.assistantSiteConsent, SESSION)).toEqual({
      asked: false,
      allowed: false,
    });
    expect(await call(ipcContract.assistantSetSiteConsent, SESSION, true)).toBeNull();
    expect(service.setSiteConsent).toHaveBeenCalledWith(SESSION, true);
    expect(
      await call(ipcContract.assistantSend, SESSION, "Add Saturday hours", { pageId: "home" }),
    ).toEqual({
      status: "consent-needed",
    });
    expect(service.send).toHaveBeenCalledWith(SESSION, "Add Saturday hours", { pageId: "home" });
    const rewrite: Draft = {
      kind: "rewrite",
      how: "shorter",
      text: "We bake bread every morning.",
    };
    expect(await call(ipcContract.assistantDraft, SESSION, rewrite)).toEqual({
      status: "consent-needed",
    });
    expect(service.draft).toHaveBeenCalledWith(SESSION, rewrite);
    expect(await call(ipcContract.assistantStop, REPLY)).toBeNull();
    expect(await call(ipcContract.assistantNewConversation, SESSION)).toBeNull();
    expect(await call(ipcContract.assistantConversation, SESSION)).toEqual([]);
    expect(
      await call(ipcContract.assistantOpenLink, SESSION, REPLY, "https://example.com/"),
    ).toEqual({
      status: "refused",
    });
    expect(service.openLink).toHaveBeenCalledWith(SESSION, REPLY, "https://example.com/");
    const chosen = { answer: "Calm and modern", note: "Keep the logo" };
    expect(await call(ipcContract.assistantAnswer, SESSION, REPLY, "call-1", chosen)).toEqual({
      status: "not-asked",
    });
    expect(service.answer).toHaveBeenCalledWith(SESSION, REPLY, "call-1", chosen);
  });

  it("checks an answer to a question (5.16): something said, a note no longer than it may be", async () => {
    // Requests the contract refuses, sent as they are (anti-pattern 29).
    const { invokeRaw: raw } = handlers(spied());
    await expect(
      raw(ipcContract.assistantAnswer, SESSION, REPLY, "call-1", { answer: " " }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantAnswer, SESSION, REPLY, "call-1", {
        answer: "Yes",
        note: "x".repeat(1001),
      }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantAnswer, SESSION, REPLY, "", { answer: "Yes" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantAnswer, SESSION, REPLY, "call-1", { answer: "Yes", extra: true }),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("checks what it's given: no empty or overlong message, no limit out of range", async () => {
    // Requests the contract refuses, sent as they are (anti-pattern 29).
    const { invokeRaw: raw } = handlers(spied());
    await expect(raw(ipcContract.assistantSend, SESSION, "   ", {})).rejects.toThrow(IPC_FAILED);
    await expect(raw(ipcContract.assistantSend, SESSION, "x".repeat(8001), {})).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(raw(ipcContract.assistantSend, "not a session", "Hello", {})).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(raw(ipcContract.assistantUpdate, { monthlyLimitUsd: 0 })).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(raw(ipcContract.assistantUpdate, { key: "sk-or-v1-secret" })).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(
      raw(ipcContract.assistantUpdate, {
        provider: { kind: "server", baseUrl: "file:///etc/passwd" },
      }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(raw(ipcContract.assistantStop, "not a reply")).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantOpenLink, SESSION, "not a reply", "https://a.b/"),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantOpenLink, SESSION, REPLY, "x".repeat(2001)),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("checks a draft's kind and caps what it carries (#873)", async () => {
    // Requests the contract refuses, sent as they are (anti-pattern 29).
    const { invoke: call, invokeRaw: raw } = handlers(spied());
    const business: Draft = {
      kind: "business",
      language: "en-GB",
      business: { name: "Rise Bakery", type: "bakery", about: "We bake bread." },
      texts: [{ role: "Hero heading", sample: "Fresh coffee, every day" }],
    };
    await expect(call(ipcContract.assistantDraft, SESSION, business)).resolves.toBeDefined();
    await expect(
      raw(ipcContract.assistantDraft, SESSION, { kind: "poem", text: "Hi" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantDraft, SESSION, { kind: "rewrite", how: "louder", text: "Hi" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantDraft, SESSION, {
        kind: "rewrite",
        how: "shorter",
        text: "x".repeat(4001),
      }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantDraft, SESSION, { ...business, language: "en GB; ignore that" }),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      raw(ipcContract.assistantDraft, SESSION, {
        ...business,
        texts: Array.from({ length: 41 }, () => business.texts[0]),
      }),
    ).rejects.toThrow(IPC_FAILED);
    // A draft carries no image: only the file's name (ADR 0026 §6).
    await expect(
      raw(ipcContract.assistantDraft, SESSION, {
        kind: "alt",
        language: "en",
        fileName: "loaf.jpg",
        page: "Home",
        nearby: "",
        image: "data:image/jpeg;base64,AAAA",
      }),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("refuses a renderer it doesn't trust", async () => {
    await expect(
      handlers(spied()).invokeFrom("https://elsewhere.example/", ipcContract.assistantStatus),
    ).rejects.toThrow(IPC_FAILED);
  });
});
