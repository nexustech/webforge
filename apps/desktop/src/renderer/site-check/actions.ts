import { t } from "@webforge/i18n";
import {
  clearExample,
  designAt,
  type ElementPlace,
  elementAt,
  elementsAt,
  findNode,
  isChildList,
  isDeviceName,
  isExample,
  isPageIn,
  type NodeDoc,
  type PageEntry,
  type PageId,
  pageTitle,
  slugsInFolder,
  uniqueSlug,
} from "@webforge/model";
import type { Finding, FindingPlace, SearchGuide } from "@webforge/site-check";
import { type Catalogue, kindIn } from "@webforge/site-components/catalogue-data";
import type { EditorSession } from "../editor/editor-session.js";
import { quotedElementName } from "../editor/labels.js";
import { breakpointOf } from "../editor/responsive-value.js";
import type { SettingsRegistry } from "../editor/settings-registry.js";
import { showElement } from "../editor/show-element.js";
import { showSettings } from "../editor/show-settings.js";
import { themeFieldOf } from "../editor/theme-field-name.js";
import type { ItemRequests, PageSettingsOpener } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import type { PanelRegistry } from "../shell/panels.js";
import { addPolicyPage } from "../site/index.js";
import { THEME_PANEL_ID } from "../theme/index.js";
import { type BundleActions, canBundle, downloadAndBundle } from "./bundle.js";

/** What Site Check's jumps and fixes reach. */
export type SiteCheckActions = {
  readonly session: Pick<
    EditorSession,
    "history" | "ui" | "edit" | "showPage" | "select" | "setViewport" | "library" | "catalogue"
  >;
  readonly panels: Pick<PanelRegistry, "show">;
  readonly settings: Pick<SettingsRegistry, "show">;
  /** Runs the stylesheet's and Publish's commands. */
  readonly commands: Pick<CommandRegistry, "run">;
  /** Page Settings for the page shown, on the tab a fix needs (3.17, #1443). */
  readonly pageSettings: PageSettingsOpener;
  /** Asks the Edit panel for the list's item a finding is in (#2942). */
  readonly itemToShow: Pick<ItemRequests, "setState">;
  /** Opens a guide's page on another website in the browser (3.17). */
  readonly openGuide: (guide: SearchGuide) => void;
  /** Download and bundle (3.9), where the window offers it. */
  readonly bundle?: BundleActions;
};

/**
 * A fix's edit, which shows what it did with an Undo toast (#1164): *Fix* doesn't say beforehand
 * what it will change.
 */
const ANNOUNCED = { announce: true } as const;

/** Settings' Custom Code: its part's id and its one section's, as site-settings registers it. */
const CODE_SETTINGS = "code";

/** The Pages panel's and the Media panel's ids (1.8, 1.9). */
const SITE_PANEL_ID = "site";
const MEDIA_PANEL_ID = "media";

/** Opens Site Settings at `section`: the web address, the forms' service, Contact or Search engines. */
function showSiteSettings(
  settings: SiteCheckActions["settings"],
  section: "address" | "forms" | "contact" | "search",
): void {
  showSettings(settings, "site", section, `siteCheck.${section}`);
}

/** Settings, open on Custom Code (3.9): the site's own code, and the addresses it may load from. */
function showCode(settings: SiteCheckActions["settings"]): void {
  showSettings(settings, CODE_SETTINGS, CODE_SETTINGS, "siteCheck.code");
}

/**
 * Shows where `place` is (F-CHK-1, click to jump): an element selected on its page (the Header's
 * and Footer's on the page shown, a shared section's in a copy of it, a Blog design's on a post,
 * and for one in a list's item its row in the Edit panel, brought to the front; for one that isn't on the
 * device shown, in the view of one it's on), a page in the
 * Pages panel, Media, a setting in the Theme panel, Site Settings at the web address, Contact or
 * Search engines, or Settings' Custom Code. A guide opens its page in the browser.
 */
