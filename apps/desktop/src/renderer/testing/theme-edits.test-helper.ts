import type { SiteDoc } from "@webforge/model";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "./fixtures.js";
import { themeAsksForTest } from "./theme-fixtures.js";

/** A session on the starter site, the labels of its steps, and its theme now. */
export function setUp(site: SiteDoc = starterSite()) {
  const session = sessionWith(site);
  return {
    session,
    labels: () => session.history.entries().map((entry) => entry.label),
    theme: () => session.history.document.getState().theme,
  };
}

/** Asks with site-wide confirmations that answer `agree`; `siteWide.asked` is what they asked. */
export const answering = (agree: boolean) => themeAsksForTest({ agree });

export const BRAND = { l: 0.5, c: 0.2, h: 30 };

/** A red, for a colour being chosen (5.30). */
export const RED = { l: 0.6, c: 0.2, h: 30 };

/** The Undo toasts `session`'s steps ask for, in their own words (LF-15). */
export function toastsOf(session: ReturnType<typeof setUp>["session"]): (string | boolean)[] {
  const said: (string | boolean)[] = [];
  session.onEntryAdded((_entry, _kind, announced) => {
    if (announced !== false) {
      said.push(typeof announced === "object" ? announced.message : announced);
    }
  });
  return said;
}
