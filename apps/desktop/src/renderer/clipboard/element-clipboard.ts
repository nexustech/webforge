import type { EditorLevel } from "@webforge/editor-ui";
import { plural, pluralRefusal, refusal, t } from "@webforge/i18n";
import {
  clearsDescription,
  copiedNodeId,
  findNode,
  isNodeDoc,
  MAX_COPIED_NODES,
  type MediaMeta,
  mediaItem,
  type NodeDoc,
  newId,
  newSharedCopy,
  pageAnchors,
  pastedCopies,
  removeNode,
  type SiteDoc,
} from "@webforge/model";
import {
  type ComponentLibrary,
  holdsOverfullSlot,
  overfillsSlots,
  videoEmbed,
  withCleanRichText,
} from "@webforge/site-components";
import { kindIn } from "@webforge/site-components/catalogue-data";
import type { ClipboardApi, ClipboardWriteResult } from "../../shared/ipc/clipboard.js";
import { type AddTarget, addTarget, footerTargetFor, insertAt } from "../add/index.js";
import { currentPage, type EditorSession } from "../editor/editor-session.js";
import { labelFor, quotedElementName } from "../editor/labels.js";
import type { SharedPlace } from "../editor/shared-confirmations.js";
import {
  pagesThatShow,
  type SharedRegion,
  sharedHomeOf,
  sharedRegionOf,
  shownLayout,
} from "../editor/shared-layout.js";
import {
  type CopySelection,
  copySelection,
  updateSectionField,
} from "../editor/shared-sections.js";
import { reportFailure } from "../log.js";
import {
  addedSomeNotice,
  addMedia,
  filesPlacedIn,
  type Notify,
  type PasteRead,
  type PasteSource,
  putInMedia,
  tellImport,
} from "../media/index.js";
import { siteSession } from "../storage/index.js";

/**
 * Copy, Cut and Paste of sections and elements (1.25, F-ED-16): within a page, between pages and
 * into another site opened later. The elements travel through the system clipboard with the Media
 * items they show; each paste or cut is one undo step.
 */

/** The parts of an editor session copying and pasting use. */
export type ClipboardSession = Pick<
  EditorSession,
  "history" | "ui" | "edit" | "library" | "select" | "sendHeldText"
>;

/** How undo labels and messages name an element: its Layers name, else its component's name. */
const itemName = (session: ClipboardSession, node: NodeDoc) =>
  quotedElementName(node, session.library);

/**
 * The selected element: on the shown page, in the shared Header or Footer (`region`, F-ED-7),
 * which every page shows, or in a linked copy of a shared section (`copy`, F-ED-23), as its shared
 * section holds it.
 */
function selectedNode(
  session: ClipboardSession,
):
  | { readonly node: NodeDoc; readonly region?: SharedRegion; readonly copy?: CopySelection }
  | undefined {
  const { nodeId, pageId } = session.ui.getState();
  if (nodeId === null) return undefined;
  const isSelected = (node: NodeDoc) => node.props.id === nodeId;
  const own = findNode(currentPage(session)?.doc.content ?? [], isSelected);
  if (own !== undefined) return { node: own };
  // The Header and Footer as this page shows them: never one its Page Settings hide.
  const site = session.history.document.getState();
  const layout = shownLayout(site, pageId);
  const region = sharedRegionOf(layout, nodeId);
  const node = region === undefined ? undefined : findNode(layout[region], isSelected);
  if (node !== undefined && region !== undefined) return { node, region };
  const copy = copySelection(site, pageId, nodeId);
  return copy === undefined ? undefined : { node: copy.node, copy };
}

/**
 * The Media items `nodes` hold, as the site has them: the images they show and the documents they
 * link to (#979), so a paste in another site has them too.
 */
function mediaOf(session: ClipboardSession, nodes: readonly NodeDoc[]): MediaMeta[] {
  const { media } = session.history.document.getState();
  return [...filesPlacedIn(nodes, session.library)].flatMap((id) => {
    const item = mediaItem(media, id);
    return item === undefined ? [] : [item];
  });
}

