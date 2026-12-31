import { isMessageKey, t } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import { ASSISTANT_ERRORS, type AssistantStatus } from "../../shared/ipc/assistant.js";
import { errorActions, errorMessage, laterPartMessage } from "./error-actions.js";

type Provider = AssistantStatus["provider"];

const OPENROUTER: Provider = { kind: "openrouter", signedIn: true };

/** Another server on the internet, then each kind on this computer or the local network. */
const INTERNET: Provider = {
  kind: "server",
  baseUrl: "https://ai.example.com/v1",
  hasKey: true,
  onLocalNetwork: false,
};
const NEARBY = {
  lmstudio: { kind: "lmstudio", baseUrl: "http://192.168.1.101:1234/v1", onLocalNetwork: true },
  ollama: { kind: "ollama", baseUrl: "http://localhost:11434/v1", onLocalNetwork: true },
  server: {
    kind: "server",
    baseUrl: "http://macbook.local:8080/v1",
    hasKey: false,
    onLocalNetwork: true,
  },
} as const satisfies Record<string, Provider>;

/** Each code's message and actions, from OpenRouter: the table in #1201. */
const TABLE = {
  "consent-needed": [],
  "not-signed-in": ["settings"],
  "no-model": ["settings"],
  "limit-reached": ["settings"],
  busy: [],
  "no-site": [],
  offline: ["retry"],
  unauthorized: ["settings"],
  "no-credit": ["credits"],
  "rate-limited": ["retry"],
  "model-unavailable": ["retry", "settings"],
  "provider-error": ["retry"],
  "insecure-server": ["settings"],
  failed: ["retry"],
} as const;

describe("what the person can do about each of the assistant's errors (5.20, OL-5)", () => {
  it("words every code main can send with its own message, and gives each its actions", () => {
    expect(Object.keys(TABLE).sort()).toEqual([...ASSISTANT_ERRORS].sort());
    const messages = new Set<string>();
    for (const code of ASSISTANT_ERRORS) {
      const key = `assistant.error.${code}` as const;
      expect(isMessageKey(key), code).toBe(true);
      const message = errorMessage(code, OPENROUTER);
      expect(message, code).toBe(t(key));
      messages.add(message);
      expect(errorActions(code, OPENROUTER), code).toEqual(TABLE[code]);
    }
    // No two codes share a message: each says its own reason.
    expect(messages.size).toBe(ASSISTANT_ERRORS.length);
  });

  it("words a code it doesn't know as failed, with Try Again", () => {
    expect(errorMessage("from-a-newer-main")).toBe(t("assistant.error.failed"));
    expect(errorActions(undefined, OPENROUTER)).toEqual(["retry"]);
  });

  it("words another server's refusals as its own, and sends no one to OpenRouter for credit", () => {
    for (const provider of [INTERNET, ...Object.values(NEARBY)]) {
      expect(errorMessage("unauthorized", provider)).toBe(t("assistant.error.unauthorized-server"));
      expect(errorMessage("no-credit", provider)).toBe(t("assistant.error.no-credit-server"));
      expect(errorActions("no-credit", provider)).toEqual([]);
      expect(errorActions("unauthorized", provider)).toEqual(["settings"]);
    }
    expect(errorMessage("unauthorized", INTERNET)).not.toContain("OpenRouter");
    expect(errorMessage("no-credit", INTERNET)).not.toContain("OpenRouter");
  });

  it("blames the internet only for a server on the internet (#2652)", () => {
    expect(errorMessage("offline", OPENROUTER)).toBe(t("assistant.error.offline"));
    expect(errorMessage("offline", INTERNET)).toBe(t("assistant.error.offline"));
    // The address decides, not the kind: LM Studio on the internet is on the internet.
    expect(
      errorMessage("offline", {
        kind: "lmstudio",
        baseUrl: "https://lm.example.com/v1",
        onLocalNetwork: false,
      }),
    ).toBe(t("assistant.error.offline"));
  });

  it("names a server on this computer or the local network that didn't answer, by its address (#2652)", () => {
    expect(errorMessage("offline", NEARBY.lmstudio)).toMatch(
      /^LM Studio at 192\.168\.1\.101:1234 didn't answer\. Check that its server is started, with “Serve on Local Network” on/,
    );
    expect(errorMessage("offline", NEARBY.ollama)).toMatch(
      /^Ollama at localhost:11434 didn't answer\. Check that Ollama is running/,
    );
    expect(errorMessage("offline", NEARBY.server)).toMatch(
      /^The server at macbook\.local:8080 didn't answer\. Check that it's running/,
    );
    for (const provider of Object.values(NEARBY)) {
      const message = errorMessage("offline", provider);
      // True whether it couldn't be reached or stalled once reached (#2650): "didn't answer".
      expect(message).not.toMatch(/internet|couldn't be reached|http:/i);
      expect(errorActions("offline", provider)).toEqual(["retry"]);
      // Only `offline` is worded for the address: every other code reads as before.
      expect(errorMessage("rate-limited", provider)).toBe(t("assistant.error.rate-limited"));
    }
  });
});

describe("a later part of a business's words that fails (#3155)", () => {
  it("never says to try again, as its button is Write the Rest", () => {
    for (const provider of [undefined, OPENROUTER, INTERNET, ...Object.values(NEARBY)]) {
      for (const code of ASSISTANT_ERRORS) {
        const message = laterPartMessage(code, provider);
        expect(message, code).not.toMatch(/try again/i);
        // The same reason, word for word, up to where that says so.
        const [reason] = errorMessage(code, provider).split(/[.:]/);
        expect(message.startsWith(reason ?? "?"), `${code}: ${message}`).toBe(true);
      }
    }
  });
});
