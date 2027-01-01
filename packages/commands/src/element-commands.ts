import { t } from "@webforge/i18n";
import {
  childListsOf,
  clearsDescription,
  itemFieldsOfKind,
  type ListItemValue,
  listItemValues,
  markExamples,
  type NodeDoc,
  PICTURES,
  type SiteDoc,
} from "@webforge/model";
import {
  type CatalogueComponent,
  itemInSentence,
  kindIn,
} from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import { usableComponents } from "./catalogue.js";
import {
  canGo,
  childrenOf,
  componentOf,
  componentOfNode,
  confirmationAt,
  confirmationFor,
  find,
  isContent,
  nodeId,
  placement,
  storedValues,
  untouchable,
  values,
  withNewIds,
} from "./command-checks.js";
import { defineCommand } from "./define.js";
import {
  type Before,
  EXAMPLES_FIELD,
  examplesInput,
  givenBy,
  holder,
  lateFlags,
  markWritten,
  nowSaid,
  type Written,
} from "./examples.js";
import { fieldInLabel } from "./field-label.js";
import {
  holds,
  type Location,
  locate,
  locationSchema,
  nodesAt,
  type Placed,
  targetAt,
} from "./locations.js";
import {
  type ClearedAlt,
  failed,
  invalid,
  notFound,
  type Plan,
  type PlanContext,
  refused,
} from "./plan.js";
import {
  builtNode,
  confirmationOf,
  SLOT_DEPTH_MAX,
  SLOT_ITEMS_MAX,
  SLOT_NODES_MAX,
} from "./slot-items.js";

/**
 * Where setting `component`'s field `field` from `before` to `after` replaces a picture and so
 * clears the alt text that described it (#1371): the field, or each such item of a list, found by
 * its id wherever it's moved to.
 */
function clearedIn(
  site: SiteDoc,
  component: CatalogueComponent,
  field: string,
  before: unknown,
  after: unknown,
): Omit<ClearedAlt, "nodeId">[] {
  if (clearsDescription(before, after, site.media)) return [{ field }];
  const def = component.fields[field];
  const names = def === undefined ? [] : itemFieldsOfKind(def, PICTURES);
  if (names.length === 0) return [];
  const key = (each: ListItemValue) => JSON.stringify([each.id, each.field]);
  const had = new Map([...listItemValues(before, names)].map((each) => [key(each), each.value]));
  return [...listItemValues(after, names)].flatMap((each) =>
    each.id !== undefined && clearsDescription(had.get(key(each)), each.value, site.media)
      ? [{ field, item: { id: each.id, field: each.field } }]
      : [],
  );
}

/** The element `id` where it was before the whole plan a command is a step of: none if it wasn't. */
function beforePlan(id: string, location: Location, { before }: PlanContext): Placed | undefined {
  const nodes = before === undefined ? undefined : nodesAt(before, location);
  return nodes === undefined ? undefined : locate(nodes, id);
}

/** `placed`'s values before the command planned with `context` writes to it, and its plan (#3081). */
function beforeOf(placed: Placed, location: Location, context: PlanContext): Before {
  const { props } = placed.node;
  const had = beforePlan(props.id, location, context);
  return {
    step: props,
    request: had?.node.props,
    requestParent: holder(context.catalogue, had?.parent ?? null),
  };
}

/**
 * The fields of `child` whose words are somebody's in `parent` and weren't where it is now, nor
 * before the whole plan (#3142).
 */
function newlySaid(
  child: Placed,
  parent: NodeDoc | null,
  location: Location,
  context: PlanContext,
): readonly string[] {
  const { catalogue } = context;
  const component = kindIn(catalogue, child.node.type);
  if (component === undefined) return [];
  const had = [child, beforePlan(child.node.props.id, location, context)];
  return nowSaid(
    child.node,
    component,
    holder(catalogue, parent),
    had.flatMap((each) =>
      each === undefined ? [] : [{ node: each.node, parent: holder(catalogue, each.parent) }],
    ),
  );
}

/**
 * The fields of each element in `placed`, by its id, whose words `values` make somebody's (#3142), as
 * a Carousel's Testimonials layout does its slides'. Not those that were before the whole plan, and
 * are as they were.
 */