/**
 * Copies the selected element, with everything in it, to the clipboard. With `cut`, also removes
 * it as one step ("Cut Heading"), once the copy is on the clipboard: from the page, or from the
 * shared Header or Footer and so every page, after `cut.confirmShared` agrees (D7). The Header and
 * Footer themselves are never copied or cut. A linked copy of a shared section is copied as its
 * section, with the shared section's id (F-ED-23); cutting it removes the copy from the page.
 * Cutting an element inside a copy removes it from the shared section, so from every copy, after
 * `cut.confirmShared` agrees too. Returns whether it copied.
 */
export async function copySelected(
  session: ClipboardSession,
  clipboard: Pick<ClipboardApi, "write">,
  notify: (message: string) => void,
  /** To cut, not copy: `confirmShared` asks first when the cut changes every page (D7). */
  cut?: { readonly confirmShared: (item: string, place: SharedPlace) => Promise<boolean> },
): Promise<boolean> {
  const selected = selectedNode(session);
  if (selected === undefined) {
    return false;
  }
  const { node, region, copy } = selected;
  // The copy itself, not an element in it: pasted into this site, it places another linked copy.
  const whole = copy !== undefined && copy.node === copy.shared.section;
  // The shared Header and Footer themselves stay, like Duplicate and Delete leave them (F-ED-7);
  // the elements inside them can be copied and cut.
  const { layout } = session.history.document.getState();
  if (region !== undefined && layout[region].some((top) => top.props.id === node.props.id)) {
    notify(refusal("site.clipboard.sharedRegion", { item: itemName(session, node) }));
    return false;
  }
  // Cut from the shared Header or Footer, or from inside a linked copy's shared section, changes
  // every page showing it: asked before anything. A whole copy goes from this page only.
  const place: SharedPlace | undefined =
    region !== undefined
      ? { region }
      : copy !== undefined && !whole
        ? { sharedSection: copy.shared.id }
        : undefined;
  // An item this version can't show is copied as it is, but never cut: this version could only
  // refuse to paste it back, so Undo alone would bring it back (#2158).
  if (cut !== undefined && kindIn(session.library.components, node.type) === undefined) {
    notify(refusal("site.clipboard.cantCut"));
    return false;
  }
  if (cut !== undefined && place !== undefined) {
    if (!(await cut.confirmShared(itemName(session, node), place))) return false;
  }
  // The page it is on: the user may have moved on by the time the copy is on the clipboard.
  const ui = session.ui.getState();
  let result: ClipboardWriteResult;
  try {
    result = await clipboard.write(siteSession(), {
      nodes: [node],
      media: mediaOf(session, [node]),
      ...(whole ? { sharedSectionId: copy.shared.id } : {}),
    });
  } catch (error) {
    // said: site.clipboard.copyFailed
    reportFailure(cut !== undefined ? "clipboard.cut" : "clipboard.copy", error);
    result = { status: "failed", reason: "unknown" };
  }
  if (result.status !== "copied") {
    notify(t("site.clipboard.copyFailed"));
    return false;
  }
  if (cut !== undefined) {
    // What goes: the copy node for a whole copy; else the element where it really is.
    const id = whole ? copy.copy.props.id : node.props.id;
    const shared = copy?.shared.name;
    const inSection = copy !== undefined && !whole;
    session.edit(
      "remove",
      inSection && shared !== undefined
        ? // Inside a copy, as the canvas names any edit there (F-ED-23).
          t("history.editedSharedSection", { name: shared })
        : t("site.clipboard.history.cut", {
            // "Cut shared Heading", as the other steps in the Header or Footer name it (F-ED-7).
            // {item} comes quoted when it's a name: "Cut “Hours”".
            item:
              shared !== undefined
                ? t("history.namedItem", { name: shared })
                : region === undefined
                  ? itemName(session, node)
                  : t("history.sharedItem", { item: itemName(session, node) }),
          }),
      (draft) => {
        // From the shared Header or Footer, or a shared section, it goes from every page.
        const section = inSection ? draft.sharedSections[copy.shared.id]?.section : undefined;
        const list =
          section !== undefined
            ? [section]
            : region === undefined
              ? draft.pages[ui.pageId]?.doc.content
              : draft.layout[region];
        if (list !== undefined) removeNode(list, id);
      },
      { selectionAfter: { ...ui, nodeId: null } },
    );
    if (session.ui.getState().nodeId === ui.nodeId) session.select(null);
  }
  return true;
}

