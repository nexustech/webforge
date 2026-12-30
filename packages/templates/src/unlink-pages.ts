import {
  anchorFinder,
  clearExample,
  isExample,
  type LinkValue,
  linkValueSchema,
  type MenuItem,
  mapSiteElements,
  markExamples,
  type NodeDoc,
  pageIdSchema,
  richTextLinkValue,
  type SiteDoc,
} from "@webforge/model";

/** A component's buttons to other pages: what holds them, and what goes when they do. */
type Buttons = {
  /** Each button's words and link, by field, the main one first. */
  readonly buttons: readonly (readonly [label: string, link: string])[];
  /** A line of text said for the button, which goes with the last of them. */
  readonly line?: string;
  /** The switch that shows the button: switched off, its words kept for when it's on again. */
  readonly toggle?: string;
  /** The component is nothing without its button, so all of it goes. */
  readonly whole?: true;
};

/**
 * Every component with a button that links, by type. The catalogue says the same (a link field's
 * `button` names its words) in 300 KB that the start screen and main would load for this alone, so
 * `unlink-pages.test.ts` holds this to it.
 */
export const LINKED_BUTTONS: Readonly<Record<string, Buttons>> = {
  Button: { buttons: [["label", "link"]], whole: true },
  CallToAction: { buttons: [["buttonLabel", "buttonLink"]], line: "buttonNote", whole: true },
  Faq: { buttons: [["buttonLabel", "buttonLink"]], line: "buttonLine" },
  Header: { buttons: [["buttonLabel", "buttonLink"]], toggle: "button" },
  Hero: {
    buttons: [
      ["buttonLabel", "buttonLink"],
      ["secondButtonLabel", "secondButtonLink"],
    ],
    line: "buttonNote",
  },
  PricingPlan: { buttons: [["buttonLabel", "link"]] },
};

type PageLink = Extract<LinkValue, { kind: "page" }>;

/** Whether a link to a page, or a section of one, has nowhere to go any more. */
type IsGone = (link: Pick<PageLink, "pageId" | "anchor">) => boolean;

const isGoneLink = (value: unknown, isGone: IsGone): boolean => {
  if (typeof value !== "object" || value === null || !("kind" in value)) return false;
  const link = linkValueSchema.safeParse(value);
  return link.success && link.data.kind === "page" && isGone(link.data);
};

/** A link in rich text: its address, and the words it's on. */
const RICH_TEXT_LINK = /<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;

/**
 * `value`, a prop's, without its links that are `isGone`: the words of one in rich text stay, and a
 * list of pages loses those that went. `undefined` for a link itself, and `value` itself when
 * nothing in it goes. Elements in it are left as they are: {@link mapSiteElements} comes to them.
 */
function withoutLinks(value: unknown, isGone: IsGone): unknown {
  if (typeof value === "string") {
    return value.replace(RICH_TEXT_LINK, (link: string, href: string, words: string) =>
      isGoneLink(richTextLinkValue({ href, newTab: false }), isGone) ? words : link,
    );
  }
  if (typeof value !== "object" || value === null) return value;
  if (isGoneLink(value, isGone)) return undefined;
  if (Array.isArray(value)) {
    const kept = value.flatMap((item: unknown) => {
      // The Footer's pages, by id.
      const page = pageIdSchema.safeParse(item);
      if (page.success && isGone({ pageId: page.data })) return [];
      const left = withoutLinks(item, isGone);
      return left === undefined ? [] : [left];
    });
    return kept.length === value.length && kept.every((item, index) => item === value[index])
      ? value
      : kept;
  }
  if ("type" in value && "props" in value) return value;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const kept = withoutLinks(item, isGone);
    if (kept !== item) changed = true;
    if (kept !== undefined) next[key] = kept;
  }
  return changed ? next : value;
}

/** `node` without its buttons whose links are `isGone`; `undefined` when nothing of it is left. */
function withoutButtons(node: NodeDoc, isGone: IsGone): NodeDoc | undefined {
  const { buttons, line, toggle, whole } = LINKED_BUTTONS[node.type] ?? { buttons: [] };
  const left = buttons.filter(([, link]) => !isGoneLink(node.props[link], isGone));
  if (left.length === buttons.length) return node;
  if (whole === true) return undefined;
  const props = { ...node.props };
  if (toggle !== undefined) {
    props[toggle] = false;
    for (const [, link] of buttons) delete props[link];
    return { ...node, props };
  }
  for (const [index, [label, link]] of buttons.entries()) {
    // Those left move up: alone in the second place, a button is drawn as the lesser of two.
    const from = left[index];
    const words = from === undefined ? undefined : node.props[from[0]];
    const to = from === undefined ? undefined : node.props[from[1]];
    // Empty, as when a person clears it: a missing one can be drawn as the component's own words.
    props[label] = words ?? "";
    if (to === undefined) delete props[link];
    else props[link] = to;
    clearExample(props, label);
    if (from !== undefined && isExample(node.props, from[0])) markExamples(props, [label]);
  }
  if (line !== undefined && buttons.every(([label]) => props[label] === "")) {
    props[line] = "";
    clearExample(props, line);
  }
  return { ...node, props };
}

/** `items` of the menu without those whose link is `isGone`, in a dropdown too. */
const menuWithout = (items: readonly MenuItem[], isGone: IsGone): MenuItem[] => {
  const stays = (item: MenuItem) => !("link" in item && isGoneLink(item.link, isGone));
  return items
    .filter(stays)
    .map((item) =>
      item.kind === "group" ? { ...item, children: item.children.filter(stays) } : item,
    );
};

/**
 * Takes out of `site`, a new site, every link to the pages `pageIds`, which it doesn't have (#3089).
 * A button goes with its link, and with it what's only there for it ({@link LINKED_BUTTONS}): a
 * _Call to action_ whole. Anything else keeps its words or its picture. A link to a section that
 * went with its button goes the same way.
 */
export function unlinkPages(site: SiteDoc, pageIds: ReadonlySet<string>): void {
  if (pageIds.size === 0) return;
  const anchorBefore = anchorFinder(site);
  let now = site;
  for (;;) {
    const anchorNow = anchorFinder(now);
    const isGone: IsGone = ({ pageId, anchor }) =>
      pageIds.has(pageId) ||
      (anchor !== undefined &&
        anchorBefore(pageId, anchor) !== undefined &&
        anchorNow(pageId, anchor) === undefined);
    const next = mapSiteElements(now, (node) => {
      const kept = withoutButtons(node, isGone);
      if (kept === undefined) return undefined;
      const props = withoutLinks(kept.props, isGone);
      return props === kept.props ? kept : { ...kept, props: props as NodeDoc["props"] };
    });
    if (next === now) {
      const menu = { ...now.menu, items: menuWithout(now.menu.items, isGone) };
      Object.assign(site, now, { menu });
      return;
    }
    // Once more, for the links to what that took out.
    now = next;
  }
}
