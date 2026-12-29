import type { FieldRenderer } from "@webforge/editor-ui";
import {
  eachNode,
  type NodeDoc,
  type PageId,
  type SiteDoc,
  type ThemeTokens,
} from "@webforge/model";
import { type HardToRead, hardToRead, worstOf } from "@webforge/site-check";
import {
  choosesColour,
  colourUseOf,
  followsGround,
  type TextThere,
  textDownTo,
  withLook,
} from "@webforge/site-components";
import type { EditorSession } from "../../editor/editor-session.js";
import { fieldTarget } from "../../editor/field-target.js";
import { placed, placeFacts } from "../../editor/where-placed.js";
import type { FieldRendererContext } from "../field-context.js";
import { colourFieldRenderer } from "./ColourField.js";

/**
 * The text of the last of `nodes`, which run from a section down to an element, and what it's on in
 * `theme` (#3026): for a colour field of it, so without the text colours of its own. `even` says
 * whether the first is an even section of its page. Theme Studio's colour fields ask it of the
 * kind they preview.
 */
export const textThereIn = (
  session: Pick<EditorSession, "catalogue">,
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  even = false,
): TextThere =>
  textDownTo(nodes, {
    ...placeFacts(session, theme),
    valuesOf: (node) => {
      const values = withLook(node.props, node.type, theme.looks);
      return node === nodes.at(-1) ? { ...values, lookColor: undefined, color: undefined } : values;
    },
    even,
  });

/**
 * What's hard to read on a computer by a colour of the last of `nodes`, which run from a section down
 * to it, by that colour's field (#2980): its own text, or a text in it.
 */
function hardTextsIn(
  session: Pick<EditorSession, "catalogue">,
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  evens: readonly boolean[],
): ReadonlyMap<string, HardToRead> {
  const target = nodes.at(-1);
  if (target === undefined) return new Map();
  const facts = placeFacts(session, theme);
  // Only a colour of its own is answered with, so without one nothing in it is gone through.
  const own = { ...facts.componentOf(target.type)?.defaults, ...facts.valuesOf(target) };
  if (!choosesColour(own)) return new Map();
  const above = nodes.slice(0, -1);
  const found = [...eachNode([target])].flatMap(({ node, ancestors }) => {
    if ([...ancestors, node].some(({ props }) => props.hidden === true)) return [];
    // A Heading's own Colour field measures its text where it is, whichever it's in. An Icon's says
    // nothing while it follows its Background (#3009).
    const component = session.catalogue()[node.type];
    const says =
      node === target && component?.fields.color !== undefined && !followsGround(component, own);
    return evens.flatMap((even) =>
      hardToRead(theme, [...above, ...ancestors, node], { ...facts, even }).filter(
        (each) => each.node === target && !(says && each.how === "behind"),
      ),
    );
  });
  return new Map(worstOf(found).map((each) => [each.field, each]));
}

/** What the selected element's text is on, in each of its places, and what's hard to read by it. */
function answersIn(
  session: Pick<EditorSession, "catalogue" | "library">,
  site: SiteDoc,
  pageId: PageId,
  nodeId: string | null,
) {
  const target = fieldTarget(site, session.library, pageId, nodeId);
  const { nodes, evens } =
    target === undefined
      ? { nodes: [], evens: [false] as const }
      : placed(session, site, pageId, target);
  const [first, ...others] = evens;
  const thereIf = (even: boolean) => textThereIn(session, site.theme, nodes, even);
  const there: readonly [TextThere, ...TextThere[]] = [thereIf(first), ...others.map(thereIf)];
  return { there, hard: hardTextsIn(session, site.theme, nodes, evens) };
}

/**
 * The Edit panel's colour fields (1.37, UX-25): the theme's own colours and a contrast warning, for
 * what each colours on the selected element, wherever it is (the page, the shared Header or Footer, a
 * linked copy), as the Edit panel finds it; *Style this ‹kind›…*'s too (3.13a).
 */
export const colourField = ({
  session,
  toOwn,
}: Pick<FieldRendererContext, "session" | "toOwn">): FieldRenderer<"color"> => {
  /** The last answers, which each of an element's colour fields asks for at every change. */
  let known:
    | { readonly of: readonly unknown[]; readonly answers: ReturnType<typeof answersIn> }
    | undefined;
  const answers = () => {
    const { pageId, nodeId } = session.ui.getState();
    const site = session.history.document.getState();
    const of = [site, pageId, nodeId, session.catalogue()];
    if (known?.of.every((each, at) => each === of[at]) !== true) {
      known = { of, answers: answersIn(session, site, pageId, nodeId) };
    }
    return known.answers;
  };
  return colourFieldRenderer({
    session,
    toOwn,
    // What this field colours on the selected element, as Site Check asks it (#2945), with its
    // kind's look (3.12): a look's size sets the large-text threshold too.
    use: (name) => {
      const { pageId, nodeId } = session.ui.getState();
      const site = session.history.document.getState();
      const target = fieldTarget(site, session.library, pageId, nodeId);
      if (target === undefined) return colourUseOf(undefined, name, {});
      const { type, props } = target.node;
      return colourUseOf(session.catalogue()[type], name, withLook(props, type, site.theme.looks));
    },
    there: () => answers().there,
    hardText: (name) => answers().hard.get(name),
  });
};
