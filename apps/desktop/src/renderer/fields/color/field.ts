import type { FieldRenderer } from "@webforge/editor-ui";
import type { ElementPlace, NodeDoc, PageId, ThemeTokens } from "@webforge/model";
import {
  colourUseOf,
  drawsPictureBehind,
  inheritedTextColour,
  ownSurfaceOf,
  withLook,
} from "@webforge/site-components";
import { nodesDownTo, surfaceAt, surfaceOf } from "@webforge/themes";
import type { EditorSession } from "../../editor/editor-session.js";
import { type FieldTarget, fieldTarget } from "../../editor/field-target.js";
import type { FieldRendererContext } from "../field-context.js";
import { colourFieldRenderer } from "./ColourField.js";

/**
 * What the session's components say of what an element draws on, for `surfaceAt` and `surfaceUnder`
 * in `theme` (#670, #1641): a picture behind its content, which nothing is measured on, and a
 * surface of its own. Theme Studio's colour fields ask it of the kind they preview.
 */
export const surfaceReads = (
  session: Pick<EditorSession, "library" | "catalogue">,
  theme: ThemeTokens,
) => {
  const facts = {
    componentOf: (type: string) => session.catalogue()[type],
    valuesOf: (node: NodeDoc) => withLook(node.props, node.type, theme.looks),
  };
  return [
    (node: NodeDoc, values: Readonly<Record<string, unknown>>) => {
      const def = session.library.components[node.type];
      return def !== undefined && drawsPictureBehind(def, values);
    },
    (node: NodeDoc, parent: NodeDoc | undefined) => ownSurfaceOf(facts, node, parent),
  ] as const;
};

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
    surface: () => {
      const { pageId, nodeId } = session.ui.getState();
      const site = session.history.document.getState();
      const target = fieldTarget(site, session.library, pageId, nodeId);
      if (target === undefined) return surfaceOf(site.theme, []);
      return surfaceAt(
        site,
        placeOf(target, pageId),
        target.node.props.id,
        ...surfaceReads(session, site.theme),
      );
    },
    // What *Text* draws in there: on a Background, the colour that goes with it (#2974).
    textThere: () => {
      const { pageId, nodeId } = session.ui.getState();
      const site = session.history.document.getState();
      const target = fieldTarget(site, session.library, pageId, nodeId);
      if (target === undefined) return "base-content";
      const nodes = nodesDownTo(site, placeOf(target, pageId), target.node.props.id);
      return inheritedTextColour(
        nodes.map((node) => withLook(node.props, node.type, site.theme.looks)),
      );
    },
  });
