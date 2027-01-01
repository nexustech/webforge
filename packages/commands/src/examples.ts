import {
  clearEditedExamples,
  clearExample,
  eachNode,
  exampleFields,
  type GivenFacts,
  holdsMadeUp,
  isExample,
  isGivenDetail,
  itemExampleKey,
  itemExampleOf,
  itemFieldsOfKind,
  listItemValues,
  markExamples,
  markSaid,
  type NodeDoc,
  plainText,
  type SiteDoc,
  type StoredComponent,
  sameJson,
  siteFactKeys,
  TEXTS,
} from "@webforge/model";
import {
  asParent,
  type Catalogue,
  type CatalogueComponent,
  type HidingParent,
  isPriceField,
  kindIn,
  ratingOf,
  saidFieldsOf,
  withCleanText,
} from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import type { PlanContext } from "./plan.js";
import type { StartingWords } from "./types.js";

/**
 * What a command that writes text takes besides it (#1228, WN-3): the fields whose new text holds
 * an example, as the app flags them. Optional: Webforge also marks any text holding a detail it
 * can't find the source of.
 */
export const examplesInput = z.array(z.string().min(1).max(64)).max(50).optional();

/** What a text-writing command's description says of `examples`. */
export const EXAMPLES_FIELD =
  "List in examples the fields whose text this request changes and whose new text holds an example for a fact you weren't given: a list's own name marks every text you change in its items. A text sent back as it was keeps the mark it has, or stays without one.";

/** What was given, by the person or by the site as it was, and the site's language. */
export type Given = GivenFacts;

/**
 * What a generated change to `site` may repeat without having made it up: the facts its Site
 * Settings and its text give. An amount counts for a price field (#3069) only if the site had it
 * before the whole request, so what a plan writes in one step doesn't vouch for a price in the
 * next. The site is read once, and only if a written text has a detail to compare.
 *
 * What the person `told` the app that asks counts too (#3075). It's looked in by itself, and never
 * put with what the site gives, which is remembered for whoever asks next.
 */
export function givenBy(site: SiteDoc, { catalogue, before = site, told }: PlanContext): Given {
  return {
    language: site.settings.general.language,
    has: (key) =>
      told?.has(key) === true ||
      keysOf(key.startsWith("amount:") ? before : site, catalogue).has(key),
  };
}

/** {@link KNOWN}'s for `site`, worked out the first time. */
function keysOf(site: SiteDoc, catalogue: PlanContext["catalogue"]): ReadonlySet<string> {
  let known = KNOWN.get(site);
  if (known === undefined) {
    known = siteFactKeys(site, catalogue);
    KNOWN.set(site, known);
  }
  return known;
}

/**
 * The facts each site gives, by the site as a plan's steps see it: a plan of many steps on one
 * site works them out once. A site that changes is another object, and nothing holds an old one.
 * Its components are its own, so they change with it.
 */
const KNOWN = new WeakMap<SiteDoc, ReadonlySet<string>>();

type Values = Readonly<Record<string, unknown>>;

/** An element's values before a command wrote to it, its marks with them. */
export type Before = {
  /** Just before the command. */
  readonly step: NodeDoc["props"];
  /** Before the whole plan it's a step of: none outside a plan, or for an element the plan added. */
  readonly request: NodeDoc["props"] | undefined;
  /** What held it then, which may have said its words are somebody's (#3142). */
  readonly requestParent?: HidingParent | undefined;
};

/** What a command wrote to an element, as {@link markWritten} and {@link lateFlags} judge it. */
export type Written = {
  readonly component: Pick<
    CatalogueComponent,
    "fields" | "ratings" | "prices" | "saidBy" | "defaults"
  >;
  /** The values as they're stored. */
  readonly values: Values;
  /** The fields the app said hold an example. */
  readonly flagged: readonly string[] | undefined;
  /** The marks of the starting words in it that are taken for made up (`placedWith`). */
  readonly starting?: ReadonlySet<string> | undefined;
  /** What holds the element, which may say its words are somebody's (#3142): none for nothing. */
  readonly parent?: HidingParent | undefined;
  /** None for a new element: all of it is judged. */
  readonly before?: Before | undefined;
};

/**
 * What field `name` held in `before`, cleaned as a written value is: the component's default for one
 * not set, as an app reads it and a visitor sees it.
 */
const heldIn = (component: Written["component"], name: string, before: Values) => {
  const field = component.fields[name];
  const value =
    (Object.hasOwn(before, name) ? before[name] : undefined) ?? component.defaults[name];
  return field === undefined || value === undefined ? value : withCleanText(field, value);
};

/** Whether field `name` holds in `values` what it held in `before`. */
const unchanged = (
  { component, values }: Pick<Written, "component" | "values">,
  name: string,
  before: Values | undefined,
) => before !== undefined && sameJson(values[name], heldIn(component, name, before));