/**
 * Where pasted `nodes` go on a page with top-level `content`: where the Add panel would add the
 * first one (1.13), if that place takes them all. `undefined` when no place on the page does, such
 * as for an FAQ question with no FAQ on the page, or a Header (never part of a page).
 */
export function pasteTarget(
  library: ClipboardSession["library"],
  content: readonly NodeDoc[],
  nodes: readonly NodeDoc[],
  selectedId: string | null,
): AddTarget | undefined {
  const [first, ...rest] = nodes;
  if (first === undefined) return undefined;
  const target = addTarget(library, content, first.type, selectedId);
  if (target === undefined) return undefined;
  // Not more than the place holds (a Columns' four), all of them counted.
  const after = structuredClone(content) as NodeDoc[];
  insertAt(after, target, nodes);
  if (overfillsSlots(library, content, after)) return undefined;
  const sameTarget = (node: NodeDoc) => {
    const other = addTarget(library, content, node.type, selectedId);
    return (
      other?.parentId === target.parentId &&
      other.slot === target.slot &&
      other.index === target.index
    );
  };
  return rest.every(sameTarget) ? target : undefined;
}

/**
 * Where pasted `nodes` go in the Footer's columns, with the Footer or an element in it selected
 * (#1335): where the Add panel would add the first one (5.39), if that place takes them all, as
 * {@link pasteTarget} says for a page. `undefined` when no column does: they then go on the page.
 */
function footerPasteTarget(
  library: ClipboardSession["library"],
  site: SiteDoc,
  nodes: readonly NodeDoc[],
  selectedId: string | null,
): AddTarget | undefined {
  const [first, ...rest] = nodes;
  if (first === undefined) return undefined;
  const target = footerTargetFor(library, site, selectedId, first.type);
  if (target === undefined) return undefined;
  const footer = site.layout.footer;
  const after = structuredClone(footer) as NodeDoc[];
  insertAt(after, target, nodes);
  if (overfillsSlots(library, footer, after)) return undefined;
  const sameTarget = (node: NodeDoc) => {
    const other = footerTargetFor(library, site, selectedId, node.type);
    return (
      other?.parentId === target.parentId &&
      other.slot === target.slot &&
      other.index === target.index
    );
  };
  return rest.every(sameTarget) ? target : undefined;
}

/**
 * The anchors an element pasted into the Footer may not repeat (#1335): those of every page that
 * shows it, each with its linked copies', the Header's and the Footer's, as the Edit panel takes
 * them for an element of the Footer.
 */
function footerAnchors(site: SiteDoc): Set<string> {
  const taken = pageAnchors([], site.sharedSections, site.layout);
  for (const page of pagesThatShow(site, "footer")) {
    const shown = shownLayout(site, page.id);
    for (const anchor of pageAnchors(page.doc.content, site.sharedSections, shown)) {
      taken.add(anchor);
    }
  }
  return taken;
}

/**
 * The element a paste goes beside or into, as the Add panel's place for it (1.13): the selected
 * one on the page, or the linked copy holding it (F-ED-23). Nothing for one in the shared Header or
 * Footer: what the Footer's columns don't take goes into the page (#1335), and nothing goes in the
 * Header (F-ED-7), so the page takes it as with nothing selected. The Header and Footer as this
 * page shows them, as when copying.
 */
function pasteSelection(session: ClipboardSession): string | null {
  const ui = session.ui.getState();
  const site = session.history.document.getState();
  // Nor into a post's Blog design, which the canvas draws around the page as it does them (6.10a).
  if (ui.nodeId === null || sharedHomeOf(site, ui.pageId, ui.nodeId) !== undefined) {
    return null;
  }
  return copySelection(site, ui.pageId, ui.nodeId)?.copy.props.id ?? ui.nodeId;
}

/** What the user is told when the clipboard has nothing to paste or couldn't be read. */
function readMessage(result: Extract<PasteRead, { status: "empty" | "failed" }>): string {
  if (result.status === "empty") return refusal("site.clipboard.nothing");
  if (result.reason === "read-only") return refusal("site.clipboard.readOnly");
  if (result.reason === "newer-format") return t("site.clipboard.newerFormat");
  if (result.reason === "older-format") return t("site.clipboard.olderFormat");
  return t("site.clipboard.pasteFailed");
}

