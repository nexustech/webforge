import type { ComponentMessageKey } from "./components.js";

/**
 * Whether the catalogue names `key` as an error (#1737): a part of it, between dots or hyphens, is
 * `failed`, `error`, `unreadable`, `refused`, `rejected`, `notSaved`, `offline`, `unreachable`,
 * `diskFull`, `tooLarge`, `cancelled`, `invalid`, `missing`, `unavailable`, `unknown`, `damaged` or
 * `expired`, or ends in `Failed`, `Error`, `Errors`, `NotSaved`, `Unreadable`, `Offline`,
 * `Unavailable` or `Unreachable` (`loadFailed`, `capture-failed`, `versionNotSaved`, `fixErrors`).
 * Every one says what went wrong and what to do next ({@link saysNextStep}), as UI rules §8.1 asks,
 * unless it's a name or one of {@link ERROR_EXCEPTIONS}. Disabled reasons read "why: what to do."
 * instead (UR-11, `reasons.ts`): a short line under an item needs the colon; an error has room for
 * two sentences.
 */
export function isErrorKey(key: string): boolean {
  return key
    .split(/[.-]/)
    .some(
      (part) =>
        /^(failed|error|errors|unreadable|refused|rejected|notsaved|offline|unreachable|diskfull|toolarge|cancelled|canceled|invalid|missing|unavailable|unknown|damaged|expired)$/i.test(
          part,
        ) || /(Failed|Errors?|NotSaved|Unreadable|Offline|Unavailable|Unreachable)$/.test(part),
    );
}

/** What a next step starts with: something to do. */
const TO_DO =
  "(try|choose|check|open|edit|update|restart|free|ask|add|close|save|use|fix|make|paste|sign in|connect|wait|remove|rename|give|type|enter|turn|undo|copy|export|publish|import|install|unlock|delete|move|keep|click|report|replace|select|reload|change|allow|raise|test|read|fill in|leave|find|set|go|drop|accept|look|send|split|draw|put)";

/** A next step: a sentence, or a clause after a comma or colon, that starts with something to do. */
const NEXT_STEP = new RegExp(
  `(^|[.!?:]\\s+|,\\s+(then\\s+|or\\s+|and\\s+|so\\s+)?)${TO_DO}\\b|tries again|will try again|is tried again`,
  "i",
);

/** Words that say something went wrong. */
const WENT_WRONG =
  /fail|couldn't|can't|cannot|didn't|isn't|wasn't|won't|no longer|went wrong|refused|not found|offline|damaged|too large|ran out|run out|no site/i;

/**
 * Whether `message` says what to do next: after what went wrong, its first sentence, so "Export
 * failed." doesn't pass for starting with a verb. A message that only says what to do, with
 * nothing gone wrong in it ("Use a whole number."), passes too: the field it's under is what's
 * wrong.
 */
export function saysNextStep(message: string): boolean {
  const end = message.search(/[.!?:](\s|$)/);
  const after = end === -1 ? "" : message.slice(end + 1).trim();
  if (NEXT_STEP.test(after)) return true;
  return new RegExp(`^${TO_DO}\\b`, "i").test(message) && !WENT_WRONG.test(message);
}

/** Keys named as errors that are names in a table, not messages: Diagnostics' (#1737). */
export const NAMES_NOT_MESSAGES = ["diagnostics.name."] as const;

/**
 * The keys named as errors that needn't say a next step, each with why. Kept short: a message
 * that can say one does.
 */
export const ERROR_EXCEPTIONS: Readonly<Partial<Record<ComponentMessageKey, string>>> = {
  "theme.role.error": "A theme colour's name, not a message.",
  "theme.role.onError": "A theme colour's name, not a message.",
  "assistant.error.action.settings": "A button's label: the next step itself.",
  "panels.error.message": "Shown with its next step, the Reload Panel button.",
  "panels.dialogError.title": "A title, over a message that says what to do.",
  "canvas.error.message": "Shown with its next step, the Reload Page button.",
  "itemCss.failed": "Webforge tries again itself, after the next change, as it says.",
  "theme.own.damaged":
    "Nothing for the person to do mends it: Webforge keeps the file and starts a new list itself, as it says (#3165).",
  "storage.recovery.refused.message":
    "The first line of a box: the text under it says what to do, as do its buttons (#3164).",
  "storage.recovery.chosenUnreadable":
    "Comes first in the box that asks again, which offers the next backup (#3164).",
  "publish.destinations.failed.full":
    "A disabled reason, in UR-11's form: `reasons.ts` holds it (PR 1790).",
  "storage.notSaved":
    "The title bar's short save status: its tooltip, description and popover give the message with its next step (#2447).",
  "site.start.missing":
    "A recent site's card's short status, with its Remove button beside it on the card.",
  "diagnostics.field.quickStart.cancelled": "A row's name in Diagnostics, not a message.",
  "pageSettings.closedNotSaved":
    "Shown with Undo, which brings the page back, while the step that deleted it is the newest (#3126).",
  "pageSettings.notSaved":
    "Nothing for the person to do: the page went by their own Undo of adding it (#3126).",
  "field.planBadge.unavailable": "A field's note on when it shows, not an error.",
};
