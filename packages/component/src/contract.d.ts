/**
 * `@webforge/component`: what a site's own component imports (ADR 0028). This file is the module's
 * types, written by hand. It's what the code view checks a component against, and what an AI app
 * reads to write one, so its comments are for both.
 *
 * A component is one file of TypeScript and React. Its default export is what
 * {@link defineCustomComponent} returns:
 *
 * ```tsx
 * import { defineCustomComponent, RichText } from "@webforge/component";
 *
 * export default defineCustomComponent({
 *   label: "Price card",
 *   place: "section",
 *   fields: {
 *     title: { kind: "text", label: "Title" },
 *     tone: {
 *       kind: "select",
 *       label: "Colour",
 *       options: [
 *         { value: "plain", label: "Plain" },
 *         { value: "brand", label: "Brand" },
 *       ],
 *     },
 *     blurb: { kind: "richtext", label: "Description" },
 *     prices: {
 *       kind: "list",
 *       label: "Prices",
 *       itemLabel: "Price",
 *       fields: {
 *         name: { kind: "text", label: "Name" },
 *         price: { kind: "text", label: "Price" },
 *       },
 *       defaults: { name: "New price", price: "£0" },
 *     },
 *   },
 *   defaults: {
 *     title: "Our prices",
 *     tone: "plain",
 *     blurb: "<p>Everything is baked here each morning.</p>",
 *     prices: [{ id: "1", name: "Sourdough", price: "£4" }],
 *   },
 *   render: ({ title, tone, blurb, prices }) => (
 *     <section className={tone === "brand" ? "bg-primary p-8 text-primary-content" : "p-8"}>
 *       <h2 className="text-3xl font-bold">{title}</h2>
 *       <RichText value={blurb} />
 *       <ul>
 *         {prices.map((item) => (
 *           <li key={item.id}>
 *             {item.name}: {item.price}
 *           </li>
 *         ))}
 *       </ul>
 *     </section>
 *   ),
 * });
 * ```
 *
 * What to know when writing one:
 *
 * - **It's drawn once, to plain HTML.** The website has no React. Hooks work, but an effect or an
 *   event handler (`onClick`) never runs.
 * - **It imports only `react` and this module.** Any other import is refused, and so are
 *   `import()`, `require`, `eval` and a TypeScript `namespace`.
 * - **It loads nothing from the web.** No web address for a picture, a font or a script.
 * - **It's styled with Tailwind CSS and daisyUI class names.** The site's theme gives the colours:
 *   `bg-primary` is the brand colour, and `text-primary-content` the text that reads on it.
 * - **An icon can be drawn as an inline `<svg>`** of paths and simple shapes, with fills and
 *   strokes. `<use>` is taken out.
 * - **What it draws can be up to 100,000 characters of HTML,** with the values it's given. An
 *   ordinary section is under 10,000, but a large illustration repeated in a list can pass it, and
 *   then it isn't shown.
 */

import type { ReactNode } from "react";

/** What every field has. */
type Common = {
  /** What the Edit panel calls it: "Title". */
  readonly label: string;
  /** A line in plain words on what it's for, which an AI app reads too. */
  readonly help?: string;
};

/** A choice can be about what the component says, or how it looks. */
type Grouped = {
  /** The Edit panel's tab it's in: Style, unless this says Content. */
  readonly group?: "content" | "style";
};

/** One choice of a `select` or a `slider`: what's stored, and what the person sees. */
type Choice = { readonly value: string; readonly label: string };

/** Some choices, at least one, each `value` once. */
type Choices = readonly [Choice, ...Choice[]];

/** On or off: `render` gets true or false. */
type Toggle = Common & { readonly kind: "toggle" };

/** One of a few choices, from a menu: `render` gets its `value`. */
type Select = Common & { readonly kind: "select"; readonly options: Choices };

/** One of a few steps in order, such as sizes, on a slider: `render` gets its `value`. */
type Slider = Common & { readonly kind: "slider"; readonly steps: Choices };

/** A field of a list's items. */
type ItemField = (Common & { readonly kind: "text" }) | Toggle | Select | Slider;

/** A field: something the person can change in the Edit panel. */
type Field =
  /** Plain text. With `inputType: "date"`, a date: `YYYY-MM-DD`, or empty. */
  | (Common & { readonly kind: "text"; readonly inputType?: "date" })
  | (Toggle & Grouped)
  | (Select & Grouped)
  | (Slider & Grouped)
  /**
   * Text with paragraphs, bold, lists and links. Its default is written as HTML, and `render` gets
   * a value only {@link RichText} can show.
   */
  | (Common & { readonly kind: "richtext" })
  /**
   * Items the person adds, removes and reorders, each with the same fields. In the component's
   * `defaults`, each item also has an `id` of its own: `"1"`, `"2"`.
   */
  | (Common & {
      readonly kind: "list";
      /** What one item is called: "Price". */
      readonly itemLabel: string;
      /** Each item's fields. None is called `id`, `type` or `props`. */
      readonly fields: Readonly<Record<string, ItemField>>;
      /** What a new item starts with: a value for each of its fields. */
      readonly defaults: Readonly<Record<string, string | boolean>>;
    });