export function jumpTo(
  place: FindingPlace,
  // A jump never opens Page Settings: only a fix does. Only a finding is in a list's item.
  actions: Omit<SiteCheckActions, "pageSettings" | "itemToShow"> &
    Partial<Pick<SiteCheckActions, "itemToShow">>,
): void {
  const { session, panels, settings } = actions;
  const site = session.history.document.getState();
  // An item asked for before and never shown isn't to open later, out of the blue.
  actions.itemToShow?.setState({ item: undefined });
  switch (place.kind) {
    case "element": {
      const { on, nodeId, item } = place;
      // A design with no posts to show it on: the Site panel, where its collection is.
      if (!showElement(session, on, nodeId)) {
        if (designAt(site, on) !== undefined) panels.show(SITE_PANEL_ID);
        return;
      }
      // The canvas and the Edit panel as they are on a device it's on, a computer included (#3031).
      const { devices } = place;
      if (devices?.includes(breakpointOf(session.ui.getState().viewport)) === false) {
        session.setViewport(devices[0]);
      }
      // The element shown may be a copy of a shared section's, with an id of its own.
      const shown = session.ui.getState().nodeId;
      if (item?.id !== undefined && shown !== null) {
        // Its row is only there: the canvas shows the whole list.
        panels.show("edit");
        actions.itemToShow?.setState({ item: { nodeId: shown, list: item.list, id: item.id } });
      }
      return;
    }
    case "page":
      if (site.pages[place.pageId] !== undefined) session.showPage(place.pageId);
      panels.show(SITE_PANEL_ID);
      return;
    case "menu":
    case "pages":
      panels.show(SITE_PANEL_ID);
      return;
    case "media":
      panels.show(MEDIA_PANEL_ID);
      return;
    case "theme":
      // Its colour, with its group open: the warning is under it, with a shade that reads.
      panels.show(THEME_PANEL_ID, themeFieldOf(place.setting));
      return;
    case "address":
      showSiteSettings(settings, "address");
      return;
    case "contact":
      showSiteSettings(settings, "contact");
      return;
    case "search":
      showSiteSettings(settings, "search");
      return;
    case "code":
      // The stylesheet in its own panel (6.8), where Advanced mode has it; Settings otherwise.
      if (place.part === "css" && actions.commands.run(COMMAND_IDS.stylesheet)) return;
      showCode(settings);
      return;
    case "guide":
      actions.openGuide(place.guide);
      return;
  }
}

/**
 * The field a node's heading text is in: the one its kind writes the page's main heading from as
 * text (a Heading's, a Hero's title), else a section's title. Found by what the kind declares, not
 * its name (#1995), in `catalogue`, the site's (#2158); HTML of its own (Custom Code) isn't a
 * heading's text.
 */
function headingField(catalogue: Catalogue, type: string): string {
  const main = kindIn(catalogue, type)?.mainHeading;
  return main === undefined || main.html === true ? "title" : main.field;
}

