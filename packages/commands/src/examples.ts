import {
  clearEditedExamples,
  clearExample,
  factDetailsIn,
  findNode,
  itemExampleKey,
  itemFieldsOfKind,
  listItemValues,
  markExamples,
  markTestimonial,
  type NodeDoc,
  plainText,
  type SiteDoc,
  siteFactKeys,
  TESTIMONIAL_EXAMPLE,
  TEXTS,
} from "@webforge/model";
import { type CatalogueComponent, ratingOf } from "@webforge/site-components/catalogue-data";
import { z } from "zod";

/**
 * What a command that writes text takes besides it (#1228, WN-3): the fields whose new text holds
 * an example, as the app flags them. Optional: Webforge also marks any text holding a detail it
 * can't find the source of.
 */
export const examplesInput = z.array(z.string().min(1).max(64)).max(50).optional();

/** What a text-writing command's description says of `examples`. */
export const EXAMPLES_FIELD =
  "List in examples the fields whose new text holds an example for a fact you weren't given: a list's own name marks every text you change in its items.";

/**
 * What a generated change to `site` may repeat without having made it up: the facts its Site
 * Settings and its text give. Worked out once, and only if a written text has a detail to compare.
 */
export function knownFacts(site: SiteDoc): () => ReadonlySet<string> {
  return () => {
    let known = KNOWN.get(site);
    if (known === undefined) {
      known = siteFactKeys(site);
      KNOWN.set(site, known);
    }
    return known;
  };
}

/**
 * The facts each site gives, by the site as a plan's steps see it: a plan of many steps on one
 * site works them out once. A site that changes is another object, and nothing holds an old one.
 */
const KNOWN = new WeakMap<SiteDoc, ReadonlySet<string>>();

/**
 * Marks the fields of `node`, a draft of `component`, that a command wrote with `values` and that
 * hold an example (#1228, WN-3): each rating (#1532) and the text beside one ("from 312 reviews"),
 * which always are, and of the other texts, each one the app `flagged`, each whose text holds a detail shaped like a fact that appears nowhere in
 * `known`, and every field of a testimonial, which is always an example. A text written without
 * one is the app's own, and loses a mark it had, as a rating taken off does. Any other field is
 * left as it is.
 *
 * The texts in a list's items are marked alike, by each item's id (#2942). A list is written whole,
 * so `before`, the element's values until then (none for a new one), says which of them the command
 * changed: only those are judged, and the others keep the mark they have or don't.
 */
export function markWritten(
  node: NodeDoc,
  component: Pick<CatalogueComponent, "fields" | "ratings">,
  values: Readonly<Record<string, unknown>>,
  flagged: readonly string[] | undefined,
  known: () => ReadonlySet<string>,
  before: Readonly<Record<string, unknown>> = {},
): void {
  const flags = new Set(flagged);
  const marked: string[] = [];
  /**
   * Whether `text` holds an example: the app says so, or it has a detail nobody gave. An empty one
   * holds none: Site Check has no row for it, so its mark could never be cleared.
   */
  const madeUp = (field: string, text: string) => {
    const plain = plainText(text);
    if (plain.trim() === "") return false;
    return flags.has(field) || factDetailsIn(plain).some(({ key }) => !known().has(key));
  };
  for (const [name, value] of Object.entries(values)) {
    if (component.ratings?.includes(name) === true) {
      const given =
        component.fields[name]?.kind === "text"
          ? typeof value === "string" && value.trim() !== ""
          : ratingOf(value) !== undefined;
      if (given) marked.push(name);
      else clearExample(node.props, name);
      continue;
    }
    const field = component.fields[name];
    if (field === undefined) continue;
    const inItems = itemFieldsOfKind(field, TEXTS);
    if (inItems.length > 0) {
      // Those of the texts changed and of the items gone.
      clearEditedExamples(node.props, name, before[name], value);
      const itemKey = (id: string, text: string) => itemExampleKey(name, id, text);
      const had = new Map(
        [...listItemValues(before[name], inItems)].flatMap((each) =>
          each.id === undefined ? [] : [[itemKey(each.id, each.field), each.value]],
        ),
      );
      for (const { id, field: text, value: now } of listItemValues(value, inItems)) {
        if (id === undefined || typeof now !== "string") continue;
        const mark = itemKey(id, text);
        if (had.get(mark) !== now && madeUp(name, now)) marked.push(mark);
      }
      continue;
    }
    if (!TEXTS.has(field.kind) || typeof value !== "string") continue;
    if (madeUp(name, value)) marked.push(name);
    else clearExample(node.props, name);
  }
  markExamples(node.props, marked);
  // A testimonial written, or one in a section added with its testimonials: always an example.
  findNode([node], (each) => {
    if (each.type === TESTIMONIAL_EXAMPLE.type) markTestimonial(each.props);
    return false;
  });
}
