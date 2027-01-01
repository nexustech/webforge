import {
  type ComponentType,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

/** What to do to the element found. */
type Change = (root: ReactElement) => ReactNode;

/** A component as React calls it, when it's a function: no class, `memo` or `lazy` one. */
type Drawing = (props: unknown) => ReactNode;

/** A {@link Drawing} drawn here, so that what it draws can be changed. */
type Rooted = ComponentType<{ readonly props: unknown; readonly change: Change }>;

/** Each component's {@link Rooted}, one for good: React keeps what it drew, and its state. */
const rootedByDrawing = new WeakMap<Drawing, Rooted>();

function rootedOf(drawing: Drawing): Rooted {
  const known = rootedByDrawing.get(drawing);
  if (known !== undefined) return known;
  // Called as React would call it, in a component of its own, so its hooks are that component's.
  const rooted: Rooted = ({ props, change }) => onRoot(drawing(props), change);
  rootedByDrawing.set(drawing, rooted);
  return rooted;
}

function isDrawing(type: unknown): type is Drawing {
  return (
    typeof type === "function" &&
    (type.prototype as { readonly isReactComponent?: unknown } | undefined)?.isReactComponent ===
      undefined
  );
}

/** Whether `type` only passes its one child through: a fragment, or a context's provider. */
function passesThrough(type: unknown): boolean {
  if (type === Fragment) return true;
  const kind = (type as { readonly $$typeof?: unknown } | null)?.$$typeof;
  return kind === Symbol.for("react.context") || kind === Symbol.for("react.provider");
}

/**
 * `output` with `change` made to the first element in it that isn't a fragment or a context's
 * provider, through those around one child. Output with no one element there is left as it is.
 */
export function throughWrappers(output: ReactNode, change: Change): ReactNode {
  if (!isValidElement(output)) return output;
  if (!passesThrough(output.type)) return change(output);
  const { children } = output.props as { readonly children?: ReactNode };
  return isValidElement(children)
    ? cloneElement(output, {}, throughWrappers(children, change))
    : output;
}

/**
 * A component's output with `change` made to the one HTML element at its root (#3202): through a
 * fragment or a context's provider around one child (a List's), and through a component of ours
 * (an FAQ item's), which is then drawn inside one of this file's. Code that sets something on a
 * component's root uses this, so no component has to pass it on itself. Output that has no one
 * element at its root (text, several elements, nothing) is left as it is; a test checks that every
 * kind in the catalogue has one.
 */
export function onRoot(output: ReactNode, change: Change): ReactNode {
  return throughWrappers(output, (element) => {
    const { type } = element;
    if (typeof type === "string") return change(element);
    if (!isDrawing(type)) return element;
    const Root = rootedOf(type);
    return <Root key={element.key} props={element.props} change={change} />;
  });
}
