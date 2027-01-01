import { refusal, t } from "@webforge/i18n";
import {
  anchorFrom,
  type NodeAdvanced,
  parseTextOn,
  type SiteDoc,
  siteToSnapshot,
} from "@webforge/model";
import {
  itemClassGroups,
  TEXT_GROUND_FIELDS,
  takesTextAround,
  textDownTo,
  textNameIn,
} from "@webforge/site-components";
import { textItHas } from "@webforge/themes";
import type { EditorSession } from "../editor/editor-session.js";
import { type FieldTarget, fieldTarget } from "../editor/field-target.js";
import { classNames, groupsDrawn, type ItemCssApi, imageSizes } from "../editor/item-css.js";
import { elementName } from "../editor/labels.js";
import { classesOfHtml, siteSelectors } from "../editor/site-css.js";
import { placed, placeFacts } from "../editor/where-placed.js";

/** Typing in the stylesheet merges into one undo step until a pause (CT-8). */
const TYPING_KEY = "site-css";

/** The session's parts the stylesheet's actions use. */
export type StylesheetSession = Pick<
  EditorSession,
  "history" | "ui" | "library" | "catalogue" | "edit" | "codeWritten"
>;

/** The stylesheet as `site` has it. */
export const stylesheetOf = (site: SiteDoc): string => site.code.css;

/**
 * Sets the site's `custom.css` to `css` as the person types it (CT-8, 6.8): one undo step for each
 * stretch of typing, "Edited site CSS", which the next pause ends.
 */
export function editStylesheet(session: StylesheetSession, css: string): void {
  const before = stylesheetOf(session.history.document.getState());
  if (before === css) return;
  session.edit(
    "props",
    t("stylesheet.history.edited"),
    (draft) => {
      draft.code.css = css;
    },
    { coalesceKey: TYPING_KEY },
  );
  // Written here, so the owner's own (#975): the code trust step never asks about it.
  session.codeWritten(before, css);
}

/** The selected element and how to change it, or nothing when none is selected. */
function selected(session: StylesheetSession): FieldTarget | undefined {
  const { pageId, nodeId } = session.ui.getState();
  return fieldTarget(session.history.document.getState(), session.library, pageId, nodeId);
}

/** The element's own CSS classes (*CSS classes* in its Advanced tab), as a list. */
const ownClasses = (advanced: NodeAdvanced | undefined): string[] =>
  (advanced?.className ?? "").split(/\s+/).filter((name) => name !== "");

/** How many names {@link newClassFor} tries before it gives up: one per clash it meets. */
const NAME_TRIES = 10;

/**
 * A class for `target` that no element of the site has, the stylesheet doesn't name yet, and the
 * site's styles don't make a rule for, after the element's name: `opening-times`, `heading-2`. A
 * name the styles know (`hero`, a daisyUI component; `shadow-lg`, a utility) would bring their
 * look with it, so each name is compiled first, as the export would, and numbered while it makes a
 * rule. Undefined when the styles can't be asked, or every name tried clashes.
 */
async function newClassFor(
  session: StylesheetSession,
  target: FieldTarget,
  site: SiteDoc,
  api: Pick<ItemCssApi, "classCss">,
): Promise<string | undefined> {
  const { classes } = siteSelectors(site, session);
  const named = new Set(site.code.css.match(/[\w-]+/g));
  const clashes = new Set<string>();
  const name = elementName(target.node, session.library, site.sharedSections);
  for (let tries = 0; tries < NAME_TRIES; tries++) {
    const candidate = anchorFrom(
      name,
      (each) => classes.has(each) || named.has(each) || clashes.has(each),
    );
    const compiled = await api.classCss(site.theme, [candidate]);
    if (compiled.status === "failed") return undefined;
    const css = compiled.css[0];
    if (css === null || css === undefined || css.trim() === "") return candidate;
    clashes.add(candidate);
  }
  return undefined;
}