declare const richText: unique symbol;

/**
 * The value of a `richtext` field, which {@link RichText} shows. It isn't text: React refuses to
 * print it.
 */
export interface RichTextValue {
  readonly [richText]: true;
}

/** The value of a list item's field, or of a field of the same kind. */
type PlainValue<F> = F extends { readonly kind: "toggle" }
  ? boolean
  : F extends { readonly options: readonly { readonly value: infer Value }[] }
    ? Value
    : F extends { readonly steps: readonly { readonly value: infer Value }[] }
      ? Value
      : string;

/** A list's item: its `id`, unlike any other's in the list, for React's `key`; and its fields' values. */
type Item<Fields> = { readonly id: string } & {
  readonly [Name in keyof Fields]: PlainValue<Fields[Name]>;
};

/** What `render` gets for a field. */
type Value<F> = F extends { readonly kind: "richtext" }
  ? RichTextValue
  : F extends { readonly kind: "list"; readonly fields: infer Fields }
    ? readonly Item<Fields>[]
    : PlainValue<F>;

/** What a field's default is written as: rich text as HTML, any other as `render` gets it. */
type Default<F> = F extends { readonly kind: "richtext" } ? string : Value<F>;

/** What `render` gets: a value for every field. */
type Values<Fields> = { readonly [Name in keyof Fields]: Value<Fields[Name]> };

/** A default for every field. */
type Defaults<Fields> = [keyof Fields] extends [never]
  ? Readonly<Record<string, never>>
  : { readonly [Name in keyof Fields]: Default<Fields[Name]> };

/** Refuses what `T` has beyond `Names`. */
type Only<T, Names extends PropertyKey> = { readonly [Name in Exclude<keyof T, Names>]: never };

/** Refuses what a choice has beyond its `value` and `label`. */
type OnlyChoices<List> = { readonly [Index in keyof List]: Only<List[Index], keyof Choice> };

/** Refuses what a list has beyond its options, in its items' fields and in its `defaults`. */
type OnlyItems<Items, New> = {
  readonly fields: Known<Items, ItemField>;
  readonly defaults: { readonly [Name in keyof Items]: PlainValue<Items[Name]> } & Only<
    New,
    keyof Items
  >;
};

/** Refuses an option that a field's kind doesn't have among `Of`, at any depth. */
type Known<Fields, Of> = {
  readonly [Name in keyof Fields]: Fields[Name] extends { readonly kind: infer Kind }
    ? Only<Fields[Name], keyof Extract<Of, { readonly kind: Kind }>> &
        (Fields[Name] extends { readonly options: infer List }
          ? { readonly options: OnlyChoices<List> }
          : unknown) &
        (Fields[Name] extends { readonly steps: infer List }
          ? { readonly steps: OnlyChoices<List> }
          : unknown) &
        (Fields[Name] extends { readonly fields: infer Items; readonly defaults: infer New }
          ? OnlyItems<Items, New>
          : unknown)
    : never;
};

declare const component: unique symbol;

/** What {@link defineCustomComponent} returns: only for a component's default export. */
export interface CustomComponent {
  readonly [component]: true;
}

/** Describes a component and how it's drawn. Its result is the file's default export. */
export declare function defineCustomComponent<
  const Fields extends Readonly<Record<string, Field>>,
>(definition: {
  /** Its name, as the Add panel and Layers show it: "Price card". */
  readonly label: string;
  /** Where it goes: straight on a page, as a `section`, or inside one, as an `element`. */
  readonly place: "section" | "element";
  /** The Add panel's group it's in. */
  readonly category?: string;
  /**
   * What the person can change, by name. A name is a letter, then letters and digits, starting in
   * lower case. Some are Webforge's own, such as `id`, `padding` and `hover`, and are refused.
   */
  readonly fields: Fields & Known<Fields, Field>;
  /** What each field holds in a new one: every field has a default. */
  readonly defaults: Defaults<NoInfer<Fields>>;
  /**
   * Draws it. It gets every field, each a value the field allows, so it never has to check for a
   * missing one.
   */
  readonly render: (values: Values<NoInfer<Fields>>) => ReactNode;
}): CustomComponent;

/**
 * Shows a `richtext` field's value: `<RichText value={blurb} />`. It writes paragraphs and lists, so
 * put it in a `<div>` or a `<section>`, never in a `<p>`, which a browser would close before it. Its
 * lists, links and the space between its paragraphs are styled already. Its size and colour are
 * those of what it's in.
 */
export declare function RichText(props: { readonly value: RichTextValue }): ReactNode;

// Without this line, a .d.ts exports every name in it, the private ones too.
// biome-ignore lint/complexity/noUselessEmptyExport: a .d.ts needs it, as above.
export {};
