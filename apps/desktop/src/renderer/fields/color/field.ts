import type { FieldRenderer } from "@webforge/editor-ui";
import type { NodeDoc } from "@webforge/model";
import { colourUseOf, drawsPictureBehind, ownSurfaceOf, withLook } from "@webforge/site-components";
import { surfaceAt, surfaceOf } from "@webforge/themes";
import { fieldTarget } from "../../editor/field-target.js";
import type { FieldRendererContext } from "../field-context.js";
import { colourFieldRenderer } from "./ColourField.js";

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
      return colourUseOf(session.catalogue()[type], name, {
        ...target.component.defaults,
        ...withLook(props, type, site.theme.looks),
      });
    },
    // Where the element is kept: the Header or Footer, a shared section, or the page (#670).
    surface: () => {
      const { pageId, nodeId } = session.ui.getState();
      const site = session.history.document.getState();
      const target = fieldTarget(site, session.library, pageId, nodeId);
      if (target === undefined) return surfaceOf(site.theme, []);
      const on = target.region ?? target.inCopy?.shared.id ?? pageId;
      // A picture behind the content, as its component draws one: nothing is measured on it.
      const facts = {
        componentOf: (type: string) => session.catalogue()[type],
        valuesOf: (node: NodeDoc) => withLook(node.props, node.type, site.theme.looks),
      };
      return surfaceAt(
        site,
        on,
        target.node.props.id,
        (node, values) => {
          const def = session.library.components[node.type];
          return def !== undefined && drawsPictureBehind(def, values);
        },
        // Nor on its parent's colour, where it draws itself on one of its own (#1641).
        (node, parent) => ownSurfaceOf(facts, node, parent),
      );
    },
  });