/**
 * `nodes` without the elements offered in Advanced mode only (Custom Code), in slots too, and how
 * many it left out. In Simple mode a paste brings none (#649, S1): the person would never see the
 * code it carries, which runs for the site's visitors. Custom Code is the only such element, and
 * the message names it: another would need wording of its own.
 */
function withoutAdvancedOnly(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
): { readonly nodes: NodeDoc[]; readonly left: number } {
  let left = 0;
  const keep = (list: readonly NodeDoc[]): NodeDoc[] =>
    list.flatMap((node) => {
      if (library.components[node.type]?.advancedOnly === true) {
        left += 1;
        return [];
      }
      const props: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node.props)) {
        // Item by item, whatever the array holds, not by the model's rule for child nodes: this
        // keeps the site's own code out (#649), so a node in an array that also holds something
        // else (which only code that skips the schema can make) is checked too, never kept as is.
        props[key] = Array.isArray(value)
          ? value.flatMap((item) => (isNodeDoc(item) ? keep([item]) : [item]))
          : value;
      }
      return [{ ...node, props: props as NodeDoc["props"] }];
    });
  return { nodes: keep(nodes), left };
}

/** Where the person is: the page, what's selected, and the last step of the history. */
const placeOf = (session: ClipboardSession) => {
  const { pageId, nodeId } = session.ui.getState();
  const { entries, cursor } = session.history.state.getState();
  return { pageId, nodeId, step: entries[cursor - 1] };
};

type Place = ReturnType<typeof placeOf>;

/** Where a paste still being read was begun, and whether the person has gone elsewhere since. */
type Begun = { at: Place; moved: boolean };

/** The pastes being read, by session, in the order they were begun. */
const readings = new WeakMap<ClipboardSession, Set<Begun>>();

function pastesBeingRead(session: ClipboardSession): Set<Begun> {
  const known = readings.get(session) ?? new Set();
  readings.set(session, known);
  return known;
}

/**
 * Whether the person is still where they began a paste: on the same page and element, and not
 * typing there since (a step that goes on taking what's typed or dragged has a key).
 */
const stillThere = ({ at, moved }: Begun, now: Place): boolean =>
  !moved &&
  now.pageId === at.pageId &&
  now.nodeId === at.nodeId &&
  (now.step === at.step || (now.step?.coalesceKey ?? null) === null);

/**
 * Pastes what the clipboard holds. Elements go into the shown page, where {@link pasteTarget} puts
 * them, as one step ("Pasted Heading") that selects the first; their images join the site's Media in
 * the same step, keeping their ids. A copied linked copy pastes as a section of the page's own, as
 * Ctrl/Cmd-drag copies one; `linked` (Paste as Linked Copy, Mod + Shift + V, F-ED-23) places
 * another linked copy instead, and pastes nothing but says so for anything else. In a site without
 * the shared section, both paste a section of its own. Image files or a copied image go to Media
 * and the selection ({@link pasteMedia}); a copied video address, to a new Embed video
 * ({@link pasteVideo}). Returns whether it pasted. In Simple mode (`level`, F-ED-11), elements
 * for Advanced mode only are left out, and it says how many ({@link withoutAdvancedOnly}).
 */
export async function pasteElements(
  session: ClipboardSession,
  clipboard: PasteSource,
  notify: Notify,
  linked = false,
  level: EditorLevel = "simple",
): Promise<boolean> {
  const begun: Begun = { at: placeOf(session), moved: false };
  const reading = pastesBeingRead(session);
  reading.add(begun);
  let result: PasteRead;
  try {
    result = await clipboard.read();
  } catch (error) {
    // said: site.clipboard.pasteFailed
    reportFailure("clipboard.paste", error);
    result = { status: "failed", reason: "unknown" };
  }
  // Text typed meanwhile that the canvas holds back is recorded first, so it's known of.
  await session
    .sendHeldText()
    // silent: the paste goes on, and what was typed is still on the canvas.
    .catch((error: unknown) => reportFailure("clipboard.sendHeldText", error));
  const now = placeOf(session);
  const { pages, layout, sharedSections } = session.history.document.getState();
  const pasted = placeRead(session, result, notify, linked, level, stillThere(begun, now));
  const after = placeOf(session);
  const site = session.history.document.getState();
  const placed =
    site.pages !== pages || site.layout !== layout || site.sharedSections !== sharedSections;
  // One begun after this goes on from what this one selected, which is no move of the person's. One
  // begun before it, and slower, would replace what this one placed: it goes to Media only.
  let earlier = true;
  for (const other of reading) {
    if (other === begun) earlier = false;
    else if ((earlier && placed) || !stillThere(other, now)) other.moved = true;
    else other.at = after;
  }
  reading.delete(begun);
  return pasted;
}

