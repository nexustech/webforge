import { t } from "@webforge/i18n";
import {
  childListsOf,
  colorFieldsIn,
  countOwnColorUses,
  type FieldKindsOf,
  isChildList,
  isKeyOf,
  isPageIn,
  isResponsiveValue,
  isSharedCopy,
  itemFieldsOfKind,
  linkValueSchema,
  mapListItemValues,
  mediaItem,
  type NodeDoc,
  newId,
  nodesIn,
  type PageEntry,
  pageEntryOf,
  pageIdSchema,
  parseColorRef,
  richTextFileLinks,
  richTextPageLinks,
  type SharedCopyNode,
  type SharedSectionsDoc,
  type SiteDoc,
  sharedSectionOf,
  slotFieldsOf,
  type ThemeTokens,
} from "@webforge/model";
import {
  type Catalogue,
  type CatalogueComponent,
  type CatalogueField,
  componentLabel,
  fieldValueSchema,
  givenItemName,
  itemKind,
  kindIn,
  quotedName,
  sanitizeStoredRichText,
  secondOfOne,
} from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import { APP_PARSE } from "./app-errors.js";
import { offLimits } from "./catalogue.js";
import { type Location, locate, nodesAt, type Placed, pagesShowing } from "./locations.js";
import { type Failure, invalid, notFound, type Plan, type Refused, refused } from "./plan.js";

// What the commands share (#986, out of `commands.ts`): looking a component up in the catalogue,
// checking values and placements, new ids, and the questions a change asks (D7, S18).

/** Whether a field is about what an element says (Content mode's), not how it looks. */
export function isContent(field: CatalogueField): boolean {
  if (field.group !== undefined) return field.group === "content";
  return !["select", "toggle", "slider", "color", "spacing", "box"].includes(field.kind);
}

/**
 * The component of `type` in `catalogue` (the site's, #2158), or why there's none an AI app may
 * use. For a type there isn't, `goes` lists the types that would do (AIB-1).
 */
export function componentOf(
  catalogue: Catalogue,
  type: string,
  goes?: () => readonly string[],
): CatalogueComponent | Failure {
  const component = kindIn(catalogue, type);
  if (component === undefined) {
    const valid = goes?.() ?? [];
    return invalid(
      valid.length === 0
        ? `There is no component "${type}". The components query lists them.`
        : // pieces: an answer to an AI app, in English
          `There is no component "${type}". These go there: ${valid.join(", ")}.`,
    );
  }
  if (offLimits(component)) {
    return refused(`AI apps can't add or edit ${component.label}.`);
  }
  return component;
}

/**
 * Why AI apps can't move or remove `node`: it, or something in its slots at any depth, is a
 * component they keep away from (S19). A linked copy holds what its shared section does (#2797).
 * `undefined` when they can.
 */
export function untouchable(
  catalogue: Catalogue,
  node: NodeDoc,
  shared: SharedSectionsDoc,
): Failure | undefined {
  const pending: NodeDoc[] = [node];
  const shows = isSharedCopy(node)
    ? sharedSectionOf(shared, node.props.sharedSectionId)
    : undefined;
  if (shows !== undefined) pending.push(shows.section);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const component = kindIn(catalogue, next.type);
    if (component !== undefined && offLimits(component)) {
      return refused(
        next === node
          ? `AI apps can't move or remove ${component.label}.`
          : `AI apps can't move or remove this: it holds ${component.label}.`,
      );
    }
    for (const [, children] of childListsOf(next)) pending.push(...children);
  }
  return undefined;
}

/**
 * `values` checked against `component`'s fields: each a field it has, not a slot or Custom Code,
 * of the field's kind. A failure says which is wrong.
 */
function checkedValues(
  component: CatalogueComponent,
  values: Readonly<Record<string, unknown>>,
): Failure | undefined {
  for (const [name, value] of Object.entries(values)) {
    // Its own fields only: `constructor` or `toString` would reach Object's (5.6).
    const field = Object.hasOwn(component.fields, name) ? component.fields[name] : undefined;
    if (field === undefined || field.kind === "slot" || field.kind === "code") {
      return invalid(`${component.label} has no field "${name}" an AI app can set.`);
    }
    const checked = fieldValueSchema(field).safeParse(value, APP_PARSE);
    if (!checked.success) {
      return invalid(`"${name}" isn't a valid ${field.kind}: ${z.prettifyError(checked.error)}`);
    }
  }
  return undefined;
}

