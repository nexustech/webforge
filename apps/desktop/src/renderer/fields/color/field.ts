import type { FieldRenderer } from "@webforge/editor-ui";
import {
  type Breakpoint,
  eachNode,
  type NodeDoc,
  type PageId,
  type Responsive,
  resolveResponsive,
  type SiteDoc,
  type ThemeTokens,
} from "@webforge/model";
import {
  type HardToRead,
  hardToRead,
  measuredOnce,
  ownColourHard,
  placesBehind,
  type Said,
  saidOn,
} from "@webforge/site-check";
import {
  choosesColour,
  colourUseOf,
  followsGround,
  otherDevices,
  type TextThere,
  textDownTo,
  withLook,
} from "@webforge/site-components";
import type { EditorSession } from "../../editor/editor-session.js";
import { fieldTarget } from "../../editor/field-target.js";
import { breakpointOf } from "../../editor/responsive-value.js";
import { placed, placeFacts } from "../../editor/where-placed.js";
import type { FieldRendererContext } from "../field-context.js";
import { colourFieldRenderer } from "./ColourField.js";

/**
 * The text of the last of `nodes`, which run from a section down to an element, and what it's on in
 * `theme` (#3026): for a colour field of it, so without the text colours of its own. `even` says
 * whether the first is an even section of its page. Theme Studio's colour fields ask it of the
 * kind they preview. On `device`, a computer while not given.
 */
export const textThereIn = (
  session: Pick<EditorSession, "catalogue">,
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  even = false,
  device: Breakpoint = "desktop",
): TextThere =>
  textDownTo(
    nodes,
    {
      ...placeFacts(session, theme),
      valuesOf: (node) => {
        const values = withLook(node.props, node.type, theme.looks);
        return node === nodes.at(-1)
          ? { ...values, lookColor: undefined, color: undefined }
          : values;
      },
      even,
    },
    device,
  );

const DEVICES = ["desktop", "tablet", "mobile"] as const satisfies readonly Breakpoint[];

/**
 * What's hard to read by a colour of the last of `nodes`, which run from a section down to it, by that
 * colour's field (#2980), with the site shown on `viewed`: its own text, or a text in it; and what its own
 * colours are themselves hard to read in on another device (#3031).
 */
function hardTextsIn(
  session: Pick<EditorSession, "catalogue">,
  theme: ThemeTokens,
  nodes: readonly NodeDoc[],
  evens: Evens,
  viewed: Breakpoint,
): ReadonlyMap<string, Said> {
  const target = nodes.at(-1);
  if (target === undefined) return new Map();
  const facts = placeFacts(session, theme);
  const valuesIn = (node: NodeDoc) => ({
    ...facts.componentOf(node.type)?.defaults,
    ...facts.valuesOf(node),
  });
  /** `find`'s on each device: a computer's for one where every colour of `held` is the same. */
  const onDevices = (
    held: readonly NodeDoc[],
    find: (device: Breakpoint) => readonly HardToRead[],
  ): readonly HardToRead[] => {
    const others = new Set(held.flatMap((node) => otherDevices(valuesIn(node))));
    const onComputers = find("desktop");
    return DEVICES.flatMap((device) =>
      others.has(device) ? find(device) : onComputers.map((each) => ({ ...each, device })),
    );
  };
  const own = valuesIn(target);
  const component = session.catalogue()[target.type];
  const look = facts.valuesOf(target);
  const coloured = Object.entries(component?.fields ?? {}).flatMap(([field, { kind }]) => {
    const use = kind === "color" ? colourUseOf(component, field, look) : undefined;
    return use === undefined || look[field] === undefined ? [] : [{ field, use }];
  });
  const byItself = onDevices(nodes, (device) => {
    if (coloured.length === 0) return [];
    const behind = placesBehind(theme, nodes, facts, evens, device);
    if (behind === undefined) return [];
    return coloured.flatMap(({ field, use }) => {
      const ref = resolveResponsive(look[field] as Responsive<unknown>, device);
      if (typeof ref !== "string") return [];
      return ownColourHard(theme, { node: target, field }, use, ref, behind, device) ?? [];
    });
  });
  // Only a colour of its own is answered with, so without one nothing in it is gone through.
  if (!choosesColour(own)) return saidOn(viewed, byItself);
  const above = nodes.slice(0, -1);
  const measured = measuredOnce(theme);
  const found = [...eachNode([target])].flatMap(({ node, ancestors }) => {
    if ([...ancestors, node].some(({ props }) => props.hidden === true)) return [];
    const held = [...above, ...ancestors, node];
    const hard = onDevices(held, (device) =>
      evens.flatMap((even) =>
        hardToRead(theme, held, { ...facts, even }, measured, device).filter(
          (each) => each.node === target,
        ),
      ),
    );
    // A Heading's own Colour field measures its text where it is, whichever it's in. An Icon's says
    // nothing while it follows its Background (#3009).
    const says =
      node === target &&
      component?.fields.color !== undefined &&
      !followsGround(component, own) &&
      hard.some(({ how, device }) => how === "behind" && device === viewed);
    return says ? hard.filter(({ how }) => how !== "behind") : hard;
  });
  return saidOn(viewed, [...byItself, ...found]);
}

/** Whether the theme stripes what an element is in, in each of its places. */
type Evens = ReturnType<typeof placed>["evens"];

/** What the selected element's text is on, in each of its places, and what's hard to read by it. */
function answersIn(
  session: Pick<EditorSession, "catalogue" | "library">,
  site: SiteDoc,
  pageId: PageId,
  nodeId: string | null,
  viewed: Breakpoint,
) {
  const target = fieldTarget(site, session.library, pageId, nodeId);
  const { nodes, evens } =
    target === undefined
      ? { nodes: [], evens: [false] as const }
      : placed(session, site, pageId, target);
  const [first, ...others] = evens;
  const thereIf = (even: boolean) => textThereIn(session, site.theme, nodes, even, viewed);
  const there: readonly [TextThere, ...TextThere[]] = [thereIf(first), ...others.map(thereIf)];
  return { there, hard: hardTextsIn(session, site.theme, nodes, evens, viewed) };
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
    const { pageId, nodeId, viewport } = session.ui.getState();
    const viewed = breakpointOf(viewport);
    const site = session.history.document.getState();
    const of = [site, pageId, nodeId, session.catalogue(), viewed];
    if (known?.of.every((each, at) => each === of[at]) !== true) {
      known = { of, answers: answersIn(session, site, pageId, nodeId, viewed) };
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