/** The text of the first heading on `nodes`: a Heading's, or a section's title. */
function firstHeading(catalogue: Catalogue, nodes: readonly NodeDoc[]): string | undefined {
  for (const node of nodes) {
    if (node.props.hidden === true) continue;
    const text = node.props[headingField(catalogue, node.type)];
    if (typeof text === "string" && pageTitle(text) !== "") return pageTitle(text);
    for (const value of Object.values(node.props)) {
      if (!isChildList(value)) continue;
      const found = firstHeading(catalogue, value);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/** "page “About”", for the history's labels. */
const pageItem = (name: string) => t("pages.item", { name });

/** The folders in folder `parent` (its segments): what a new name there must not be. */
function siblingFolders(pages: readonly PageEntry[], parent: readonly string[]): Set<string> {
  const depth = parent.length;
  return new Set(
    pages.flatMap((page) => {
      const parts = page.folder?.split("/") ?? [];
      const inParent = parent.every((segment, index) => parts[index] === segment);
      const name = parts[depth];
      return inParent && name !== undefined ? [name] : [];
    }),
  );
}

/**
 * Renames page `pageId`'s file, and its folders, where Windows keeps the name for a device (R16):
 * `con` → `con-2`, as `uniqueSlug` makes new names. A folder is renamed for every page in it, at any
 * depth, so its pages stay together (`aux/shop` and `aux/cakes` both move to `aux-2`). One undo
 * step.
 */
function renameDeviceNames({ session }: SiteCheckActions, pageId: PageId): void {
  const page = session.history.document.getState().pages[pageId];
  if (page === undefined) return;
  session.edit(
    "props",
    t("siteCheck.history.renamed", { item: pageItem(page.title) }),
    (draft) => {
      const target = draft.pages[pageId];
      if (target === undefined) return;
      const pages = Object.values(draft.pages);
      const segments = target.folder?.split("/") ?? [];
      segments.forEach((segment, index) => {
        if (!isDeviceName(segment)) return;
        const parent = segments.slice(0, index);
        const name = uniqueSlug(segment, siblingFolders(pages, parent));
        for (const each of pages) {
          const parts = each.folder?.split("/") ?? [];
          if (
            parts.length > index &&
            segments.slice(0, index + 1).every((s, i) => parts[i] === s)
          ) {
            parts[index] = name;
            each.folder = parts.join("/");
          }
        }
        segments[index] = name;
      });
      if (isDeviceName(target.slug)) {
        target.slug = uniqueSlug(target.slug, slugsInFolder(draft, target.folder, pageId));
      }
    },
    ANNOUNCED,
  );
}

/** Gives page `pageId` the title `title`. One undo step. */
function giveTitle({ session }: SiteCheckActions, pageId: PageId, title: string): void {
  session.edit(
    "props",
    t("siteCheck.history.titled", { item: pageItem(title) }),
    (draft) => {
      const target = draft.pages[pageId];
      if (target !== undefined) target.title = title;
    },
    ANNOUNCED,
  );
}

/**
 * The *Fix* for `finding` of `rule`, if it has one (F-CHK-1): a page's Windows device name renamed
 * (R16), a missing title taken from the page's first heading, the web address asked for in Site
 * Settings, a file from another website kept with the site, Page Settings opened on a page
 * without a description or on a draft page a link goes to, the section a link goes to that isn't
 * published selected, a large page's heaviest image selected, Site Settings opened where a search
 * engine's setting or a business detail goes. `undefined` when Site Check can only show where it is.
 */
export function fixFor(
  rule: string,
  finding: Finding,
  actions: SiteCheckActions,
): (() => void) | undefined {
  const { place } = finding;
  const site = actions.session.history.document.getState();
  if (rule === "deviceNames" && place.kind === "page") {
    return () => renameDeviceNames(actions, place.pageId);
  }
  if (rule === "pageTitles" && place.kind === "page") {
    const title = firstHeading(
      actions.session.catalogue(),
      site.pages[place.pageId]?.doc.content ?? [],
    );
    return title === undefined ? undefined : () => giveTitle(actions, place.pageId, title);
  }
  if (rule === "webAddress") {
    return () => showSiteSettings(actions.settings, "address");
  }
  // A Contact form or Form posts to Site Settings' service; a sign-up's address is its own,
  // which selecting it shows.
  if (rule === "forms" && finding.values?.form === "service") {
    return () => showSiteSettings(actions.settings, "forms");
  }
  // A link to a draft page (G37, #864): its Page Settings, where the page is published: Draft is
  // on General.
  const linkedPage = finding.values?.pageId;
  if (rule === "draftLinks" && typeof linkedPage === "string" && isPageIn(site.pages, linkedPage)) {
    return () => {
      actions.session.showPage(linkedPage);
      actions.pageSettings.show("general");
    };
  }
  // A link to a section set to Don't publish (#2872): the section, on the page the link opens,
  // where Show on its Not published badge publishes it again. It changes nothing by itself.
  const { hiddenOn, hiddenId } = finding.values ?? {};
  if (
    rule === "unpublishedLinks" &&
    typeof hiddenOn === "string" &&
    typeof hiddenId === "string" &&
    typeof linkedPage === "string" &&
    isPageIn(site.pages, linkedPage)
  ) {
    return () => {
      actions.session.showPage(linkedPage);
      showElement(actions.session, hiddenOn as ElementPlace, hiddenId);
    };
  }
  // The heaviest image of a page that's large on a phone (#2286): selected, to change or move.
  const { pictureOn, pictureId } = finding.values ?? {};
  if (
    (rule === "pageWeight" || rule === "firstView") &&
    place.kind === "page" &&
    typeof pictureOn === "string" &&
    typeof pictureId === "string" &&
    elementAt(site, pictureOn, pictureId) !== undefined
  ) {
    return () => {
      actions.session.showPage(place.pageId);
      showElement(actions.session, pictureOn as ElementPlace, pictureId);
    };
  }
  // The description is on Search engines, with the search result it makes (#1443).
  if (rule === "pageDescriptions" && place.kind === "page") {
    return () => {
      actions.session.showPage(place.pageId);
      actions.pageSettings.show("search");
    };
  }
  // A site that collects visitors' details with no privacy page: add one, written from Site
  // Settings, and show it (#855).
  if (rule === "privacyPage") {
    return () => {
      addPolicyPage(actions.session, "privacy", ANNOUNCED);
      actions.panels.show(SITE_PANEL_ID);
    };
  }
  if (rule === "businessDetails") {
    return () => showSiteSettings(actions.settings, "contact");
  }
  // Search engines: whether they may list the site, and where Search Console's code goes.
  if (rule === "searchHidden" || rule === "searchConsole") {
    return () => showSiteSettings(actions.settings, "search");
  }
  // A published site's year (F-CM-8) is brought up to date by publishing it again.
  if (rule === "outdatedYear") {
    return () => actions.commands.run(COMMAND_IDS.publish);
  }
  // A file from another website: Download and bundle keeps a copy with the site (3.9), once the
  // person says yes.
  const { bundle } = actions;
  const url = finding.values?.url;
  if (rule === "externalResources" && bundle !== undefined && typeof url === "string") {
    return canBundle(finding)
      ? () => {
          void downloadAndBundle(actions.session, bundle, url);
        }
      : undefined;
  }
  return undefined;
}

/**
 * *This is correct* for texts marked as holding an example (#1228, WN-3), when the example happens to
 * be right: the marks `finding`'s row is about are cleared (a testimonial's quote, name and role
 * alike, what it names in a list's items, #2942, or a section's prices on each element with one,
 * #3068) as one undo step of its own, and Site Check finds them no more. `undefined` for any other
 * finding, or one whose marks have gone.
 */
export function confirmFor(
  rule: string,
  { place, examples }: Finding,
  { session }: SiteCheckActions,
): (() => void) | undefined {
  if (rule !== "sampleDetails" || place.kind !== "element" || examples === undefined) {
    return undefined;
  }
  const site = session.history.document.getState();
  const elementWith = (nodes: readonly NodeDoc[], id: string) =>
    findNode(nodes, (each) => each.props.id === id);
  const elements = elementsAt(site, place.on);
  const node = elementWith(elements, place.nodeId);
  const isMarked = examples.elements.some(({ nodeId, marks }) => {
    const props = elementWith(elements, nodeId)?.props;
    return props !== undefined && marks.some((mark) => isExample(props, mark));
  });
  if (node === undefined || !isMarked) return undefined;
  const item = quotedElementName(node, session.library, site.sharedSections);
  return () =>
    session.edit("props", t("siteCheck.history.confirmedExample", { item }), (draft) => {
      for (const { nodeId, marks } of examples.elements) {
        const found = elementWith(elementsAt(draft, place.on), nodeId);
        if (found === undefined) continue;
        for (const mark of marks) clearExample(found.props, mark);
      }
    });
}