/** `css` with `rule` after it, on a line of its own, and where the rule starts. */
function appended(css: string, rule: string): { readonly css: string; readonly at: number } {
  const before = css.trimEnd();
  const separator = before === "" ? "" : "\n\n";
  return { css: `${before}${separator}${rule}\n`, at: before.length + separator.length };
}

/** What *Target this element* did: where the caret goes, in the stylesheet as it is now. */
export type Targeted = { readonly caret: number } | { readonly refused: string };

/**
 * *Target this element* (CT-8): adds an empty rule for the selected element at the end of the
 * stylesheet, for the caret to go into. Its selector is the element's anchor (`#opening-times`),
 * or a class of its own ({@link newClassFor}), added to its *CSS classes* in the same undo step.
 */
export async function targetSelected(
  session: StylesheetSession,
  api: Pick<ItemCssApi, "classCss">,
): Promise<Targeted> {
  const target = selected(session);
  if (target === undefined) return { refused: t("stylesheet.target.none") };
  const site = session.history.document.getState();
  const anchor = (target.node.props.advanced as NodeAdvanced | undefined)?.anchorId;
  let className: string | undefined;
  if (anchor === undefined) {
    className = await newClassFor(session, target, site, api);
    if (className === undefined) return { refused: t("stylesheet.target.failed") };
  }
  // The element as it is once the name is found: the person may have changed it meanwhile.
  const now = selected(session);
  if (now === undefined || now.node.props.id !== target.node.props.id) {
    return { refused: t("stylesheet.target.none") };
  }
  const current = session.history.document.getState();
  const name = elementName(now.node, session.library, current.sharedSections);
  const selector = className === undefined ? `#${anchor}` : `.${className}`;
  const { css, at } = appended(stylesheetOf(current), `${selector} {\n  \n}`);
  session.edit("props", t("stylesheet.history.target", { element: name }), (draft) => {
    draft.code.css = css;
    if (className !== undefined) {
      now.write(draft, "advanced", (stored) => {
        const own = stored as NodeAdvanced | undefined;
        return { ...own, className: [...ownClasses(own), className].join(" ") };
      });
    }
  });
  session.codeWritten(stylesheetOf(current), css);
  // Inside the braces, on the empty line.
  return { caret: at + selector.length + " {\n  ".length };
}

/**
 * `html`, one item as the export writes it, as the classes on its own element, and the rest of it
 * with the spacing left out.
 */
function itemParts(html: string) {
  const plain = html.replace(/<!--[\s\S]*?-->/g, "");
  const tag = /<[a-zA-Z][^>]*>/.exec(plain)?.[0] ?? "";
  return {
    root: new Set(classesOfHtml(tag)),
    rest: plain.replace(tag, "").replace(/\s+/g, ""),
  };
}

/** Whether the item's colours can become a rule, or `stay` where something else is drawn by them. */
type ColoursMove = "move" | "stay";

/** `site` with Appearance's `fields` of `target` cleared. */
function clearedOf(site: SiteDoc, target: FieldTarget, fields: readonly string[]): SiteDoc {
  const without = structuredClone(site);
  for (const field of fields) target.write(without, field, () => undefined);
  return without;
}

/**
 * Whether the colours in Appearance's `fields` of `target` can become a rule (#2974). What it holds,
 * and a Header joined to it, may be drawn by them: a card keeps the page's text colour on its
 * Background, which no rule can tell it. So the item, where it is, and the Header are drawn without
 * them: if anything but the item's own element is another, they stay, together, as each decides what
 * the others do. So do they where its element gains a class: its kind's look has a Background or a
 * Text colour of its own, which would come back and win over the rule. Only this page's Header is
 * looked at: a shared section that comes first on another page can change the Header joined to it
 * there.
 */