/** Places what a paste read, as {@link pasteElements} says; `inPlace` is {@link stillThere}'s. */
function placeRead(
  session: ClipboardSession,
  result: PasteRead,
  notify: Notify,
  linked: boolean,
  level: EditorLevel,
  inPlace: boolean,
): boolean {
  if (result.status === "elements" || result.status === "media") {
    if (linked && (result.status === "media" || result.elements.sharedSectionId === undefined)) {
      notify(refusal("site.clipboard.onlySharedLinked"));
      return false;
    }
  }
  if (result.status === "media") {
    return pasteMedia(session, result, notify, inPlace);
  }
  if (result.status === "address") {
    if (!linked) return pasteVideo(session, result.address, notify);
    notify(refusal("site.clipboard.onlySharedLinked"));
    return false;
  }
  if (result.status !== "elements") {
    notify(readMessage(result));
    return false;
  }
  const { media, sharedSectionId } = result.elements;
  const allowed =
    level === "advanced"
      ? { nodes: result.elements.nodes, left: 0 }
      : withoutAdvancedOnly(result.elements.nodes, session.library);
  if (allowed.left > 0) notify(pluralRefusal("site.clipboard.advancedLeftOut", allowed.left));
  const { nodes } = allowed;
  const [first] = nodes;
  // One the site's list lacks has no place it may go, and no name but words (#2158).
  if (nodes.some((node) => kindIn(session.library.components, node.type) === undefined)) {
    notify(refusal("site.clipboard.cantShow"));
    return false;
  }
  const page = currentPage(session);
  const ui = session.ui.getState();
  if (first === undefined || page === undefined || nodes.length > MAX_COPIED_NODES) {
    return false;
  }
  const site = session.history.document.getState();
  const layout = shownLayout(site, ui.pageId);
  // With the Footer or an element in it selected, into its columns, on every page, where they fit
  // (#1335); a linked copy goes on a page only.
  const footerTarget = linked
    ? undefined
    : footerPasteTarget(session.library, site, nodes, ui.nodeId);
  const target =
    footerTarget ?? pasteTarget(session.library, page.doc.content, nodes, pasteSelection(session));
  if (target === undefined) {
    // Over the limit itself (a Columns of five, from an old file), no place takes it (#384).
    notify(
      holdsOverfullSlot(session.library, nodes)
        ? refusal("bulk.overfull")
        : refusal("site.clipboard.cantPaste", { item: itemName(session, first) }),
    );
    return false;
  }
  const shared =
    linked && sharedSectionId !== undefined && Object.hasOwn(site.sharedSections, sharedSectionId)
      ? site.sharedSections[sharedSectionId]
      : undefined;
  if (shared !== undefined && target.parentId !== null) {
    // A linked copy goes on the page itself only: pasting it unlinked here isn't what was asked.
    notify(
      refusal("site.clipboard.cantPaste", { item: t("history.namedItem", { name: shared.name }) }),
    );
    return false;
  }
  if (shared !== undefined) {
    // A copy of a shared section this site has: another linked copy (F-ED-23).
    const copy = newSharedCopy(page.doc.content, shared.id, site.sharedSections, layout);
    const selected = copiedNodeId(copy.props.id, shared.section.props.id);
    session.edit(
      "insert",
      t("history.addedSharedCopy", { name: shared.name }),
      (draft) => {
        const content = draft.pages[ui.pageId]?.doc.content;
        if (content !== undefined) insertAt(content, target, [copy]);
      },
      { selectionAfter: { ...ui, nodeId: selected }, apply: true },
    );
    return true;
  }
  // The page's own anchors, its copies' and the shared Header's and Footer's are taken; in the
  // Footer, every page's that shows it (#1335). Any program can put rich text on the clipboard: it
  // is cleaned as the editor's is (S23).
  const taken =
    footerTarget === undefined
      ? pageAnchors(page.doc.content, site.sharedSections, layout)
      : footerAnchors(site);
  const copies = withCleanRichText(pastedCopies(nodes, taken), session.library);
  const firstId = copies[0]?.props.id ?? null;
  // In the Footer, "Pasted shared Text", as the other steps there name it (F-ED-7).
  const item =
    footerTarget === undefined
      ? itemName(session, first)
      : t("history.sharedItem", { item: itemName(session, first) });
  const label =
    copies.length === 1
      ? t("site.clipboard.history.pasted", { item })
      : plural("site.clipboard.history.pastedCount", copies.length);
  session.edit(
    "insert",
    label,
    (draft) => {
      const content =
        footerTarget === undefined ? draft.pages[ui.pageId]?.doc.content : draft.layout.footer;
      if (content === undefined) return;
      // An image this site already has stays as it is; the others join its Media.
      putInMedia(
        draft,
        media.filter((item) => !Object.hasOwn(draft.media, item.id)),
      );
      insertAt(content, target, copies);
    },
    { selectionAfter: { ...ui, nodeId: firstId }, apply: true },
  );
  // Images whose copies Webforge no longer keeps (it quit since the copy): the elements came
  // without them (#459).
  if (result.missingImages > 0) {
    notify(plural("site.clipboard.imagesMissing", result.missingImages));
  }
  return true;
}

