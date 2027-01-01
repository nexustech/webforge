import {
  type ComponentType,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

/** What to do to the HTML element at a root. */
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
export function passesThrough(type: unknown): boolean {
  if (type === Fragment) return true;
  const kind = (type as { readonly $$typeof?: unknown } | null)?.$$typeof;
  return kind === Symbol.for("react.context") || kind === Symbol.for("react.provider");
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
  if (!isValidElement(output)) return output;
  const { type } = output;
  if (typeof type === "string") return change(output);
  if (passesThrough(type)) {
    const { children } = output.props as { readonly children?: ReactNode };
    return isValidElement(children) ? cloneElement(output, {}, onRoot(children, change)) : output;
  }
  if (!isDrawing(type)) return output;
  const Root = rootedOf(type);
  return <Root key={output.key} props={output.props} change={change} />;
}
