import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { DEFAULT_PORTS, type PublishDestination } from "@webforge/model";
import type { PublishResult, SettledPublish } from "../../shared/ipc/publish.js";
import { dateTime } from "../editor/date-time.js";

// What is said of a publish whose website may not be what the person last saw, where no dialog
// shows it (#3144, #3177, #3178, #3233).

/**
 * Where a publish to `destination` goes: another website once it's edited to go elsewhere. On a host
 * of many sites the user decides which one a folder is in, as main's `destinationFingerprint` has it.
 */
function websiteOf(destination: PublishDestination): string {
  if (destination.kind === "netlify") return destination.siteId ?? "";
  const { protocol, user, host, port, folder } = destination.settings;
  return `${protocol}://${user}@${host.toLowerCase()}:${port ?? DEFAULT_PORTS[protocol]}${folder}`;
}

/** The notice up for each website that may not be what the person last saw. */
const mayHaveChanged = new Map<string, string | number>();

/** What {@link mayHaveChanged} knows `destination`'s website by. */
export const placeOf = (destination: PublishDestination) =>
  `${destination.id}.${websiteOf(destination)}`;

/** Closes the notice that `destination`'s website may have changed, if it's up. */
export function closeMayHaveChanged(destination: PublishDestination): void {
  const notice = mayHaveChanged.get(placeOf(destination));
  if (notice === undefined) return;
  mayHaveChanged.delete(placeOf(destination));
  toast.dismiss(notice);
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
  closeMayHaveChanged(destination);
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

type FailureReason = Extract<PublishResult, { status: "failed" }>["reason"];

/**
 * Says why a publish to `destination` failed part-way, and that the website may have changed. A
 * refused `.htaccess` says by itself what the website has and hasn't got by then (#3197).
 */
export function sayFailedPartWay(
  destination: PublishDestination,
  reason: FailureReason,
  why: string,
): void {
  const description = reason === "rules-refused" ? undefined : t("publish.run.partWay.detail");
  sayOfWebsite(destination, why, description === undefined ? {} : { description });
}

/**
 * Says that a publish to `destination`, on Netlify, failed for `reason` once Netlify had all of it,
 * so it may be live, or go live yet (#3178).
 */
export function sayFailedUnsure(destination: PublishDestination, reason: FailureReason): void {
  const values = { destination: destination.name };
  const message =
    reason === "network"
      ? t("publish.run.unsure.network", values)
      : reason === "timeout"
        ? t("publish.run.unsure.timeout", values)
        : t("publish.run.unsure.other", values);
  sayOfWebsite(destination, message);
}

/** What became of a publish nobody heard the end of, in words; `locale` writes its date. */
function settledWords(
  { outcome, destination, sentAt, republished, earlier }: SettledPublish,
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
export function saySettled(settled: SettledPublish, locale?: string): void {
  const good = settled.outcome === "live";
  sayOfWebsite(settled.destination, settledWords(settled, locale), { good });
}