async function coloursMove(
  target: FieldTarget,
  fields: readonly string[],
  site: SiteDoc,
  draw: (site: SiteDoc, nodeId: string) => Promise<string | undefined>,
): Promise<ColoursMove | undefined> {
  const without = clearedOf(site, target, fields);
  const headers = site.layout.header.map((node) => node.props.id).filter((id) => id !== target.id);
  const drawnIn = (each: SiteDoc) =>
    Promise.all([target.id, ...headers].map((id) => draw(each, id)));
  const [[before, ...bars], [after, ...barsAfter]] = await Promise.all([
    drawnIn(site),
    drawnIn(without),
  ]);
  if (before === undefined || after === undefined) return undefined;
  const [now, then] = [itemParts(before), itemParts(after)];
  if (now.rest !== then.rest || bars.some((bar, at) => bar !== barsAfter[at])) return "stay";
  if ([...then.root].some((name) => !now.root.has(name))) return "stay";
  return "move";
}

/**
 * What a rule has in place of class `name` (#3017): the same, but for a text's colour on a
 * see-through Background, which is a name for the ground it's on now. Where the theme gives it the
 * colour it has anyway, the rule says that one: for an element's on a faint colour, the one of the
 * text around it, whatever that becomes. It's said, as the element's own style, or its Background
 * when it isn't hovered, may give it another. Where the text isn't the one around it (`around`: a
 * section has its frame's, a faint gradient may be over a Background with a text of its own), it's the
 * role, or the name where there's none.
 */
function movedClass(
  name: string,
  theme: SiteDoc["theme"],
  palette: "colors" | "inverse",
  evens: readonly boolean[],
  around: { readonly rest: boolean; readonly hovered: boolean },
): string {
  const drawn = textNameIn(name);
  if (drawn === undefined) return name;
  const { before, name: text } = drawn;
  // The name says the right colour in each place of a shared section; a role only where it's one.
  const [has, ...others] = new Set(evens.map((even) => textItHas(theme, text, palette, even)));
  if (has === undefined || others.length > 0) return name;
  if (has !== "around") return `${before}text-${has}!`;
  if (/(^|:)hover:$/.test(before) ? around.hovered : around.rest) return `${before}text-inherit!`;
  const from = parseTextOn(text)?.from;
  return from === undefined ? name : `${before}text-${from}!`;
}

/** What *Move this look to CSS* did. */
export type Moved =
  | {
      readonly caret: number;
      readonly moved: number;
      /** How many style a part inside the element, and so stayed. */
      readonly kept: number;
      /** Its text colour and background stayed, as a rule can't replace them ({@link coloursMove}). */
      readonly keptColours: boolean;
    }
  | { readonly refused: string };

/**
 * *Move this look to CSS* (CT-8): the selected element's own Appearance settings (not its kind's
 * look in the theme) become a rule in the stylesheet, under a class of its own added to it, and are
 * cleared, in one undo step: the reverse of setting them in Style. The rule is each setting's
 * classes as the export compiles them, and any other class its element has only while they're set,
 * in the theme's variables, so it still follows the theme. A
 * setting that styles a part inside the element (a section's title) stays, as a rule for the
 * element itself would style something else; how many did is returned with how many moved. So do its
 * text colour and background, together, where a rule would change the page ({@link coloursMove}).
 */