/** The names of the text fields in the items of `component`'s list `name`: none if it's no list. */
const textsInItems = (component: Written["component"], name: string): readonly string[] => {
  const field = component.fields[name];
  return field === undefined ? [] : itemFieldsOfKind(field, TEXTS);
};

/** Each text in the items of a list's `value`, by its mark's name. */
const itemTexts = (name: string, value: unknown, fields: readonly string[]) =>
  new Map(
    [...listItemValues(value, fields)].flatMap((each) =>
      each.id === undefined || typeof each.value !== "string"
        ? []
        : [[itemExampleKey(name, each.id, each.field), each.value] as const],
    ),
  );

/** Whether `name` holds the starter text it has by default, where that's no example. */
const isStarter = (written: Pick<Written, "component" | "values">, name: string) =>
  written.component.saidBy?.samplesAreExamples !== true && unchanged(written, name, {});

/**
 * Marks the fields of `node`, a draft, that a command wrote and that hold an example (#1228, WN-3).
 *
 * Only what the command changed is judged (#2942, #3081): a value that comes back as it was keeps
 * the mark it had, or stays without one, so nobody is asked twice about what they've checked. In a
 * plan of many commands, one put back as it was before the whole plan gets back the state it had.
 *
 * Of what changed, a rating (#1532), the text beside one ("from 312 reviews") and what somebody said
 * (`saidBy`: a testimonial's texts, a Quote's, a slide's in a Carousel of testimonials) are always
 * examples, but not starter text sent back,
 * which only asks for words; any other text is one if the app `flagged` it or it holds a detail
 * that wasn't `given`, a price field's compared as amounts (#3069). A text without one is the app's
 * own, and loses a mark it had, as a rating taken off does. The texts in a list's items are marked
 * by each item's id.
 */
export function markWritten(node: NodeDoc, written: Written, given: Given): void {
  const { component, values, before, starting } = written;
  const said = saidFieldsOf(component, { ...node.props, ...values }, written.parent);
  const flags = new Set(written.flagged);
  const marked: string[] = [];
  const settle = (mark: string, example: boolean) => {
    if (example) marked.push(mark);
    else clearExample(node.props, mark);
  };
  /**
   * Whether `text` holds an example: the app says so, or it has a detail nobody gave. An empty one
   * holds none: Site Check has no row for it, so its mark could never be cleared.
   */
  const madeUp = (field: string, text: string, mark = field) => {
    const plain = plainText(text);
    if (plain.trim() === "") return false;
    const price = isPriceField(component, field);
    return flags.has(field) || starting?.has(mark) === true || holdsMadeUp(plain, price, given);
  };
  /** Whether what's written in `name`, once changed, is an example whatever it says. */
  const always = (name: string) =>
    component.ratings?.includes(name) === true ||
    (said.includes(name) && !isStarter(written, name));
  /** The words somebody was said to have said before the whole plan. */
  const saidThen =
    before?.request === undefined
      ? []
      : saidFieldsOf(component, before.request, before.requestParent);
  /** Whether the plan made `name`'s words somebody's: put back as they were, they're still that. */
  const newlySaid = (name: string) =>
    said.includes(name) && !saidThen.includes(name) && !isStarter(written, name);

  for (const [name, value] of Object.entries(values)) {
    const field = component.fields[name];
    if (field === undefined) continue;
    const inItems = textsInItems(component, name);
    if (inItems.length > 0) {
      const had = before === undefined ? undefined : heldIn(component, name, before.step);
      // Those of the texts changed and of the items gone.
      clearEditedExamples(node.props, name, had, value);
      const step = itemTexts(name, had, inItems);
      const request =
        before?.request === undefined
          ? undefined
          : itemTexts(name, heldIn(component, name, before.request), inItems);
      for (const [mark, text] of itemTexts(name, value, inItems)) {
        if (step.get(mark) === text) continue;
        if (before?.request !== undefined && request?.get(mark) === text) {
          settle(mark, isExample(before.request, mark));
        } else if (madeUp(name, text, mark)) marked.push(mark);
      }
      continue;
    }
    if (unchanged(written, name, before?.step)) continue;
    if (
      before?.request !== undefined &&
      unchanged(written, name, before.request) &&
      !newlySaid(name)
    ) {
      settle(name, isExample(before.request, name));
    } else if (always(name)) {
      settle(
        name,
        field.kind === "text" || field.kind === "richtext"
          ? typeof value === "string" && plainText(value) !== ""
          : ratingOf(value) !== undefined,
      );
    } else if (TEXTS.has(field.kind) && typeof value === "string") {
      settle(name, madeUp(name, value));
    }
  }
  markExamples(node.props, marked);
}

