import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type PublishDestination, websiteOf } from "@webforge/model";
import type { PublishFailure, PublishResult, SettledPublish } from "../../shared/ipc/publish.js";
import { dateTime } from "../editor/date-time.js";

// What is said of a publish whose website may not be what the person last saw, where no dialog
// shows it (#3144, #3177, #3178, #3233).

/** Notices that are up, each by its website ({@link placeOf}). */
type Notices = Map<string, string | number>;

/** The notice up for each website that may not be what the person last saw. */
const mayHaveChanged: Notices = new Map();

/** The notice up for each website whose host won't let its list be read (#3249). */
const listUnreadable: Notices = new Map();

/** What {@link mayHaveChanged} knows `destination`'s website by. */
export const placeOf = (destination: PublishDestination) =>
  `${destination.id}.${websiteOf(destination)}`;

function closeNotice(notices: Notices, destination: PublishDestination): void {
  const notice = notices.get(placeOf(destination));
  if (notice === undefined) return;
  notices.delete(placeOf(destination));
  toast.dismiss(notice);
}

/** Closes the notices up about `destination`'s website: it may have changed, or its list. */
export function closeNoticesOf(destination: PublishDestination): void {
  closeNotice(mayHaveChanged, destination);
  closeNotice(listUnreadable, destination);
}

/**
 * Says `why`: the host won't let its list be read, so nothing was sent (#3249). It names a file to
 * quote to the host, so it stays until it's closed, said again or a publish there is live. One that
 * the website may have changed stays too, as that's still so.
 */
export function sayListUnreadable(destination: PublishDestination, why: string): void {
  closeNotice(listUnreadable, destination);
  listUnreadable.set(placeOf(destination), toast.error(why, UNTIL_CLOSED));
}

/**
 * Says what may have changed `destination`'s website, or what became of it. It's all the person
 * hears of it, so it stays until they close it or a publish there is live. There's one for each
 * website: said again, it's a new notice, which opens in front of any that came since and stays
 * (#2873).
 */
function sayOfWebsite(
  destination: PublishDestination,
  message: string,
  { description, good = false }: { readonly description?: string; readonly good?: boolean } = {},
): void {
  closeNoticesOf(destination);
  const show = good ? toast.success : toast.error;
  const notice = show(message, { description: description ?? null, ...UNTIL_CLOSED });
  mayHaveChanged.set(placeOf(destination), notice);
}

/**
 * Says what a cancelled publish to `destination` may have left on the website; nothing when it
 * stopped in time. `version`: it was republishing a saved one.
 */
export function sayCancelled(
  destination: PublishDestination,
  { unsure, partWay, canGoBack }: Omit<Extract<PublishResult, { status: "cancelled" }>, "status">,
  { version = false }: { readonly version?: boolean } = {},
): void {
  if (partWay === true) {
    const message = version
      ? t("publish.run.partWay.republish")
      : canGoBack === true
        ? t("publish.run.partWay")
        : t("publish.run.partWay.first");
    sayOfWebsite(destination, message);
  } else if (unsure === true) {
    sayOfWebsite(destination, t("publish.run.cancelUnsure", { destination: destination.name }));
  }
}

/** Failures that say by themselves what the website has by then (#3197, #3249). */
const SAYS_ALL: readonly PublishFailure[] = ["rules-refused", "rules-unfinished"];

/** Whether a publish that failed for `reason` says what the website has, until it's closed. */
export const saysAll = (reason: PublishFailure): boolean => SAYS_ALL.includes(reason);

/**
 * Says why a publish to `destination` failed part-way, and that the website may have changed, unless
 * the failure says it all by itself.
 */
export function sayFailedPartWay(
  destination: PublishDestination,
  reason: PublishFailure,
  why: string,
): void {
  const description = saysAll(reason) ? undefined : t("publish.run.partWay.detail");
  sayOfWebsite(destination, why, description === undefined ? {} : { description });
}

/**
 * Says that a publish to `destination`, on Netlify, failed for `reason` once Netlify had all of it,
 * so it may be live, or go live yet (#3178).
 */
export function sayFailedUnsure(destination: PublishDestination, reason: PublishFailure): void {
  const values = { destination: destination.name };
  const message =
    reason === "network"
      ? t("publish.run.unsure.network", values)
      : reason === "timeout"
        ? t("publish.run.unsure.timeout", values)
        : t("publish.run.unsure.other", values);
  sayOfWebsite(destination, message);
}

/** What became of a publish, when there's something to say of it. */
export type ToSay = SettledPublish & {
  readonly outcome: Exclude<SettledPublish["outcome"], "overtaken">;
};

/** What became of a publish nobody heard the end of, in words; `locale` writes its date. */
function settledWords(
  { outcome, destination, sentAt, republished, earlier }: ToSay,
  locale?: string,
): string {
  const values = { destination: destination.name, date: dateTime(sentAt, locale) };
  switch (outcome) {
    case "live":
      return republished === true
        ? t("publish.settled.live.republished", values)
        : t("publish.settled.live", values);
    case "replaced":
      return t("publish.settled.replaced", values);
    case "not-live":
      return t("publish.settled.notLive", values);
    case "cut-off":
      if (republished === true) return t("publish.settled.cutOff.republished", values);
      return earlier === true
        ? t("publish.settled.cutOff", values)
        : t("publish.settled.cutOff.first", values);
  }
}

/** Says what became of a publish nobody heard the end of (#3178), or that was cut off (#3233). */
export function saySettled(settled: ToSay, locale?: string): void {
  const good = settled.outcome === "live";
  sayOfWebsite(settled.destination, settledWords(settled, locale), { good });
}
