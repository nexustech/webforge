import type { ComponentMessageKey } from "./components.js";

/**
 * A key the catalogue names as an error (#1737): `…failed…`, `…Failed`, `…error…`,
 * `…unreadable…`, `…refused…`, `…rejected…`, `…notSaved…`. Every one says what went wrong and
 * what to do next, in two sentences ("The connection didn't work. Check the host, user name and
 * password, then try again."), as UI rules §8.1 asks, unless it's one of {@link ERROR_EXCEPTIONS}.
 * Disabled reasons read "why: what to do." instead (UR-11, `reasons.ts`): a short line under an
 * item needs the colon; an error has room for two sentences.
 */
export const ERROR_KEY_PATTERN =
  /(^|\.)(error|errors|failed|unreadable|refused|rejected|notSaved)(\.|$)|Failed(\.|$)|Error(\.|$)/;

/**
 * What says a next step: a sentence, or a clause after a comma or colon, that starts with something
 * to do ("…, then try again"), or one that says {appName} tries again itself.
 */
export const NEXT_STEP_PATTERN =
  /(^|[.!?:]\s+|,\s+(then\s+|or\s+|and\s+)?)(try|choose|check|open|edit|update|restart|free|ask|add|close|save|use|fix|make|paste|sign in|connect|wait|remove|rename|give|type|enter|turn|undo|copy|export|publish|import|install|delete|move|keep|click|report|replace|select|reload|change|allow|raise|test|read|fill in|leave|find|set|go|drop|accept|look)\b|tries again|will try again|is tried again/i;

/**
 * The keys named as errors that needn't say a next step, each with why. Kept short: a message
 * that can say one does.
 */
export const ERROR_EXCEPTIONS: Readonly<Partial<Record<ComponentMessageKey, string>>> = {
  "theme.role.error": "A theme colour's name, not a message.",
  "theme.role.onError": "A theme colour's name, not a message.",
  "assistant.error.action.settings": "A button's label: the next step itself.",
  "diagnostics.name.failure.rejected": "A name in Diagnostics' table, not a message.",
  "diagnostics.name.failure.failed": "A name in Diagnostics' table, not a message.",
  "diagnostics.name.outcome.refused": "A name in Diagnostics' table, not a message.",
  "diagnostics.name.outcome.failed": "A name in Diagnostics' table, not a message.",
  "diagnostics.name.message.failed": "A name in Diagnostics' table, not a message.",
  "panels.error.message": "Shown with its next step, the Reload Panel button.",
  "panels.dialogError.title": "A title, over a message that says what to do.",
  "canvas.error.message": "Shown with its next step, the Reload Page button.",
  "itemCss.failed": "Webforge tries again itself, after the next change, as it says.",
  "publish.destinations.failed.full":
    "A disabled reason, in UR-11's form: `reasons.ts` holds it (PR 1790).",
};