/** A component's fields and starting words, as those of one of the site's own are read (#2169). */
type Starting = Pick<CatalogueComponent, "fields" | "defaults">;

/** The fields of `component` with starting words: a text's, or those in a list's items. */
const startingTexts = ({ fields, defaults }: Starting): readonly string[] =>
  Object.entries(fields).flatMap(([name, field]) =>
    Object.hasOwn(defaults, name) &&
    (TEXTS.has(field.kind) || itemFieldsOfKind(field, TEXTS).length > 0)
      ? [name]
      : [],
  );

/** The fields whose starting words `next` has as `before` had them. */
export const startingUnchanged = (before: Starting, next: Starting): readonly string[] =>
  startingTexts(next).filter((name) => sameJson(before.defaults[name], next.defaults[name]));

/** An item of a list: its id, and its texts as they're compared, its id left out. */
type ItemTexts = { readonly id: string | undefined; readonly texts: string };

/** Each item of a list's `value`, by its texts in the item fields `fields`. */
function textsByItem(value: unknown, fields: readonly string[]): readonly ItemTexts[] {
  const items = new Map<number, { readonly id: string | undefined; readonly texts: unknown[] }>();
  for (const { index, id, field, value: text } of listItemValues(value, fields)) {
    const item = items.get(index) ?? { id, texts: [] };
    item.texts.push([field, text]);
    items.set(index, item);
  }
  return [...items.values()].map(({ id, texts }) => ({ id, texts: JSON.stringify(texts) }));
}

/**
 * The texts in `values`' field `name` that are the very words `component` starts with, by their
 * marks: a field's own, or those of each item of a list that's one of its starting items, whatever
 * new ones are beside it (#3142).
 */
function startingWords(
  component: CatalogueComponent,
  values: Values,
  name: string,
): readonly (readonly [mark: string, text: string])[] {
  const value = values[name];
  const inItems = textsInItems(component, name);
  if (inItems.length === 0) {
    return typeof value === "string" && unchanged({ component, values }, name, {})
      ? [[name, value]]
      : [];
  }
  const starting = new Set(
    textsByItem(heldIn(component, name, {}), inItems).map(({ texts }) => texts),
  );
  const repeated = new Set(
    textsByItem(value, inItems).flatMap(({ id, texts }) =>
      id !== undefined && starting.has(texts) ? [id] : [],
    ),
  );
  return [...itemTexts(name, value, inItems)].filter(([mark]) =>
    repeated.has(itemExampleOf(mark)?.id ?? ""),
  );
}

/**
 * What an app wrote by placing one of the site's own components with `values`: those, and the
 * starting words it left, which are as made up as any it could write (#2169). `known` is what's
 * known of them; without it nobody said, so each one is taken for made up, as one not known is. Its
 * starting words sent back in `values` are the same words, so they're judged as if it left them. One
 * that's a detail and nothing else isn't made up once it's `given`, unless the app says so in
 * `examples` (#3142). None of Webforge's own components' starting words are the app's.
 */
export function placedWith(
  component: CatalogueComponent,
  values: Values,
  examples: readonly string[] = [],
  known: StartingWords | undefined,
  given: Given,
): Pick<Written, "values" | "flagged" | "starting"> {
  const names = component.stored === true ? startingTexts(component) : [];
  const shown: Values = {
    ...Object.fromEntries(
      names
        .filter((name) => !Object.hasOwn(values, name))
        .map((name) => [name, component.defaults[name]]),
    ),
    ...values,
  };
  const mayBeMadeUp = (name: string) =>
    known === undefined || known.madeUp.includes(name) || known.notKnown.includes(name);
  const starting = names
    .filter(mayBeMadeUp)
    .flatMap((name) =>
      startingWords(component, shown, name).flatMap(([mark, text]) =>
        isGivenDetail(plainText(text), isPriceField(component, name), given) ? [] : [mark],
      ),
    );
  return { values: shown, flagged: examples, starting: new Set(starting) };
}

/** An element as it was before a step or a request, and what held it: its words may be somebody's. */
type SaidBefore = { readonly node: NodeDoc; readonly parent: HidingParent | undefined };

/**
 * The fields of `node` with words that are shown as somebody's in `parent` and weren't in any of
 * `before` (#3142): a Carousel's slide once an app gives it its Testimonials layout, or moves the
 * slide into one. Only the person knows whether anybody said them. Not its starter text.
 */
export function nowSaid(
  node: NodeDoc,
  component: Written["component"],
  parent: HidingParent | undefined,
  before: readonly SaidBefore[],
): readonly string[] {
  const { props } = node;
  return saidFieldsOf(component, props, parent).filter((name) => {
    const value = props[name];
    return (
      typeof value === "string" &&
      plainText(value).trim() !== "" &&
      !isExample(props, name) &&
      !isStarter({ component, values: props }, name) &&
      !before.some(
        (had) =>
          saidFieldsOf(component, had.node.props, had.parent).includes(name) &&
          sameJson(had.node.props[name], value),
      )
    );
  });
}