/**
 * The first page or file in Media that `value` names (a link, an image, a list's items, a value
 * per device) and `site` doesn't have, as a failure.
 */
function missingReference(site: SiteDoc, value: unknown): Failure | undefined {
  if (typeof value === "string") {
    // Rich text's links to the site's pages and documents (`webforge:page/…`, `webforge:file/…`).
    const page = richTextPageLinks(value).find(({ pageId }) => site.pages[pageId] === undefined);
    if (page !== undefined) return notFound(`There is no page "${page.pageId}".`);
    const file = richTextFileLinks(value).find(({ mediaId }) => site.media[mediaId] === undefined);
    return file === undefined
      ? undefined
      : notFound(`There is no file "${file.mediaId}" in Media.`);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const missing = missingReference(site, item);
      if (missing !== undefined) return missing;
    }
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const named = value as Record<string, unknown>;
  if (typeof named.mediaId === "string" && mediaItem(site.media, named.mediaId) === undefined) {
    return notFound(`There is no file "${named.mediaId}" in Media.`);
  }
  if (
    named.kind === "page" &&
    typeof named.pageId === "string" &&
    !isPageIn(site.pages, named.pageId)
  ) {
    return notFound(`There is no page "${named.pageId}".`);
  }
  return missingReference(site, Object.values(named));
}

const RICH_TEXT: ReadonlySet<string> = new Set(["richtext"]);

/** `value` as `field` stores it: its rich text cleaned, a list's items' too (#2942). */
function withCleanText(field: CatalogueField | undefined, value: unknown): unknown {
  if (field === undefined) return value;
  if (field.kind === "richtext") {
    return typeof value === "string" ? sanitizeStoredRichText(value) : value;
  }
  return mapListItemValues(value, itemFieldsOfKind(field, RICH_TEXT), (each) =>
    typeof each.value === "string" ? sanitizeStoredRichText(each.value) : each.value,
  );
}

/**
 * `values` for `component` as the site will hold them, or why not: each checked against its
 * field's schema, rich text cleaned as the editor's is, and no link or image to a page or file the
 * site doesn't have. Nothing an AI app sets is what no person could have set.
 */
export function storedValues(
  site: SiteDoc,
  component: CatalogueComponent,
  values: Readonly<Record<string, unknown>>,
): { readonly values: Record<string, unknown> } | Failure {
  const wrong = checkedValues(component, values);
  if (wrong !== undefined) return wrong;
  const stored = Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      withCleanText(component.fields[name], value),
    ]),
  );
  const missing =
    missingReference(site, stored) ??
    missingPage(site, component, stored) ??
    missingOwnColour(site, component, stored);
  return missing ?? { values: stored };
}

/**
 * The first page a pages field in `values` names that the site doesn't have (HF-8), as a failure:
 * Menu links would leave it out or add it to no effect. A Blog's post is there but not a page it
 * lists, so that's an invalid value, not one that isn't found (#2548).
 */
function missingPage(
  site: SiteDoc,
  component: CatalogueComponent,
  values: Readonly<Record<string, unknown>>,
): Failure | undefined {
  for (const [name, value] of Object.entries(values)) {
    if (component.fields[name]?.kind !== "pages" || !Array.isArray(value)) continue;
    const gone = value.find((id) => typeof id !== "string" || !isPageIn(site.pages, id));
    if (gone !== undefined) return notFound(`There is no page "${String(gone)}".`);
    // A Blog's posts are left out of the pages it offers (HF-8): the Blog's own page is one.
    const post = value.find((id) => pageEntryOf(site.pages, String(id))?.collection !== undefined);
    if (post !== undefined)
      return invalid(`"${String(post)}" is a post of a Blog: Menu links lists pages.`);
  }
  return undefined;
}

/**
 * The first of the person's own colours (TC-1a, #1217) a colour field in `values` names that the
 * site's theme doesn't have, as a failure: it would draw nothing. Colour fields only, one value or
 * one per device; a text that reads `own-sky` is only text.
 */
