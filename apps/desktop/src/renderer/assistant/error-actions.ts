import { t } from "@webforge/i18n";
import { sameJson } from "@webforge/model";
import {
  ASSISTANT_ERRORS,
  type AssistantErrorCode,
  type AssistantStatus,
  serverHost,
} from "../../shared/ipc/assistant.js";

/**
 * What the person can do about each of the assistant's errors (5.20, OL-5), under its message in the
 * panel: send the message again, open *Settings › Assistant*, or add credit on OpenRouter's site.
 */
export type ErrorAction = "retry" | "settings" | "credits";

/** Where the assistant's requests go: OpenRouter, Ollama, LM Studio or another server, by address. */
type Provider = AssistantStatus["provider"];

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
  provider: Provider | undefined,
): readonly ErrorAction[] {
  const actions = ACTIONS[known(code)];
  return provider?.kind === "openrouter" ? actions : actions.filter((each) => each !== "credits");
}

/**
 * Whether _Settings › Assistant_ is the way on from `code` where a dialog covers the rest of the
 * window (#3181). `consent-needed` too: only the panel has the consent screen that offers it there.
 */
export const isForSettings = (code: AssistantErrorCode): boolean =>
  code === "consent-needed" || ACTIONS[known(code)].includes("settings");

/** The errors a status can't tell of, so only a change that may put them right ends them. */
const UNTOLD: ReadonlySet<AssistantErrorCode> = new Set([
  "unauthorized",
  "model-unavailable",
  "insecure-server",
]);

/**
 * Whether the settings changing from `was` to `now` may have put `code` right (#3181): not a change
 * of the month's limit or of *Review before applying* alone, for one that `now` can't tell of. The
 * same settings again may have: a key put in place of another leaves the status as it was, but for
 * this month's spend, which main counts without a word.
 */
export function mayPutRight(
  code: AssistantErrorCode,
  was: AssistantStatus | null,
  now: AssistantStatus | null,
): boolean {
  if (was === null || now === null || !UNTOLD.has(code)) return true;
  const { month, reviewBeforeApplying } = was;
  const elsewhere =
    month.limitUsd !== now.month.limitUsd || reviewBeforeApplying !== now.reviewBeforeApplying;
  return !elsewhere || !sameJson(was, { ...now, month, reviewBeforeApplying });
}

/**
 * What still stops the assistant with the settings as `status` has them, in the order main checks;
 * undefined when nothing it tells of does.
 */
export function stoppedBy(status: AssistantStatus): AssistantErrorCode | undefined {
  if (!status.enabled) return "consent-needed";
  if (status.provider.kind === "openrouter" && !status.provider.signedIn) return "not-signed-in";
  if (status.model === null) return "no-model";
  return status.month.reached ? "limit-reached" : undefined;
}

/**
 * The message for `code`, worded. The two that name OpenRouter (*didn't accept the sign-in*, *out
 * of credit*) are worded for the server when `provider` is another. `offline` from a server on
 * this computer or the local network names it by its address, and blames no internet (#2652).
 */
export function errorMessage(code: string | undefined, provider?: Provider): string {
  const each = known(code);
  // A server: a provider that has an address.
  if (provider !== undefined && "baseUrl" in provider) {
    if (each === "unauthorized") return t("assistant.error.unauthorized-server");
    if (each === "no-credit") return t("assistant.error.no-credit-server");
    // A server on this computer or the local network: no internet is involved, so it's named, as
    // the consent names a server. "Didn't answer" holds whether it couldn't be reached or was
    // reached and then sent nothing (#2650).
    if (each === "offline" && provider.onLocalNetwork) {
      return t(`assistant.error.offline-${provider.kind}`, { host: serverHost(provider.baseUrl) });
    }
  }
  // Six of these are refusals (`consent-needed`, `not-signed-in`, `no-model`, `limit-reached`,
  // `busy`, `no-site`), held to UR-11 in `REFUSAL_KEYS`; the rest are errors, so it stays `t` (#2033).
  return t(`assistant.error.${each}`);
}

/**
 * {@link errorMessage} for a later part of a business's words (#3155), whose button is _Write the
 * Rest_: the same reasons, with the button named where they say to try again.
 */
export function laterPartMessage(code: string | undefined, provider?: Provider): string {
  const each = known(code);
  if (provider !== undefined && "baseUrl" in provider) {
    if (each === "no-credit") return t("assistant.business.failed.no-credit-server");
    if (each === "offline" && provider.onLocalNetwork) {
      const host = serverHost(provider.baseUrl);
      return t(`assistant.business.failed.offline-${provider.kind}`, { host });
    }
  }
  switch (each) {
    case "no-credit":
    case "rate-limited":
    case "model-unavailable":
    case "provider-error":
    case "failed":
      return t(`assistant.business.failed.${each}`);
    default:
      return errorMessage(code, provider);
  }
}
