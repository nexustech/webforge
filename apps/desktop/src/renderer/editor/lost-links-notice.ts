import type { CommandHost } from "@webforge/commands";
import { UNTIL_CLOSED } from "@webforge/editor-ui";
import { formatList, plural, t } from "@webforge/i18n";
import { designAt, isPageIn, type SiteDoc, sharedSectionOf, shortened } from "@webforge/model";
import { type LostLink, linksLeftBehind, stillLost } from "@webforge/site-check";
import type { EditorSession } from "./editor-session.js";
import { quotablePageName } from "./element-place.js";
import type { OwnDrawings } from "./own-drawings.js";
import { isCurrent, undoEntry } from "./undo-entry.js";
import { installUndoToasts, type Toasts } from "./undo-toasts.js";

/** The most places the notice names; the rest are counted. */
const PLACES_NAMED = 3;

/** The most characters of a page's, a shared section's or a Blog's name it shows. */
const NAME_SHOWN = 30;

/**
 * How long after a change the links are looked at again: once typing stops, not at each letter.
 */
export const LOOK_AGAIN_MS = 300;

/** Where links kept `on` are, as the notice names it: the menu, the Header, “About”. */
function placeName(site: SiteDoc, on: LostLink["on"]): string {
  if (on === "menu") return t("lostLinks.place.menu");
  if (on === "header") return t("lostLinks.place.header");
  if (on === "footer") return t("lostLinks.place.footer");
  if (isPageIn(site.pages, on)) {
    return t("lostLinks.place.page", { page: shortened(quotablePageName(site, on), NAME_SHOWN) });
  }
  const design = designAt(site, on);
  if (design !== undefined) {
    return t("lostLinks.place.design", { name: shortened(design.name, NAME_SHOWN) });
  }
  const name = sharedSectionOf(site.sharedSections, on)?.name.trim() ?? "";
  return name === ""
    ? t("lostLinks.place.sharedUnnamed")
    : t("lostLinks.place.shared", { name: shortened(name, NAME_SHOWN) });
}

/** Where `links` are, each place once: "the menu, “About” and 2 more". */
function placesOf(site: SiteDoc, links: readonly LostLink[]): string {
  const all = [...new Set(links.map(({ on }) => on))];
  return formatList(
    all.slice(0, PLACES_NAMED).map((on) => placeName(site, on)),
    { more: Math.max(0, all.length - PLACES_NAMED) },
  );
}

/**
 * What an AI app is told of the links its removal left behind (`CommandHost.linksLeft`), by what
 * `drawings` know is left out of the website, as Site Check is.
 */
export const linksLeftBy =
  ({ catalogueOf }: Pick<OwnDrawings, "catalogueOf">): CommandHost["linksLeft"] =>
  (before, after) => {
    const links = linksLeftBehind(
      { site: before, catalogue: catalogueOf(before) },
      { site: after, catalogue: catalogueOf(after) },
    );
    return links.length === 0 ? undefined : { count: links.length, places: placesOf(after, links) };
  };

/**
 * What the notice says of `links` (#2873): how many, where they are, and the rule of Site Check's
 * that lists them, unless they're under several.
 */
function lostLinksMessage(site: SiteDoc, links: readonly LostLink[]): string {
  const places = placesOf(site, links);
  const [rule, ...others] = new Set(links.map((link) => link.rule));
  return rule === undefined || others.length > 0
    ? plural("lostLinks.said", links.length, { places })
    : plural("lostLinks.saidUnder", links.length, { places, rule: t(`siteCheck.rule.${rule}`) });
}

/** What the notices need of an editor session. */
type NoticeSession = Pick<EditorSession, "history" | "onEntryAdded">;

/**
 * Shows each step's notice: a delete's Undo ({@link installUndoToasts}), or, for a step that leaves
 * links on the website going to what it took away (#2873), which those are and where Site Check
 * lists them. That one stays until it's closed, as nothing else says so until the site is checked:
 * while the person works, it follows the links, and it closes once none is listed any more, or its
 * step is undone. Its Undo is there only while its step is the newest, so it never undoes later work
 * too. Only the next such notice takes its place. What a build leaves out is what `drawings` say, as
 * Site Check has it, so the two agree. Returns what stops them.
 */
export function installStepNotices(
  session: NoticeSession,
  drawings: Pick<OwnDrawings, "catalogueOf" | "count">,
  toasts: Toasts,
  flush: () => void = () => undefined,
): () => void {
  const { history } = session;
  /** What closes the notice showing, if one is. */
  let close: (() => void) | undefined;
  let shown = 0;
  const seenAs = (site: SiteDoc) => ({ site, catalogue: drawings.catalogueOf(site) });
  const seen = () => seenAs(history.document.getState());

  const showLinks = (entryId: string, title: string, links: readonly LostLink[]) => {
    close?.();
    // An id of its own: Sonner would close a new toast with the one before it, still going.
    const id = `lost-links:${++shown}`;
    let description = lostLinksMessage(history.document.getState(), links);
    let offersUndo = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopWatching: () => void = () => undefined;
    const forget = () => {
      clearTimeout(timer);
      stopWatching();
      if (close === closeThis) close = undefined;
    };
    const closeThis = () => {
      forget();
      toasts.dismiss(id);
    };
    const show = () => {
      toasts.show(title, {
        ...UNTIL_CLOSED,
        id,
        description,
        // A long name is cut, so the links, Undo and Close always have their room.
        classNames: { title: "line-clamp-2 break-words" },
        action: offersUndo
          ? {
              label: t("editor.undo"),
              onClick: (event) => {
                flush();
                // Text held on the canvas, ended by the click, is a step after the notice's own: its
                // Undo is gone, and the notice stays.
                if (isCurrent(history, entryId)) undoEntry(history, entryId);
                else event?.preventDefault();
              },
            }
          : undefined,
        onDismiss: forget,
        onAutoClose: forget,
      });
    };
    const lookAgain = () => {
      const now = seen();
      const lost = stillLost(links, now);
      if (lost.length === 0) {
        closeThis();
        return;
      }
      const said = lostLinksMessage(now.site, lost);
      if (said === description) return;
      description = said;
      show();
    };
    const stopState = history.state.subscribe(({ entries, cursor }) => {
      // Undone: one let go of from the far end of a long history is still done.
      if (entries.findIndex((entry) => entry.id === entryId) >= cursor) {
        closeThis();
        return;
      }
      const offers = isCurrent(history, entryId);
      if (offers === offersUndo) return;
      offersUndo = offers;
      show();
    });
    const lookSoon = () => {
      clearTimeout(timer);
      timer = setTimeout(lookAgain, LOOK_AGAIN_MS);
    };
    const stopDocument = history.document.subscribe(lookSoon);
    // A drawing that comes can say one of the site's own components is left out, or isn't any more.
    const stopDrawings = drawings.count.subscribe(lookSoon);
    stopWatching = () => {
      stopState();
      stopDocument();
      stopDrawings();
    };
    close = closeThis;
    show();
  };

  const stopToasts = installUndoToasts(session, toasts, flush, (entry, title, before) => {
    const links = linksLeftBehind(seenAs(before), seen());
    if (links.length === 0) return false;
    showLinks(entry.id, title, links);
    return true;
  });
  return () => {
    stopToasts();
    close?.();
  };
}