function missingOwnColour(
  site: SiteDoc,
  component: CatalogueComponent,
  values: Readonly<Record<string, unknown>>,
): Failure | undefined {
  const ids = new Set((site.theme.ownColors ?? []).map(({ id }) => id));
  for (const [name, value] of Object.entries(values)) {
    if (component.fields[name]?.kind !== "color") continue;
    const each = isResponsiveValue(value) ? Object.values(value.$responsive) : [value];
    for (const ref of each) {
      const parsed = typeof ref === "string" ? parseColorRef(ref) : undefined;
      if (parsed !== undefined && "own" in parsed.base && !ids.has(parsed.base.own)) {
        return notFound(
          `The theme has no colour "${parsed.base.own}" of its own: the theme query lists them.`,
        );
      }
    }
  }
  return undefined;
}

/** Which of a catalogue's fields hold colours: a `color` field, or a list item's (#1308). */
const colorFields = new WeakMap<Catalogue, ReturnType<typeof colorFieldsIn>>();

/** {@link colorFields}' answer for `catalogue`, worked out once for each. */
export function colorFieldsOf(catalogue: Catalogue): ReturnType<typeof colorFieldsIn> {
  const known = colorFields.get(catalogue);
  if (known !== undefined) return known;
  const made = colorFieldsIn(catalogue);
  colorFields.set(catalogue, made);
  return made;
}

/**
 * The first of the person's own colours (TC-1a) that `next`, the theme a change sets, leaves out
 * while the site still uses it, as a failure; undefined if none. Its uses are counted with `next`
 * in place, its looks included, as the site will be: a look the change moves off the colour isn't
 * one, and a look it moves onto it is. Dropping it would leave each use drawing nothing (#1308):
 * Theme Studio's Delete asks what its uses become instead.
 */
export function droppedOwnColourInUse(
  catalogue: Catalogue,
  site: SiteDoc,
  next: ThemeTokens,
): Refused | undefined {
  const ids = new Set((next.ownColors ?? []).map(({ id }) => id));
  const changed = { ...site, theme: next };
  for (const { id, name } of site.theme.ownColors ?? []) {
    if (ids.has(id)) continue;
    const uses = countOwnColorUses(changed, id, colorFieldsOf(catalogue));
    if (uses > 0) {
      return refused(
        `The theme's colour "${name}" (${id}) is used ${uses === 1 ? "once" : `${uses} times`}: ` +
          "change those fields to another colour first, or ask the person to delete it in Theme " +
          "Studio, which asks what its uses become.",
      );
    }
  }
  return undefined;
}

/** Each catalogue's {@link catalogueFields}, made once: a page tree asks for it at every node. */
const fieldsOfCatalogue = new WeakMap<Catalogue, FieldKindsOf>();

/** A component's fields in `catalogue`, for `@webforge/model`'s {@link slotFieldsOf}. */
export function catalogueFields(catalogue: Catalogue): FieldKindsOf {
  const known = fieldsOfCatalogue.get(catalogue);
  if (known !== undefined) return known;
  const made: FieldKindsOf = (type) =>
    Object.hasOwn(catalogue, type) ? catalogue[type]?.fields : undefined;
  fieldsOfCatalogue.set(catalogue, made);
  return made;
}

/** `node` and everything in its slots, with new ids: a component's defaults keep theirs. */
export function withNewIds(node: NodeDoc): NodeDoc {
  const props = Object.fromEntries(
    Object.entries(node.props).map(([name, value]) => [
      name,
      isChildList(value) ? value.map(withNewIds) : value,
    ]),
  );
  return { type: node.type, props: { ...props, id: newId("node") } };
}

/** What {@link canGo} is told of the node itself, besides its type: none for a type not made yet. */
type Going = {
  readonly node: NodeDoc;
  /** The location's nodes, where a slot may hold one of a kind at most. */
  readonly nodes: readonly NodeDoc[];
  /** Where a node being moved is now; none for one being added. */
  readonly from?: Pick<Placed, "parent" | "slot">;
  /** The site's shared sections, which name its linked copies. */
  readonly shared: SharedSectionsDoc;
};

/** The name given to an item, as a refusal quotes it: none for one without a name. */
function nameOf(node: NodeDoc, shared?: SharedSectionsDoc): string | undefined {
  const given = givenItemName(node, shared);
  return given === undefined ? undefined : shortName(given);
}

/** An item as a refusal names it, where it starts the sentence: "“Old banner”", else "Heading". */
const itemNamed = (catalogue: Catalogue, node: NodeDoc, shared: SharedSectionsDoc): string =>
  quotedName(itemKind(catalogue, node, shared), nameOf(node, shared), true);