/**
 * Puts a copied video address, YouTube's or Vimeo's (F-ED-16), in a new Embed video, where the Add
 * panel would place one, as one "Added Embed video" step that selects it. Any other address is
 * nothing to paste; a page with nowhere for an element says it can't take one.
 */
function pasteVideo(
  session: ClipboardSession,
  address: string,
  notify: (message: string) => void,
): boolean {
  const type = "EmbedVideo";
  const defaults = session.library.components[type]?.defaults;
  const page = currentPage(session)?.doc;
  // Checked again here, as the canvas will: main only knows it's a web address.
  if (videoEmbed(address) === null || defaults === undefined || page === undefined) {
    notify(refusal("site.clipboard.nothing"));
    return false;
  }
  const ui = session.ui.getState();
  const id = newId("node");
  const node: NodeDoc = { type, props: { ...structuredClone(defaults), id, address } };
  const target = addTarget(session.library, page.content, type, pasteSelection(session));
  if (target === undefined) {
    notify(refusal("site.clipboard.cantPaste", { item: itemName(session, node) }));
    return false;
  }
  const label = labelFor(
    { kind: "insert", nodeId: id, componentType: type, field: null, page, selection: id },
    session.library,
  );
  session.edit(
    "insert",
    label,
    (draft) => {
      const content = draft.pages[ui.pageId]?.doc.content;
      if (content !== undefined) insertAt(content, target, [node]);
    },
    { selectionAfter: { ...ui, nodeId: id }, apply: true },
  );
  return true;
}

/**
 * Puts one pasted image in a new Image element (2.9), where the Add panel would place an element,
 * joining Media in the same step, which selects it. False, changing nothing, for anything but one
 * image, or a page with nowhere for an element.
 */
function pasteAsImage(session: ClipboardSession, items: readonly MediaMeta[]): boolean {
  const [item] = items;
  const defaults = session.library.components.Image?.defaults;
  const page = currentPage(session)?.doc.content;
  const ui = session.ui.getState();
  // In the Footer's column the selection is in, where a column takes one (#1335); else the page.
  const inFooter = footerTargetFor(
    session.library,
    session.history.document.getState(),
    ui.nodeId,
    "Image",
  );
  const target =
    inFooter ??
    (page === undefined
      ? undefined
      : addTarget(session.library, page, "Image", pasteSelection(session)));
  if (
    items.length !== 1 ||
    item?.kind !== "image" ||
    defaults === undefined ||
    target === undefined
  ) {
    return false;
  }
  const id = newId("node");
  const node: NodeDoc = {
    type: "Image",
    props: { ...structuredClone(defaults), id, image: { mediaId: item.id } },
  };
  session.edit(
    "insert",
    t("site.clipboard.history.pastedImage", {
      name: item.fileName,
    }),
    (draft) => {
      const content =
        inFooter === undefined ? draft.pages[ui.pageId]?.doc.content : draft.layout.footer;
      if (content === undefined) return;
      putInMedia(draft, [item]);
      insertAt(content, target, [node]);
    },
    { selectionAfter: { ...ui, nodeId: id }, apply: true },
  );
  return true;
}

