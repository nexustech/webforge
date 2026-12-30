import type { ReactNode } from "react";
import type * as contract from "./contract.js";

// What the check of a component (C8, #2166) notices as it draws: a name its code uses that isn't
// there, which JavaScript says nothing of. Only the check's own view watches, never the canvas's.

/** A name the code uses that isn't there. */
export type Missing =
  /** A field of the component's, or of an item of its list `field`. */
  | { readonly what: "field"; readonly name: string; readonly field?: string }
  /** Something `helper` was given that it doesn't take, or needs and wasn't given. */
  | { readonly what: "option" | "needed"; readonly name: string; readonly helper: string };

/** Told of each name that isn't there, as often as it's used. */
export type Note = (missing: Missing) => void;

/** The names React and JavaScript ask any object for, whatever the component's code does. */
const ASKED_OF_ANYTHING = /^(?:\$\$|@@|then$|toJSON$)/;

/** `values`, or an item of the list `field`, noting each name read from it that it hasn't got. */
export function watchedValues<T extends object>(values: T, note: Note, field?: string): T {
  return new Proxy(values, {
    get: (target, name, receiver) => {
      if (typeof name === "string" && !(name in target) && !ASKED_OF_ANYTHING.test(name)) {
        note({ what: "field", name, ...(field === undefined ? {} : { field }) });
      }
      return Reflect.get(target, name, receiver);
    },
  });
}

/** `values` as {@link watchedValues}, with each item of its lists the same. */
export const watchedAll = (values: Readonly<Record<string, unknown>>, note: Note) =>
  watchedValues(
    Object.fromEntries(
      Object.entries(values).map(([name, value]) => [
        name,
        Array.isArray(value) ? value.map((item: object) => watchedValues(item, note, name)) : value,
      ]),
    ),
    note,
  );

/** The parts a component draws with: all the contract offers but what defines one. */
type Helpers = Omit<typeof contract, "defineCustomComponent">;

/** Each helper's options, and whether it needs it: its types hold this to all of them. */
const OPTIONS: {
  readonly [Name in keyof Helpers]: Readonly<
    Record<keyof Parameters<Helpers[Name]>[0], "needs" | "may">
  >;
} = {
  RichText: { value: "needs" },
  Picture: { value: "needs", className: "may", sizes: "may", enlarge: "may" },
  Link: { value: "needs", className: "may", children: "may" },
  Carousel: {
    label: "needs",
    className: "may",
    dots: "may",
    change: "may",
    autoplay: "may",
    controls: "may",
    children: "may",
  },
  Slide: { className: "may", children: "may" },
  CarouselButton: { goes: "needs", className: "may", children: "may" },
  Tabs: { className: "may", children: "may" },
  Tab: { label: "needs", className: "may", children: "may" },
};

/** `offered`, all a component can import, with each helper noting what it's wrongly given. */
export function watchedHelpers<Offered extends typeof contract>(
  offered: Offered,
  note: Note,
): Offered {
  const watched = Object.entries(OPTIONS).map(([helper, options]) => {
    const draw = offered[helper as keyof Helpers] as (props: object) => ReactNode;
    const Watched = (props: Readonly<Record<string, unknown>>) => {
      for (const [name, given] of Object.entries(props)) {
        if (given !== undefined && !Object.hasOwn(options, name)) {
          note({ what: "option", name, helper });
        }
      }
      for (const [name, need] of Object.entries(options)) {
        if (need === "needs" && !(name in props)) note({ what: "needed", name, helper });
      }
      return draw(props);
    };
    return [helper, Watched] as const;
  });
  return { ...offered, ...Object.fromEntries(watched) };
}