/** What this version can't show, as a refusal names it: by its name, never its stored type. */
const cantShow = (node: NodeDoc): string =>
  `This version can't show ${quotedName("this item", nameOf(node))}`;

/** Where what a linked copy shows is changed, as a refusal says it (#2797). */
const changedAt = (
  catalogue: Catalogue,
  copy: NodeDoc & SharedCopyNode,
  shared: SharedSectionsDoc,
): string =>
  `${itemNamed(catalogue, copy, shared)} is a linked copy: change what's in it at its shared section, { kind: "shared", sharedSectionId: "${copy.props.sharedSectionId}" }.`;

/**
 * The component of `node`, one the site holds, or why an AI app can't change its fields: a linked
 * copy is changed at its shared section, and an item this version can't show not at all. Never by
 * its stored type, as {@link componentOf} names a type an app asked for (#2797).
 */
export function componentOfNode(
  catalogue: Catalogue,
  node: NodeDoc,
  shared: SharedSectionsDoc,
): CatalogueComponent | Failure {
  if (isSharedCopy(node)) return refused(changedAt(catalogue, node, shared));
  if (kindIn(catalogue, node.type) === undefined) {
    return refused(`${cantShow(node)}, so it can't be changed.`);
  }
  return componentOf(catalogue, node.type);
}

/**
 * Whether a node of `type` can go in `slot` of `parent`, or at the top level of `location`. With
 * `going`, the node itself, also that it makes no second of what a slot holds one of (the Footer's
 * one Menu links).
 *
 * A node moved within the list it's already in always can (#2797), as in Layers: it adds nothing
 * to the list. So a linked copy moves among its page's sections, and an item this version can't
 * show within its list, though the catalogue has neither. Only the top of the Header, the Footer
 * or a shared section takes no move at all.
 */
export function canGo(
  catalogue: Catalogue,
  type: string,
  location: Location,
  parent: NodeDoc | null,
  slot: string | null,
  going?: Going,
): Failure | undefined {
  const component = kindIn(catalogue, type);
  const { from, shared = {} } = going ?? {};
  const node = going?.node ?? { type, props: { id: "" } };
  if (parent === null || slot === null) {
    if (location.kind !== "page") {
      return refused("Elements go in a section's slot here, not at the top.");
    }
    if (from?.parent === null || component?.place === "section") return undefined;
    return component === undefined
      ? cantLeave(node)
      : refused(`Only sections go at the top of a page; put ${component.label} in a section.`);
  }
  if (isSharedCopy(node)) {
    return refused(
      `${itemNamed(catalogue, node, shared)} is a linked copy of a shared section, which goes only at the top of a page.`,
    );
  }
  if (isSharedCopy(parent)) return refused(changedAt(catalogue, parent, shared));
  const holder = kindIn(catalogue, parent.type);
  if (holder === undefined)
    return refused(`${cantShow(parent)}, so nothing can be added or moved in it.`);
  const field = kindIn(holder.fields, slot);
  if (field?.kind !== "slot") return refused(`${holder.label} has no slot "${slot}".`);
  if (from?.parent?.props.id === parent.props.id && from?.slot === slot) return undefined;
  if (component === undefined) return cantLeave(node);
  const allowed =
    field.allow !== undefined
      ? field.allow.includes(type)
      : (field.accepts ?? "element") === component.place;
  if (!allowed) return refused(`${component.label} can't go in ${holder.label}'s ${slot}.`);
  // A slot that holds something other than a list of elements (a file the editor didn't write can
  // store one: a node's props are loose) is left as it is, and nothing goes in it.
  const held = parent.props[slot];
  if (
    held !== undefined &&
    !slotFieldsOf(parent, catalogueFields(catalogue)).some(([name]) => name === slot)
  ) {
    return refused(
      `${holder.label}'s ${slot} holds something other than elements, so nothing can go in it.`,
    );
  }
  // A slot that takes so many (a Columns' four columns) takes no more, as the editor refuses.
  if (field.max !== undefined && nodesIn(held).length >= field.max) {
    return refused(`${holder.label}'s ${slot} takes ${field.max} at most.`);
  }
  // One of a kind where it's held once at most (the Footer's one Menu links), as the editor.
  if (going === undefined) return undefined;
  const second = secondOfOne(
    catalogueFields(catalogue),
    going.nodes,
    String(parent.props.id),
    node,
    from === undefined ? undefined : node.props.id,
  );
  return second === undefined
    ? undefined
    : refused(
        `There's a ${componentLabel(catalogue, second)} there already, and it takes one at most.`,
      );
}