function saidInside(
  { node }: Placed,
  values: Readonly<Record<string, unknown>>,
  location: Location,
  context: PlanContext,
): ReadonlyMap<string, readonly string[]> {
  const changed = { ...node, props: { ...node.props, ...values } };
  const found = childListsOf(node).flatMap(([, children]) =>
    children.flatMap(({ props: { id } }) => {
      const child = locate([node], id);
      const names = child === undefined ? [] : newlySaid(child, changed, location, context);
      return names.length === 0 ? [] : [[id, names] as const];
    }),
  );
  return new Map(found);
}

/** What to say of the flags in `written`, to the element `nodeId`, that came too late (#3081). */
const lateFlagsOf = (nodeId: string, written: Written): Pick<Plan, "lateFlags"> => {
  const late = lateFlags(written).map((field) => ({ nodeId, field }));
  return late.length === 0 ? {} : { lateFlags: late };
};

/** The commands that add, change, move and remove sections and elements (F-AI-1). */
export const ELEMENT_COMMANDS = {
  /** Adds a section to a page, or an element to a slot, with `values` over its defaults. */
  addNode: defineCommand({
    description: `Adds a section to a page (parentId null) or an element to a section's slot, of a type from the catalogue, with values over its defaults. Its slots' items may be given in values too, so one plan builds a page: a slot's name (a Features section's items, an FAQ's items, a Table's rows, a Section's content) with a list of { type, values, examples }, the types its slot takes, each item's values giving its own slots' items in turn, up to ${SLOT_DEPTH_MAX} levels, ${SLOT_ITEMS_MAX} items a slot and ${SLOT_NODES_MAX} in all. Those items replace the section's sample ones; a slot not given keeps its samples. Answers with the new element's id. One undo step. ${EXAMPLES_FIELD}`,
    input: z.strictObject({
      location: locationSchema,
      type: z.string().min(1).max(64),
      values: values.default({}),
      examples: examplesInput,
      ...placement,
    }),
    summarize(summary) {
      summary.elements.added += 1;
    },
    plan(site, input, context) {
      const { catalogue } = context;
      const nodes = nodesAt(site, input.location);
      if (nodes === undefined) return notFound("That page or shared section isn't there.");
      const parent = input.parentId === null ? null : locate(nodes, input.parentId)?.node;
      if (parent === undefined) return notFound(`There is no element "${input.parentId}" there.`);
      const component = componentOf(catalogue, input.type, () =>
        usableComponents(catalogue)
          .map(([type]) => type)
          .filter(
            (type) => canGo(catalogue, type, input.location, parent, input.slot) === undefined,
          ),
      );
      if (failed(component)) return component;
      // Its values, and the items of each slot they name in place of its samples (#1249).
      const built = builtNode(
        site,
        context,
        input.location,
        input.type,
        component,
        input.values,
        input.examples,
        holder(catalogue, parent),
      );
      if (failed(built)) return built;
      const wrong = canGo(catalogue, input.type, input.location, parent, input.slot, {
        nodes,
        node: built.node,
        shared: site.sharedSections,
      });
      if (wrong !== undefined) return wrong;
      const node = withNewIds(built.node);
      const { location, slot, index } = input;
      return {
        action: t("history.added", { item: component.label }),
        structural: true,
        kind: "insert",
        confirm: confirmationOf(site, input.location, built),
        id: node.props.id,
        ...targetAt(location, node.props.id),
        recipe: (draft) => {
          const top = nodesAt(draft, location);
          if (top === undefined) return;
          const into =
            parent === null || slot === null
              ? top
              : childrenOf(catalogue, top, parent.props.id, slot);
          if (into === undefined) return;
          into.splice(index ?? into.length, 0, node);
        },
      };
    },
  }),
  /** Sets fields of an element: its title, a select's option, an image, a link… */
  updateFields: defineCommand({
    description: `Sets fields of an element, by the names and value schemas fields gives. One undo step. A new picture clears the alt text that described the old one: give alt with the new mediaId, or the answer's note asks for it. A change to the shared Header, Footer or a shared section, or to where visitors' payments or details go, waits for the person to allow it. ${EXAMPLES_FIELD}`,
    input: z.strictObject({ location: locationSchema, nodeId, values, examples: examplesInput }),
    summarize(summary) {
      summary.elements.changed += 1;
    },
    plan(site, input, context) {
      const { catalogue } = context;
      const placed = find(site, input.location, input.nodeId);
      if (failed(placed)) return placed;
      const component = componentOfNode(catalogue, placed.node, site.sharedSections);
      if (failed(component)) return component;
      const stored = storedValues(site, component, input.values);
      if (failed(stored)) return stored;
      const { values } = stored;
      const names = Object.keys(values);
      if (names.length === 0) return invalid("Give at least one field to set.");
      const fields = names.map((name) => component.fields[name]).filter((f) => f !== undefined);
      const [only] = fields;
      const onlyName = names.find((name) => component.fields[name] === only) ?? "";
      const { location, nodeId: id } = input;
      const written: Written = {
        component,
        values,
        flagged: input.examples,
        before: beforeOf(placed, location, context),
        parent: holder(catalogue, placed.parent),
      };
      const said = saidInside(placed, values, location, context);
      // A new picture's placement loses the alt text that described the old one (#1371).
      const cleared = names.flatMap((name) =>
        clearedIn(site, component, name, placed.node.props[name], values[name]),
      );
      return {
        ...(cleared.length === 0
          ? {}
          : { clearedAlt: cleared.map((each) => ({ nodeId: id, ...each })) }),
        ...lateFlagsOf(id, written),
        ...(said.size === 0 ? {} : { nowSaid: [id] }),
        action:
          fields.length === 1 && only !== undefined
            ? t("history.editedField", {
                item: component.label,
                // "Edited Image alt text", not "Edited Image Image" (#1370).
                field: fieldInLabel(
                  component.label,
                  only,
                  placed.node.props[onlyName],
                  values[onlyName],
                ),
              })
            : t("ai.history.fields", { item: component.label }),
        structural: fields.some((field) => !isContent(field)),
        kind: "props",
        confirm: confirmationFor(site, location, component, placed.node.props, values),
        ...targetAt(location, id),
        recipe: (draft) => {
          const top = nodesAt(draft, location);
          const node = top === undefined ? undefined : locate(top, id)?.node;
          if (node === undefined) return;
          Object.assign(node.props, structuredClone(values));
          // Judged by the facts the site gives as it is, to tell what the text made up (#1228).
          markWritten(node, written, givenBy(site, context));
          for (const [childId, fields] of said) {
            const child = locate([node], childId)?.node;
            if (child !== undefined) markExamples(child.props, fields);
          }
        },
      };
    },
  }),
  /** Replaces an element's text, or rich text's HTML. */
  editText: defineCommand({
    description:
      "Replaces an element's text, or a rich-text field's HTML (cleaned). Rich text links to one of the site's pages as <a href=\"webforge:page/<pageId>\">, as fields describes. One undo step. Set example to true if the new text holds an example for a fact you weren't given; a text sent back as it was keeps the mark it has, or stays without one.",
    input: z.strictObject({
      location: locationSchema,
      nodeId,
      field: z.string().min(1).max(64),
      text: z.string().max(20_000),
      example: z.boolean().optional(),
    }),
    summarize(summary) {
      summary.elements.changed += 1;
    },
    plan(site, input, context) {
      const { catalogue } = context;
      const placed = find(site, input.location, input.nodeId);
      if (failed(placed)) return placed;
      const component = componentOfNode(catalogue, placed.node, site.sharedSections);
      if (failed(component)) return component;
      const field = component.fields[input.field];
      if (field?.kind !== "text" && field?.kind !== "richtext") {
        return invalid(`${component.label} has no text field "${input.field}".`);
      }
      // As updateFields sets it: the field's own schema, rich text cleaned, its links checked.
      const stored = storedValues(site, component, { [input.field]: input.text });
      if (failed(stored)) return stored;
      const text = stored.values[input.field];
      const { location, nodeId: id } = input;
      const written: Written = {
        component,
        values: { [input.field]: text },
        flagged: input.example === true ? [input.field] : [],
        before: beforeOf(placed, location, context),
        parent: holder(catalogue, placed.parent),
      };
      return {
        ...lateFlagsOf(id, written),
        action: t("history.editedText", { item: component.label }),
        structural: false,
        kind: "text",
        confirm: confirmationFor(site, location, component, placed.node.props, {
          [input.field]: text,
        }),
        ...targetAt(location, id),
        recipe: (draft) => {
          const top = nodesAt(draft, location);
          const node = top === undefined ? undefined : locate(top, id)?.node;
          if (node === undefined) return;
          node.props[input.field] = text;
          markWritten(node, written, givenBy(site, context));
        },
      };
    },
  }),
  /** Moves an element: to another index, or into another section's slot at the same location. */
  moveNode: defineCommand({
    description:
      "Moves an element to another index, or into another section's slot at the same location, or a linked copy of a shared section among its page's sections. One undo step.",
    input: z.strictObject({
      location: locationSchema,
      nodeId,
      ...placement,
      index: z.int().min(0),
    }),
    summarize(summary) {
      summary.elements.moved += 1;
    },
    plan(site, input, context) {
      const { catalogue } = context;
      const placed = find(site, input.location, input.nodeId);
      if (failed(placed)) return placed;
      const kept = untouchable(catalogue, placed.node, site.sharedSections);
      if (kept !== undefined) return kept;
      const nodes = nodesAt(site, input.location) ?? [];
      const parent = input.parentId === null ? null : locate(nodes, input.parentId)?.node;
      if (parent === undefined) return notFound(`There is no element "${input.parentId}" there.`);
      if (
        parent !== null &&
        (parent.props.id === input.nodeId || holds(placed.node, parent.props.id))
      ) {
        return refused("An element can't go inside itself.");
      }
      const wrong = canGo(catalogue, placed.node.type, input.location, parent, input.slot, {
        nodes,
        node: placed.node,
        from: placed,
        shared: site.sharedSections,
      });
      if (wrong !== undefined) return wrong;
      const { location, nodeId: id, slot, index } = input;
      // A slide moved into a Carousel of testimonials is somebody's words from now on (#3142).
      const said = newlySaid(placed, parent, location, context);
      // A linked copy by its shared section, never as an item that can't be shown (#2158).
      const label = itemInSentence(catalogue, placed.node, site.sharedSections);
      return {
        action: t("history.moved", { item: label }),
        structural: true,
        kind: "move",
        confirm: confirmationAt(site, location),
        ...targetAt(location, id),
        recipe: (draft) => {
          const top = nodesAt(draft, location);
          const from = top === undefined ? undefined : locate(top, id);
          if (top === undefined || from === undefined) return;
          // Where it goes first, so a node with nowhere to go stays where it was.
          const into =
            parent === null || slot === null
              ? top
              : childrenOf(catalogue, top, parent.props.id, slot);
          if (into === undefined) return;
          const [node] = from.list.splice(from.index, 1);
          if (node === undefined) return;
          markExamples(node.props, said);
          into.splice(Math.min(index, into.length), 0, node);
        },
      };
    },
  }),
  /** Removes an element, or a linked copy of a shared section from a page. */
  removeNode: defineCommand({
    description:
      "Removes an element, or a linked copy of a shared section from a page. One undo step, which the person can undo.",
    input: z.strictObject({ location: locationSchema, nodeId }),
    summarize(summary) {
      summary.elements.removed += 1;
    },
    plan(site, input, { catalogue }) {
      const placed = find(site, input.location, input.nodeId);
      if (failed(placed)) return placed;
      if (input.location.kind === "shared" && placed.parent === null) {
        return refused(
          "A shared section's own section can't be removed; remove its copies from pages.",
        );
      }
      // The site's Header and Footer: the catalogue's layout components (#982).
      if (kindIn(catalogue, placed.node.type)?.place === "layout") {
        return refused("The Header and Footer can't be removed.");
      }
      const kept = untouchable(catalogue, placed.node, site.sharedSections);
      if (kept !== undefined) return kept;
      const { location, nodeId: id } = input;
      // A linked copy by its shared section, never as an item that can't be shown (#2158).
      const label = itemInSentence(catalogue, placed.node, site.sharedSections);
      return {
        action: t("history.deleted", { item: label }),
        structural: true,
        kind: "remove",
        confirm: confirmationAt(site, location),
        // The page only: the removed element isn't there to show.
        ...targetAt(location),
        recipe: (draft) => {
          const top = nodesAt(draft, location);
          const from = top === undefined ? undefined : locate(top, id);
          from?.list.splice(from.index, 1);
        },
      };
    },
  }),
} as const;
