import type { ReactNode } from "react";
import type * as contract from "./contract.js";

// What the check of a component (C8, #2166) notices as it draws: a name its code uses that isn't
// there, which JavaScript says nothing of. Only the check's own view watches, never the canvas's.

/** A name the code uses that isn't there. */
export type Missing =
  /** A field of the component's, or of an item of its list `of`. */
  | { readonly what: "field"; readonly name: string; readonly of?: string }
  /** Something the helper `of` was given that it doesn't take, or needs and wasn't given. */
  | { readonly what: "option" | "needed"; readonly name: string; readonly of: string };

/** Told of each name that isn't there, as often as it's used. */
export type Note = (missing: Missing) => void;

/** The names React and JavaScript ask any object for, whatever the component's code does. */
const ASKED_OF_ANYTHING = /^(?:\$\$|@@|then$|toJSON$)/;

/** `values`, or an item of the list `of`, noting each name read from it that it hasn't got. */
function watchedValues<T extends object>(values: T, note: Note, of?: string): T {
  return new Proxy(values, {
    get: (target, name, receiver) => {
      if (typeof name === "string" && !(name in target) && !ASKED_OF_ANYTHING.test(name)) {
        note({ what: "field", name, ...(of === undefined ? {} : { of }) });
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

/** What the options `Given` are to a helper: one its types let be left out, it may have. */
type Told<Given> = {
  readonly [Name in keyof Given]-?: Record<never, never> extends Pick<Given, Name>
    ? "may"
    : "needs";
};

/** Each helper's options, and whether it needs it: its types hold this to them. */
const OPTIONS: { readonly [Name in keyof Helpers]: Told<Parameters<Helpers[Name]>[0]> } = {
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
          note({ what: "option", name, of: helper });
        }
      }
      for (const [name, need] of Object.entries(options)) {
        if (need === "needs" && !(name in props)) note({ what: "needed", name, of: helper });
      }
      return draw(props);
    };
    return [helper, Watched] as const;
  });
  return { ...offered, ...Object.fromEntries(watched) };
}
