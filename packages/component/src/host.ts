import { type ComponentType, createElement, type ReactElement } from "react";
import { definitionOf } from "./definition.js";
import { richTextOf } from "./rich-text.js";

// How the hidden view (ADR 0028 point 2) reads a component: `@webforge/component/host`. Only the
// view loads it, and never gives it to a component. It must be the same copy of this package that
// components `require`, as what they define is kept in memory here.

/** Values by name. */
type Named = Readonly<Record<string, unknown>>;

/** A component read from its module's default export. */
type ReadComponent = {
  /**
   * What it says of itself: all of its definition but `render`, as someone else's code wrote it, so
   * main checks it (`definedDescriptorSchema`) before anything is kept.
   */
  readonly descriptor: Named;
  /**
   * Draws it with `values`. It takes for granted that main took the descriptor, and that they're
   * its fields' own, one for each, that each field allows, with rich text cleaned: main makes them
   * so before they're sent. All it does to them is give rich text the form `<RichText>` shows.
   * `render` is called as a React component, so hooks work.
   */
  readonly draw: (values: Named) => ReactElement;
};

const isNamed = (value: unknown): value is Named => typeof value === "object" && value !== null;

/**
 * The component `exported`, a module's default export, is; or undefined for anything
 * `defineCustomComponent` didn't return, and for one with nothing to draw it.
 */
export function readComponent(exported: unknown): ReadComponent | undefined {
  const definition = definitionOf(exported);
  if (!isNamed(definition)) return undefined;
  const { render, ...descriptor } = definition;
  if (typeof render !== "function") return undefined;
  // Read only as it's drawn, once main has checked it.
  const fields = descriptor.fields as Readonly<Record<string, { readonly kind: string }>>;
  return {
    descriptor,
    draw: (values) =>
      createElement(
        render as ComponentType<Named>,
        Object.fromEntries(
          Object.entries(values).map(([name, value]) => [
            name,
            typeof value === "string" && fields[name]?.kind === "richtext"
              ? richTextOf(value)
              : value,
          ]),
        ),
      ),
  };
}
