import { refusal, t } from "@webforge/i18n";
import { anchorFrom, type NodeAdvanced, type SiteDoc, siteToSnapshot } from "@webforge/model";
import { itemClassGroups } from "@webforge/site-components";
import type { EditorSession } from "../editor/editor-session.js";
import { type FieldTarget, fieldTarget } from "../editor/field-target.js";
import { classNames, groupsDrawn, type ItemCssApi } from "../editor/item-css.js";
import { elementName } from "../editor/labels.js";
import { classesOfHtml, siteSelectors } from "../editor/site-css.js";

/** Typing in the stylesheet merges into one undo step until a pause (CT-8). */
const TYPING_KEY = "site-css";

/** The session's parts the stylesheet's actions use. */
export type StylesheetSession = Pick<
  EditorSession,
  "history" | "ui" | "library" | "edit" | "codeWritten"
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

/** The classes of the first element in `html`: the item's own element, as the export writes it. */
function rootClasses(html: string): Set<string> {
  const tag = /<[a-zA-Z][^>]*>/.exec(html.replace(/<!--[\s\S]*?-->/g, ""))?.[0] ?? "";
  return new Set(classesOfHtml(tag));
}

/**
 * Whether a Background's `classes` give the text on it another colour than the page's (#2974), which
 * the cards, form fields and tabs inside are told of, so each keeps one that can be read.
 */
const tellsInside = (classes: string): boolean =>
  classNames(classes).some((name) => /(?:^|:)text-(?!base-)[a-z]+-content!$/.test(name));

/** Whether something in the element in `html` draws in a text colour it was told of. */
const isTold = (html: string): boolean =>
  classesOfHtml(html).some((name) =>
    /(?:^|:)(?:text-(?:base-content|inherit)|\[--btn-rest-fg:currentColor\])$/.test(name),
  );

/** What *Move this look to CSS* did. */
export type Moved =
  | { readonly caret: number; readonly moved: number; readonly kept: number }
  | { readonly refused: string };

/**
 * *Move this look to CSS* (CT-8): the selected element's own Appearance settings (not its kind's
 * look in the theme) become a rule in the stylesheet, under a class of its own added to it, and are
 * cleared, in one undo step: the reverse of setting them in Style. The rule is each setting's
 * classes as the export compiles them, in the theme's variables, so it still follows the theme. A
 * setting that styles a part inside the element (a section's title) stays, as a rule for the
 * element itself would style something else; how many did is returned with how many moved.
 */
export async function moveLookToCss(session: StylesheetSession, api: ItemCssApi): Promise<Moved> {
  const target = selected(session);
  if (target === undefined) return { refused: t("stylesheet.target.none") };
  const { pageId } = session.ui.getState();
  const site = session.history.document.getState();
  const all = itemClassGroups(target.node.props);
  if (all.length === 0) return { refused: refusal("stylesheet.move.nothing") };
  const answer = await api.itemHtml({
    snapshot: siteToSnapshot(site, new Map()),
    sizes: {},
    pageId,
    nodeId: target.id,
  });
  if (answer.status === "failed" || answer.html === null || answer.html === "") {
    return { refused: t("stylesheet.move.failed") };
  }
  const onElement = rootClasses(answer.html);
  const groups = groupsDrawn(all, new Set(classesOfHtml(answer.html)));
  const told = isTold(answer.html);
  const movable = groups.filter(
    (group) =>
      classNames(group.classes).every((name) => onElement.has(name)) &&
      // Its Background also tells what's inside which text colour to keep, as a rule can't.
      !(told && tellsInside(group.classes)),
  );
  if (movable.length === 0) return { refused: refusal("stylesheet.move.inside") };
  const classes = [...new Set(movable.flatMap((group) => classNames(group.classes)))];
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
  return { caret: at, moved: movable.length, kept: groups.length - movable.length };
}
