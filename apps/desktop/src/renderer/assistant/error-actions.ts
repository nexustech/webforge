import { t } from "@webforge/i18n";
import {
  ASSISTANT_ERRORS,
  type AssistantErrorCode,
  type AssistantStatus,
} from "../../shared/ipc/assistant.js";

/**
 * What the person can do about each of the assistant's errors (5.20, OL-5), under its message in the
 * panel: send the message again, open *Settings › Assistant*, or add credit on OpenRouter's site.
 */
export type ErrorAction = "retry" | "settings" | "credits";

/** Where the assistant's requests go: OpenRouter, Ollama, LM Studio or another server, by address. */
type Provider = AssistantStatus["provider"];

/** Where the assistant's requests go: OpenRouter, a server on this computer, or another server. */
type ProviderKind = Provider["kind"];

/**
 * `offline` from a server on this computer or the local network (#2652): it names the server and
 * what to check there, since no internet is involved. Its wording holds whether the server
 * couldn't be reached or was reached and then sent nothing (#2650): "didn't answer".
 */
const OFFLINE_NEARBY = {
  ollama: "assistant.error.offline-ollama",
  lmstudio: "assistant.error.offline-lmstudio",
  server: "assistant.error.offline-server",
} as const satisfies Record<Exclude<ProviderKind, "openrouter">, string>;

/**
 * Each code's actions. None where the panel already offers the way on: its own consent screen
 * (`consent-needed`), its Stop button (`busy`), or the site's window (`no-site`).
 */
const ACTIONS: Readonly<Record<AssistantErrorCode, readonly ErrorAction[]>> = {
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
};

/** `code` as the panel knows it: any it doesn't (a newer main's) is `failed`. */
const known = (code: string | undefined): AssistantErrorCode =>
  ASSISTANT_ERRORS.find((each) => each === code) ?? "failed";

/**
 * The actions for `code` from `provider`. OpenRouter's page for credit only for OpenRouter's own
 * *out of credit*: another server's account is the person's to see to there.
 */
export function errorActions(
  code: string | undefined,
  provider: ProviderKind | undefined,
): readonly ErrorAction[] {
  const actions = ACTIONS[known(code)];
  return provider === "openrouter" ? actions : actions.filter((each) => each !== "credits");
}

/**
 * The message for `code`, worded. The two that name OpenRouter (*didn't accept the sign-in*, *out
 * of credit*) are worded for the server when `provider` is another. `offline` from a server on
 * this computer or the local network names it by its address, and blames no internet (#2652).
 */
export function errorMessage(code: string | undefined, provider?: Provider): string {
  const each = known(code);
  if (provider !== undefined && provider.kind !== "openrouter") {
    if (each === "unauthorized") return t("assistant.error.unauthorized-server");
    if (each === "no-credit") return t("assistant.error.no-credit-server");
    if (each === "offline" && provider.onLocalNetwork) {
      // The address as the consent shows a server: its host and port, never `http://` (§8.3).
      return t(OFFLINE_NEARBY[provider.kind], { host: new URL(provider.baseUrl).host });
    }
  }
  return t(`assistant.error.${each}`);
}
