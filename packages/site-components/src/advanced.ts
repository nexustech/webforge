import { storedAdvancedSchema } from "@webforge/model";
import { cloneElement, type ReactNode } from "react";
import { hasElementRoot } from "./column-form.js";

/** Attribute names React expects in camel case; the others pass as they are. */
const REACT_ATTRIBUTE_NAMES: Readonly<Record<string, string>> = { tabindex: "tabIndex" };

/**
 * A component's output with the node's Advanced-mode options (F-ED-11) on its root element: the
 * extra classes after its own, the attributes, and the anchor as its `id`. The options are checked
 * again here, so nothing outside the allow-list reaches a page whatever the document holds. An
 * attribute the component wrote itself stays its own (#650): its scripts read some of them, such as
 * a Carousel's `data-interval`. Output whose root isn't an HTML element is left as it is.
 */
export function withAdvanced(output: ReactNode, advanced: unknown): ReactNode {
  if (advanced === undefined || !hasElementRoot(output)) {
    return output;
  }
  // As a file has them: an attribute only the export writes is left out (#650).
  const parsed = storedAdvancedSchema.safeParse(advanced);
  if (!parsed.success) {
    return output;
  }
  const { className, attributes = {}, anchorId } = parsed.data;
  const props = output.props as Readonly<Record<string, unknown>>;
  const own = props.className;
  return cloneElement(output, {
    ...Object.fromEntries(
      Object.entries(attributes)
        .map(([name, value]) => [REACT_ATTRIBUTE_NAMES[name] ?? name, value] as const)
        .filter(([name]) => props[name] === undefined),
    ),
    ...(anchorId === undefined || anchorId === "" ? {} : { id: anchorId }),
    ...(className === undefined || className === ""
      ? {}
      : { className: typeof own === "string" && own !== "" ? `${own} ${className}` : className }),
  } as Record<string, unknown>);
}
