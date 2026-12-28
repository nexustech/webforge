import type { FieldRenderer } from "@webforge/editor-ui";
import {
  type ElementPlace,
  type NodeDoc,
  nodesDownTo,
  type PageId,
  pageElements,
  type ThemeTokens,
} from "@webforge/model";
import {
  colourUseOf,
  isEvenSection,
  type TextThere,
  textDownTo,
  withLook,
} from "@webforge/site-components";
import { isStriped } from "@webforge/themes";
import type { EditorSession } from "../../editor/editor-session.js";
import { type FieldTarget, fieldTarget } from "../../editor/field-target.js";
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
    componentOf: (type) => session.catalogue()[type],
    valuesOf: (node) => {
      const values = withLook(node.props, node.type, theme.looks);
      return node === nodes.at(-1) ? { ...values, lookColor: undefined, color: undefined } : values;
    },
    even,
  });

/**
 * Where `target` is kept: the Header or Footer, a shared section, a Blog's design, or the page shown
 * (#670).
 */
const placeOf = (target: FieldTarget, pageId: PageId): ElementPlace =>
  target.region ?? target.inCopy?.shared.id ?? target.design?.collection ?? pageId;

/**
 * The Edit panel's colour fields (1.37, UX-25): the theme's own colours and a contrast warning, for
 * what each colours on the selected element, wherever it is (the page, the shared Header or Footer, a
 * linked copy), as the Edit panel finds it; *Style this ‹kind›…*'s too (3.13a).
 */
export const colourField = ({
  session,
  toOwn,
}: Pick<FieldRendererContext, "session" | "toOwn">): FieldRenderer<"color"> =>
  colourFieldRenderer({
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
    there: () => {
      const { pageId, nodeId } = session.ui.getState();
      const site = session.history.document.getState();
      const target = fieldTarget(site, session.library, pageId, nodeId);
      if (target === undefined) return textThereIn(session, site.theme, []);
      const nodes = nodesDownTo(site, placeOf(target, pageId), target.node.props.id);
      const even =
        isStriped(site.theme) &&
        isEvenSection(nodes[0], pageElements(site, pageId), session.catalogue());
      return textThereIn(session, site.theme, nodes, even);
    },
  });
