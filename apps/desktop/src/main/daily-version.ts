import { type ProjectStore, ReadOnlyProjectError } from "@webforge/storage";
import { KeepCopyError } from "./backups.js";
import { logFailure } from "./log.js";
import { saveVersionIn } from "./site/site-versions.js";

/** The calendar day of `date` on this computer: `2026-11-01`. */
const localDay = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * The daily version (F-SITE-4, P3): taken just before the first change of the day is saved, so it
 * is the site as it was before that day's work, and a site only looked at is never written (R14,
 * #661). Saved unless Webforge already saved one of it today, with no name or picture (the canvas
 * may be mid-edit), the oldest automatic versions past `kept` then deleted. Gives whether it saved
 * one. A new, empty site has nothing to keep.
 */
function takeDailyVersion(store: ProjectStore, kept: number): boolean {
  if (store.isEmpty()) return false;
  // The clock versions are saved by.
  const today = localDay(new Date());
  const taken = store
    .listVersions()
    .some(
      (version) => version.reason === "daily" && localDay(new Date(version.createdAt)) === today,
    );
  if (taken) return false;
  saveVersionIn(store, { name: "", reason: "daily", kept });
  return true;
}

/**
 * The daily version, before the first change of the day is saved (F-SITE-4): looked for once a
 * day for each opening, keeping `kept()` of Webforge's own versions. One that can't be saved never
 * stops the change being saved. Called with the store and the opening, inside the gate.
 */
export function dailyVersionCheck(
  kept: () => number,
): (store: ProjectStore, sessionId: string | undefined) => void {
  /** The opening and day the daily version was last looked for: one look a day, not a commit. */
  let dailyChecked: string | undefined;
  return (store, sessionId) => {
    const checked = `${sessionId ?? ""} ${localDay(new Date())}`;
    if (dailyChecked === checked) return;
    dailyChecked = checked;
    try {
      takeDailyVersion(store, kept());
    } catch (error) {
      // The site's file wasn't kept from before an update, so nothing was written: the next
      // change, which tries the copy again, tries the daily version too (#1525).
      if (error instanceof KeepCopyError) dailyChecked = undefined;
      if (!(error instanceof ReadOnlyProjectError)) {
        logFailure("Webforge could not save the daily version of a site", error);
      }
    }
  };
}