/** Why an item the catalogue lacks goes nowhere but its own list: what else takes it isn't known. */
const cantLeave = (node: NodeDoc): Failure =>
  refused(`${cantShow(node)}, so it can only be moved within the list it's in.`);

/** The node `nodeId` at `location` in `site`, or why it isn't there. */
export function find(site: SiteDoc, location: Location, nodeId: string): Placed | Failure {
  const nodes = nodesAt(site, location);
  if (nodes === undefined) return notFound("That page or shared section isn't there.");
  return locate(nodes, nodeId) ?? notFound(`There is no element "${nodeId}" there.`);
}

/** The confirmation a change at `location` needs, if it shows on more than one page (D7). */
export function confirmationAt(site: SiteDoc, location: Location): Plan["confirm"] {
  const count = pagesShowing(site, location);
  if (location.kind === "page" || count <= 1) return undefined;
  const confirm = t("ai.confirm.allow");
  if (location.kind === "layout") {
    const part = t(`ai.part.${location.part}`);
    return (app) => ({
      action: t("ai.confirm.layout", { app, part }),
      confirm,
      affectedPages: count,
    });
  }
  const name = sharedSectionOf(site.sharedSections, location.sharedSectionId)?.name ?? "";
  return (app) => ({
    action: t("ai.confirm.shared", { app, name }),
    confirm,
    affectedPages: count,
  });
}

/**
 * Where a sensitive field's value sends visitors, as text to compare and show: the text itself, or
 * a link's address (a web address, `mailto:`, `tel:`, a page or a Media file by its id), so a
 * link field marked sensitive asks as a text one does (5.6).
 */
function addressOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  const link = linkValueSchema.safeParse(value);
  if (!link.success) return "";
  switch (link.data.kind) {
    case "url":
      return link.data.href;
    case "email":
      return `mailto:${link.data.address}`;
    case "phone":
      return `tel:${link.data.number}`;
    case "page":
      return `page:${link.data.pageId}${link.data.anchor === undefined ? "" : `#${link.data.anchor}`}`;
    case "file":
      return `file:${link.data.mediaId}`;
    case "list":
      return `list:${link.data.collectionId}`;
  }
}

/** The most of an element's name, or of a page, file or list's, a confirmation shows. */
const NAME_MAX_CHARS = 40;

/**
 * Double quotation marks, as a confirmation puts around a name, and line breaks: an app writes the
 * names, so one could close the quotes and write a "from … to …" of its own (#1366 review). An
 * apostrophe (' or ’) stays: it can't close them, and most names that hold one need it (Rosa's Café).
 */
