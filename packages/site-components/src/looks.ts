import {
  type Breakpoint,
  isResponsiveValue,
  type NodeDoc,
  resolveResponsive,
  type TextStyle,
  valuesWithLook,
} from "@webforge/model";
import type { ComponentLibrary } from "./component-def.js";
import type { RenderContext } from "./schema.js";

/**
 * The text styles `node`'s text is set in, one for each device its values differ on (a size set per
 * device, F-ED-4), else just one; none for a component that declares none. A value it doesn't set
 * is its kind's look in the theme's `looks` (3.12), else its default.
 */
export function textStylesOf(
  node: NodeDoc,
  library: ComponentLibrary,
  looks?: RenderContext["looks"],
): TextStyle[] {
  const def = library.components[node.type];
  if (def?.textStyle === undefined) return [];
  const values: Readonly<Record<string, unknown>> = {
    ...def.defaults,
    ...withLook(node.props, node.type, looks),
  };
  const responsive = Object.values(values).some((value) => isResponsiveValue(value));
  const devices: readonly Breakpoint[] = responsive ? ["desktop", "tablet", "mobile"] : ["desktop"];
  const styles = devices.map((device) =>
    def.textStyle?.(
      Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, resolveResponsive(value, device)]),
      ),
    ),
  );
  return [...new Set(styles.filter((style) => style !== undefined))];
}

/**
 * `values`, an element of kind `type`'s own, over the theme's look for its kind (3.12, CT-1): each
 * field it doesn't set itself takes the look's value; one it sets, even to the theme's (`default`),
 * keeps it. The same values on the canvas and in the export, so both draw an item alike.
 */
export function withLook<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  type: string,
  looks: RenderContext["looks"],
): Values {
  return valuesWithLook(values, looks?.[type]);
}