/**
 * Pastes imported image files or a copied image (F-ED-16): one image goes into the selected
 * element's image field, if it has one ("Pasted image 'shop.png'"), and joins Media in the same
 * step; in the shared Header or Footer, every page shows it ("… into shared Header"), and in a
 * linked copy, the shared section holds it, so every copy does ("Edited shared section …", as the
 * canvas names any edit there, F-ED-23). Anything
 * else goes in an Image element of its own (2.9, "Pasted image 'shop.png'"), placed where the Add
 * panel would place one and selected, in the same step; several files, or a page with nowhere for
 * an element, are added to Media ("Added image 'shop.png'"), which a message says. Files Media
 * didn't take, and pictures it changed, are named in a message, as for a drop.
 *
 * Making a picture usable can take seconds (#2861). Pasted `inPlace`, the page and the selection are
 * what they were; otherwise it goes to Media only, never where the person didn't paste it.
 */
function pasteMedia(
  session: ClipboardSession,
  pasted: Extract<PasteRead, { status: "media" }>,
  notify: Notify,
  inPlace: boolean,
): boolean {
  const { items, stoppedOf, rejected, changed = [] } = pasted;
  tellImport({ status: "imported", items, rejected, changed }, notify);
  const [item] = items;
  if (item === undefined) {
    return false;
  }
  const stopped = stoppedOf !== undefined;
  // Stopped partway, nothing is placed: what came in stays in Media, and it says how many, with
  // Undo, as a drop does. Stopped too late to leave anything out, it says so as usual.
  const some = stopped ? addedSomeNotice({ items, stopped, total: stoppedOf }) : undefined;
  if (some !== undefined) {
    addMedia(session, items, some);
    return true;
  }
  const mayPlace = inPlace && !stopped;
  const selected = mayPlace ? selectedNode(session) : undefined;
  const field =
    selected === undefined || items.length > 1 || item.kind !== "image"
      ? undefined
      : Object.entries(session.library.components[selected.node.type]?.fields ?? {}).find(
          ([, def]) => def.kind === "media",
        )?.[0];
  if (mayPlace && (selected === undefined || field === undefined) && pasteAsImage(session, items)) {
    return true;
  }
  if (selected === undefined || field === undefined) {
    addMedia(session, items);
    notify(
      items.length === 1
        ? t("site.clipboard.addedToMedia", {
            name: item.fileName,
          })
        : plural("site.clipboard.addedCountToMedia", items.length),
    );
    return true;
  }
  const { node, region, copy } = selected;
  const ui = session.ui.getState();
  const id = node.props.id;
  const site = session.history.document.getState();
  const label =
    copy !== undefined
      ? t("history.editedSharedSection", {
          name: copy.shared.name,
        })
      : region === undefined
        ? t("site.clipboard.history.pastedImage", {
            name: item.fileName,
          })
        : t("site.clipboard.history.pastedSharedImage", {
            name: item.fileName,
            item: t("history.sharedItem", { item: itemName(session, node) }),
          });
  session.edit(
    "props",
    label,
    (draft) => {
      putInMedia(draft, [item]);
      if (copy !== undefined) {
        // Inside a linked copy: the element is the shared section's, which every copy shows.
        updateSectionField(draft, site, copy.shared.id, id, field, () => ({ mediaId: item.id }));
        return;
      }
      const list =
        region === undefined ? draft.pages[ui.pageId]?.doc.content : draft.layout[region];
      const target = list === undefined ? undefined : findNode(list, (n) => n.props.id === id);
      if (target !== undefined) target.props[field] = { mediaId: item.id };
    },
    { selectionAfter: ui },
  );
  // The alt text that described the old picture goes with it, and the person is asked for the new
  // one's, as when they choose another in the Edit panel (#1371).
  if (
    clearsDescription(node.props[field], { mediaId: item.id }, { ...site.media, [item.id]: item })
  ) {
    notify(t("site.media.field.altCleared"));
  }
  return true;
}
