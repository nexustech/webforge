import {
  INVERSE_THEME,
  type NodeDoc,
  PAGE_PALETTE_CLASS,
  TURNED_CARD_CLASS,
} from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { expect, it } from "vitest";
import { turningCardsComponents } from "./card-colours.example.js";
import { siteLibrary } from "./catalogue/index.js";
import { catalogueOf } from "./catalogue-of.js";
import type { ComponentDef } from "./component-def.js";
import { openWindow } from "./component-test-kit.test-helper.js";
import { withComponents } from "./define.js";
import { ownSurfaceOf } from "./own-surface.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

// What a new card or element must remember, checked on the whole library (#1641): to declare that
// it draws in the other palette, and to say what its small lines sit on when it takes a turn.

type Values = Readonly<Record<string, unknown>>;
const library = withComponents(siteLibrary, turningCardsComponents);
const catalogue = catalogueOf(library);
const facts = {
  componentOf: (type: string) => catalogue[type],
  valuesOf: (node: NodeDoc) => node.props,
};

/** What `nodes` draw, as elements of `window`. */
function drawn(nodes: readonly NodeDoc[], window: ReturnType<typeof openWindow>) {
  const root = window.document.createElement("div");
  root.innerHTML = renderNodesToHtml(nodes, library, EDITOR_RENDER_CONTEXT);
  return root;
}

/** Every text `def` can hold, filled in, so each small line it has is drawn. */
const written = (def: ComponentDef): Values =>
  Object.fromEntries(
    Object.entries(def.fields).flatMap(([name, field]) =>
      field.kind === "text" && field.inputType === undefined ? [[name, "Some words"]] : [],
    ),
  );

/**
 * `def` with its defaults, then with each other choice of its `fields`, one at a time. Of a field
 * holding a rating (`ratings`, #1532), None and one other: its choices differ only in how many
 * stars are filled, and there are 42 of an overall one.
 */
const choicesOf = (
  fields: ComponentDef["fields"],
  ratings: ComponentDef["ratings"] = [],
): Values[] => [
  {},
  ...Object.entries(fields).flatMap(([name, field]) => {
    if (name.startsWith("look")) return [];
    const values: readonly unknown[] =
      field.kind === "toggle"
        ? [true, false]
        : field.kind === "select"
          ? field.options.map(({ value }) => value).slice(0, ratings.includes(name) ? 2 : undefined)
          : [];
    return values.map((value) => ({ [name]: value }));
  }),
];

/** `def` in each of its layouts, on the page and Reversed, with each choice of its others in turn. */
function rowsOf({ fields: { variant, colors, ...others }, ratings }: ComponentDef): Values[] {
  const each = (field: ComponentDef["fields"][string] | undefined, name: string) =>
    field === undefined ? [{}] : choicesOf({ [name]: field }).slice(1);
  return each(variant, "variant").flatMap((layout) =>
    each(colors, "colors").flatMap((palette) =>
      choicesOf(others, ratings).map((own) => ({ ...own, ...palette, ...layout })),
    ),
  );
}

/** Each card in a row that holds its kind, however the row is set, and each element alone. */
function* placed(): Generator<{ node: NodeDoc; row: NodeDoc | undefined }> {
  for (const [type, def] of Object.entries(library.components)) {
    if ((def.place ?? "element") === "element") {
      for (const own of choicesOf(def.fields, def.ratings)) {
        yield { node: testNode(type, "it", { ...def.defaults, ...own }), row: undefined };
      }
    }
    for (const [slot, field] of Object.entries(def.fields)) {
      if (field.kind !== "slot") continue;
      for (const held of field.allow ?? []) {
        const card = library.components[held];
        if (card?.place !== "child") continue;
        for (const set of rowsOf(def)) {
          for (const own of choicesOf(card.fields, card.ratings)) {
            const node = testNode(held, "it", { ...card.defaults, ...written(card), ...own });
            const row = testNode(type, "row", { ...def.defaults, ...set, [slot]: [node] });
            yield { node, row };
          }
        }
      }
    }
  }
}

// A test for each layout of each section, and each element, as all together are near the time a
// test has, and so were the layouts of Testimonials.
const KINDS = [
  ...Map.groupBy(placed(), ({ node, row }) =>
    typeof row?.props.variant === "string"
      ? `${row.type} (${row.props.variant})`
      : (row ?? node).type,
  ),
];

it.each(KINDS)("%s says when it flips, and a turned card has no faint text", (_type, cases) => {
  const window = openWindow();
  for (const { node, row } of cases) {
    const what = `${JSON.stringify(node)} in ${JSON.stringify(row?.props)}`;
    const html = drawn([row ?? node], window);
    const says = ownSurfaceOf(facts, node, row) === "flipped";
    // In the row only: a Reversed section carries the other palette itself, on its outer element.
    const within = row === undefined ? html : html.firstElementChild;
    // The other palette: the reversed one on the page, the page's in a Reversed section (#1592).
    const other =
      row?.props.colors === "inverse"
        ? `.${PAGE_PALETTE_CLASS}`
        : `[data-theme="${INVERSE_THEME}"]`;
    expect(within?.querySelector(other) != null, what).toBe(says);
    for (const card of html.querySelectorAll(`.${TURNED_CARD_CLASS}`)) {
      // Neither a fade nor the main colour can be read on all three colours (`cardColours`). A mark
      // is in the main colour on paper, which has no Background (#2979).
      const faint = [...card.querySelectorAll("*")].filter((each) =>
        /(?:^|[ :])(?<!print:)(?:text-primary|opacity-\d+|text-[\w-]+\/\d+)(?: |$)/.test(
          each.getAttribute("class") ?? "",
        ),
      );
      expect(
        faint.map((each) => each.outerHTML),
        what,
      ).toEqual([]);
    }
  }
});

it("reaches a card flipped, and one turned, by a setting of its row that isn't the layout", () => {
  const window = openWindow();
  const example = KINDS.find(([kind]) => kind === "TurningCards (list)")?.[1] ?? [];
  // Each by that setting alone: the card doesn't stand out, and the list layout turns none.
  const by = (setting: string, found: string) =>
    example.filter(
      ({ node, row }) =>
        row?.props[setting] === true &&
        node.props.featured !== true &&
        drawn([row], window).querySelector(found) !== null,
    ).length;
  expect(by("reversed", `[data-theme="${INVERSE_THEME}"]`)).toBeGreaterThan(0);
  expect(by("turned", `.${TURNED_CARD_CLASS}`)).toBeGreaterThan(0);
});