export async function moveLookToCss(session: StylesheetSession, api: ItemCssApi): Promise<Moved> {
  const target = selected(session);
  if (target === undefined) return { refused: t("stylesheet.target.none") };
  const { pageId } = session.ui.getState();
  const site = session.history.document.getState();
  const { nodes, evens } = placed(session, site, pageId, target);
  const facts = placeFacts(session, site.theme);
  const all = itemClassGroups(nodes, {
    ...facts,
    // Its own settings are what moves, not its kind's look.
    valuesOf: (node) => (node === nodes.at(-1) ? node.props : facts.valuesOf(node)),
  });
  if (all.length === 0) return { refused: refusal("stylesheet.move.nothing") };
  /** An item as the export of `drawn` writes it, or undefined when it can't be drawn. */
  const draw = async (drawn: SiteDoc, nodeId: string) => {
    const answer = await api.itemHtml({
      snapshot: siteToSnapshot(drawn, new Map()),
      // Or one of the site's own components with a picture is left out (#2163).
      sizes: imageSizes(drawn),
      pageId,
      nodeId,
    });
    return answer.status === "failed" ? undefined : (answer.html ?? undefined);
  };
  const html = await draw(site, target.id);
  if (html === undefined || html === "") return { refused: t("stylesheet.move.failed") };
  const { root, rest } = itemParts(html);
  const groups = groupsDrawn(all, html);
  // Nor does an Align that something inside goes by: a List's tags, once they wrap (#1574).
  const unaligned = groups.some((group) => group.field === "lookAlign")
    ? await draw(clearedOf(site, target, ["lookAlign"]), target.id)
    : html;
  if (unaligned === undefined) return { refused: t("stylesheet.move.failed") };
  const alignStays = itemParts(unaligned).rest !== rest;
  const onElement = groups.filter(
    (group) =>
      classNames(group.classes).every((name) => root.has(name)) &&
      !(alignStays && group.field === "lookAlign"),
  );
  const colours = onElement.filter((group) => TEXT_GROUND_FIELDS.has(group.field));
  const fields = colours.map((group) => group.field);
  const move = colours.length === 0 ? "move" : await coloursMove(target, fields, site, draw);
  if (move === undefined) return { refused: t("stylesheet.move.failed") };
  const keptColours = move === "stay";
  const movable = keptColours ? onElement.filter((group) => !colours.includes(group)) : onElement;
  if (movable.length === 0) {
    return {
      refused: keptColours
        ? refusal("stylesheet.move.keptColours")
        : refusal("stylesheet.move.inside"),
    };
  }
  // What else its element has only while these are set moves with them: the text's colour on its
  // Background, the corners its picture gives a shadow (#1571).
  const moving = movable.map((group) => group.field);
  const bare = await draw(clearedOf(site, target, moving), target.id);
  if (bare === undefined) return { refused: t("stylesheet.move.failed") };
  const left = itemParts(bare).root;
  const lost = [...root].filter((name) => !left.has(name));
  const { palette } = textDownTo(nodes, facts);
  const component = facts.componentOf(target.node.type);
  const isSection = component?.place === "section";
  const values = { ...component?.defaults, ...facts.valuesOf(target.node) };
  const around = { rest: !isSection && takesTextAround(values), hovered: !isSection };
  const classes = [
    ...new Set(
      [...movable.flatMap((group) => classNames(group.classes)), ...lost].map((name) =>
        movedClass(name, site.theme, palette, evens, around),
      ),
    ),
  ];
  const compiled = await api.classCss(site.theme, classes);
  if (compiled.status === "failed") return { refused: t("stylesheet.move.failed") };
  const className = await newClassFor(session, target, site, api);
  if (className === undefined) return { refused: t("stylesheet.move.failed") };

  // Each class's rule, under the element's own class instead, on the element as it is now.
  const now = session.history.document.getState();
  const current = selected(session);
  if (current === undefined || current.node.props.id !== target.node.props.id) {
    return { refused: t("stylesheet.target.none") };
  }
  const advanced = current.node.props.advanced as NodeAdvanced | undefined;
  const rules = classes.flatMap((name, index) => {
    const css = compiled.css[index];
    if (css === null || css === undefined || css.trim() === "") return [];
    return [
      css
        .trim()
        .split(`.${CSS.escape(name)}`)
        .join(`.${className}`),
    ];
  });
  const { css, at } = appended(stylesheetOf(now), rules.join("\n"));
  const name = elementName(current.node, session.library, now.sharedSections);
  session.edit("props", t("stylesheet.history.move", { element: name }), (draft) => {
    draft.code.css = css;
    for (const group of movable) current.write(draft, group.field, () => undefined);
    current.write(draft, "advanced", () => ({
      ...advanced,
      className: [...ownClasses(advanced), className].join(" "),
    }));
  });
  session.codeWritten(stylesheetOf(now), css);
  return { caret: at, moved: movable.length, kept: groups.length - onElement.length, keptColours };
}