/** `node` of `catalogue`'s, as what holds another (`saidFieldsOf`): none for none. */
export const holder = (catalogue: Catalogue, node: NodeDoc | null): HidingParent | undefined =>
  node === null ? undefined : asParent(kindIn(catalogue, node.type), node);

/** The fields of `node` marked as examples, a list's for a mark in one of its items. */
const markedFields = (node: NodeDoc): ReadonlySet<string> =>
  new Set(exampleFields(node.props).map((mark) => itemExampleOf(mark)?.list ?? mark));

/**
 * The fields whose starting words in `component`, one of the site's own, an AI made up (#2169): the
 * `names` it gave, and any with a detail that wasn't `given`, which it may not have said.
 */
export function madeUpIn(
  component: Pick<StoredComponent, "type" | "descriptor">,
  names: readonly string[],
  given: Given,
): readonly string[] {
  const { type, descriptor } = component;
  const fresh: NodeDoc = { type, props: { id: type } };
  const marked = markedFields(markStarting(fresh, descriptor, { names, given }));
  return [...new Set([...names, ...marked])];
}

/** What {@link markStarting} judges a use of a component's starting words by. */
type StartingRules = {
  /** The fields the app said it made up. */
  readonly names: readonly string[];
  readonly given: Given;
  /** The fields whose starting words are as they were, which are left as they are. */
  readonly unchanged?: readonly string[];
};

/**
 * `node`, a use of one of the site's own components, now `component`, with the starting words it
 * shows for want of its own judged as written (#2169): one of `names`, or with a detail that wasn't
 * `given`, becomes its own words, marked as an example, as a new one's are. Else as it was.
 */
export function markStarting(
  node: NodeDoc,
  component: Starting,
  { names, given, unchanged: same = [] }: StartingRules,
): NodeDoc {
  const shown = startingTexts(component).filter(
    (name) => node.props[name] === undefined && !same.includes(name),
  );
  if (shown.length === 0) return node;
  const values = Object.fromEntries(shown.map((name) => [name, component.defaults[name]]));
  const judged: NodeDoc = { ...node, props: { ...node.props, ...values } };
  markWritten(judged, { component, values, flagged: names }, given);
  const marked = markedFields(judged);
  const plain = shown.filter((name) => !marked.has(name));
  if (plain.length === shown.length) return node;
  for (const name of plain) delete judged.props[name];
  return judged;
}

/** Every detail taken as given: its language is never asked. */
const ALL_GIVEN: Given = { has: () => true, language: "en" };

/**
 * Marks as examples `names`, the starting words an AI said it made up, on `node`: one of the site's
 * own components, `component`, that the person has just placed with them (#2169).
 */
export function markMadeUp(node: NodeDoc, component: Starting, names: readonly string[]): void {
  const values = Object.fromEntries(
    startingTexts(component)
      .filter((name) => names.includes(name) && node.props[name] !== undefined)
      .map((name) => [name, node.props[name]]),
  );
  // Only those: its details were compared with what it was given when it wrote them (`madeUpIn`).
  markWritten(node, { component, values, flagged: names }, ALL_GIVEN);
}

/**
 * Marks every testimonial in `node`, a new element, as an example: its own samples as well as those
 * the app wrote, as `catalogue` says they read as real (`samplesAreExamples`). A made-up review is
 * never published as a real one (#1228).
 */
export function markNewTestimonials(node: NodeDoc, catalogue: Catalogue): void {
  for (const { node: each } of eachNode([node])) {
    const said = kindIn(catalogue, each.type)?.saidBy;
    if (said?.samplesAreExamples === true) markSaid(each.props, said.fields);
  }
}

/**
 * The fields the app flagged whose text it sent back as it was, with no mark on it (#3081): a flag
 * that comes too late, as a text sent back unchanged isn't judged. The app is told, not ignored.
 */
export function lateFlags({ component, values, flagged, before }: Written): readonly string[] {
  return (flagged ?? []).filter((name) => {
    if (before === undefined || !Object.hasOwn(values, name)) return false;
    const kept = [before.step, before.request].find((had) =>
      unchanged({ component, values }, name, had),
    );
    if (kept === undefined) return false;
    const field = component.fields[name];
    if (field === undefined) return false;
    const marks = [...itemTexts(name, values[name], textsInItems(component, name)).keys()];
    if (marks.length > 0) return marks.some((mark) => !isExample(kept, mark));
    return TEXTS.has(field.kind) && !isExample(kept, name);
  });
}