const NAME_SPOOFS = /["“”„‟«»\r\n\u2028\u2029]/g;

/**
 * `name` as a confirmation quotes it: with no quotation marks or line breaks, its spaces run
 * together, cut short past {@link NAME_MAX_CHARS}. Names an app writes (an element's, a page's
 * title, a file's or a list's) can't then read as part of the question around them.
 */
export function shortName(name: string): string {
  const plain = name.replace(NAME_SPOOFS, " ").replace(/\s+/g, " ").trim();
  return plain.length <= NAME_MAX_CHARS ? plain : `${plain.slice(0, NAME_MAX_CHARS - 1)}…`;
}

/**
 * Where `value`, a sensitive field's, sends visitors, as a confirmation names it (#1366): a page of
 * the site by its title (and a section on it by its anchor), a file by its name and a list by its
 * name, never by an id; any other address as {@link shown} names it.
 */
function named(site: SiteDoc, value: unknown): string {
  const link = linkValueSchema.safeParse(value);
  if (!link.success) return shown(addressOf(value));
  const { data } = link;
  switch (data.kind) {
    case "page": {
      const page = pageEntryOf(site.pages, data.pageId);
      if (page === undefined) return t("ai.confirm.toMissingPage");
      const title = shortName(page.title);
      return data.anchor === undefined
        ? t("ai.confirm.toPage", { page: title })
        : t("ai.confirm.toSection", { section: shortName(data.anchor), page: title });
    }
    case "file": {
      const file = mediaItem(site.media, data.mediaId);
      return file === undefined
        ? t("ai.confirm.toMissingFile")
        : t("ai.confirm.toFile", { file: shortName(file.fileName) });
    }
    case "list": {
      const list = isKeyOf(site.collections, data.collectionId)
        ? site.collections[data.collectionId]
        : undefined;
      return list === undefined
        ? t("ai.confirm.toMissingList")
        : t("ai.confirm.toList", { list: shortName(list.name) });
    }
    default:
      return shown(addressOf(value));
  }
}

/**
 * `address` as a browser reads it (WHATWG URL), or `undefined` for text that isn't a web address:
 * `\` taken as `/`, `../` resolved, and a look-alike host in punycode (`xn--…`), so a question
 * names where visitors really go.
 */
function webAddress(address: string): { readonly host: string; readonly href: string } | undefined {
  try {
    const { host, href } = new URL(address);
    return host === "" ? undefined : { host, href };
  } catch {
    return undefined;
  }
}

/** The most of an address a confirmation shows; a longer one is cut in the middle. */
const SHOWN_MAX_CHARS = 400;

/**
 * `address` as a confirmation names it: as a browser reads it, and cut in the middle past
 * {@link SHOWN_MAX_CHARS}, keeping its start (the host) and its end (where on the host).
 */
function shown(address: string): string {
  if (address === "") return t("ai.confirm.noAddress");
  const read = webAddress(address)?.href ?? address;
  if (read.length <= SHOWN_MAX_CHARS) return read;
  const start = 100;
  return `${read.slice(0, start)}…${read.slice(read.length - (SHOWN_MAX_CHARS - start - 1))}`;
}

/**
 * Where a field of `site` sends visitors before and after a change, as a confirmation names them:
 * each address's host, or the whole addresses when the hosts are the same (a payment page of
 * another account on the same service) or one isn't a web address, and the site's own pages,
 * files and lists by their names (#1366).
 */
function fromTo(
  site: SiteDoc,
  before: unknown,
  after: unknown,
): { readonly from: string; readonly to: string } {
  const from = webAddress(addressOf(before))?.host;
  const to = webAddress(addressOf(after))?.host;
  return from !== undefined && to !== undefined && from !== to
    ? { from, to }
    : { from: named(site, before), to: named(site, after) };
}

/** The text fields an element is named by, after its title field, if it has one: a plan's name. */
const NAME_FIELDS = ["name", "title", "label"] as const;

/**
 * The name or title of an element of `component` with `values`, as a confirmation names it, so two
 * plans' changes read apart (#1366); `undefined` for one without.
 */
function elementName(
  component: CatalogueComponent,
  values: Readonly<Record<string, unknown>>,
): string | undefined {
  const field =
    component.titleField ?? NAME_FIELDS.find((name) => component.fields[name]?.kind === "text");
  const value = field === undefined ? undefined : values[field];
  const name = typeof value === "string" ? shortName(value) : "";
  return name === "" ? undefined : name;
}

/**
 * Whether `value`, a sensitive field's, sends visitors away from the site: a web address, an email
 * address or a phone number, or text that holds one. A link to one of its own pages, files or
 * lists doesn't, nor does no address at all.
 */
function leavesSite(value: unknown): boolean {
  const link = linkValueSchema.safeParse(value);
  if (!link.success) return addressOf(value) !== "";
  switch (link.data.kind) {
    case "url":
      return link.data.href.trim() !== "";
    case "email":
      return link.data.address.trim() !== "";
    case "phone":
      return link.data.number.trim() !== "";
    default:
      return false;
  }
}

/**
 * Whether setting a sensitive field from `before` to `after` keeps visitors on the site (UA-7,
 * #1365): `after` links to one of its own pages, or a section on one, and `before` sent them
 * nowhere else. Such a change sends no money or details anywhere, so S18 doesn't ask for it; one
 * that replaces an outside address, such as a payment link, still does.
 */
function staysOnSite(before: unknown, after: unknown): boolean {
  const link = linkValueSchema.safeParse(after);
  return link.success && link.data.kind === "page" && !leavesSite(before);
}

/**
 * A change to where visitors' money or details go (S18): the element, its name if it has one, its
 * field, from and to.
 */
export type DestinationChange = {
  readonly item: string;
  readonly name?: string | undefined;
  readonly field: string;
  readonly from: string;
  readonly to: string;
};

/**
 * What setting `values` on an element of `component` that has `before` changes about where
 * visitors' money or details go (S18): each field marked `sensitive` whose address changes, named
 * as `site` has its pages, files and lists. A link set to one of the site's own pages, in place of
 * no outside address, isn't one (UA-7).
 */
export function destinationChanges(
  site: SiteDoc,
  component: CatalogueComponent,
  before: Readonly<Record<string, unknown>>,
  values: Readonly<Record<string, unknown>>,
): DestinationChange[] {
  // Named as the page shows it: its own name, else its default.
  const name = elementName(component, { ...component.defaults, ...before, ...values });
  return Object.entries(values).flatMap(([fieldName, value]) => {
    const field = component.fields[fieldName];
    const was = before[fieldName];
    return field?.sensitive === true &&
      addressOf(was) !== addressOf(value) &&
      !staysOnSite(was, value)
      ? [{ item: component.label, name, field: field.label, ...fromTo(site, was, value) }]
      : [];
  });
}

/**
 * The confirmation `changes` need at `location` (D7): asked always when any changes where visitors'
 * money or details go (S18), naming where each goes now and would go, all of them in one question;
 * otherwise as {@link confirmationAt} says.
 */
export function destinationConfirmation(
  site: SiteDoc,
  location: Location,
  changes: readonly DestinationChange[],
): Plan["confirm"] {
  const [first] = changes;
  if (first === undefined) return confirmationAt(site, location);
  const pages = pagesShowing(site, location);
  return (app) => ({
    action: t("ai.confirm.destination", { app, item: first.item, field: first.field }),
    description: changes
      .map(({ item, name, field, from, to }) =>
        name === undefined
          ? t("ai.confirm.destinationFromTo", { field, from, to })
          : t("ai.confirm.destinationFromToOf", { field, item, name, from, to }),
      )
      .join(" "),
    confirm: t("ai.confirm.allow"),
    affectedPages: pages,
    first: true,
    alwaysAsk: true,
  });
}

/**
 * The confirmation setting `values` on an element of `component` that has `before` needs at
 * `location` (D7), as {@link destinationConfirmation} says for its {@link destinationChanges}.
 */
export function confirmationFor(
  site: SiteDoc,
  location: Location,
  component: CatalogueComponent,
  before: Readonly<Record<string, unknown>>,
  values: Readonly<Record<string, unknown>>,
): Plan["confirm"] {
  return destinationConfirmation(
    site,
    location,
    destinationChanges(site, component, before, values),
  );
}

/** Page `pageId` of `site`, or why it isn't there. */
export function pageOf(site: SiteDoc, pageId: string): PageEntry | Failure {
  return (
    pageEntryOf(site.pages, pageId) ??
    notFound(`There is no page "${pageId}". The outline lists them.`)
  );
}

/** "page “About”", for the history's "Deleted {item}" labels, as the Pages panel's. */
export const pageItem = (title: string) => t("pages.item", { name: title });

export const nodeId = z.string().min(1).max(200);
export const values = z.record(z.string(), z.unknown());
export const placement = {
  parentId: nodeId.nullable().default(null),
  slot: z.string().min(1).max(64).nullable().default(null),
  index: z.int().min(0).optional(),
};

export const pageId = pageIdSchema.describe("A page's id, as the outline gives it.");

/**
 * The list in `slot` of the node `parentId` among `nodes`, made if it isn't there yet. Undefined
 * when there's no such node, or when `slot` holds something that isn't a slot's list of nodes,
 * which is left as it is.
 */
export function childrenOf(
  catalogue: Catalogue,
  nodes: NodeDoc[],
  parentId: string,
  slot: string,
): NodeDoc[] | undefined {
  const parent = locate(nodes, parentId)?.node;
  if (parent === undefined) return undefined;
  const list = slotFieldsOf(parent, catalogueFields(catalogue)).find(
    ([name]) => name === slot,
  )?.[1];
  if (list !== undefined) return list;
  if (parent.props[slot] !== undefined) return undefined;
  const made: NodeDoc[] = [];
  parent.props[slot] = made;
  return made;
}
