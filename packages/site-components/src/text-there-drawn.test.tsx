import type { NodeDoc } from "@webforge/model";
import { GROUNDS, OWN_GROUNDS } from "@webforge/model/testing";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { CATALOGUE } from "./catalogue-data.js";
import { siteNode as node } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import { DEVICES } from "./responsive-classes.js";
import type * as Around from "./text-around.js";
import { textDownTo } from "./text-around.js";

// What's said of a text (`textDownTo`, from the catalogue's data) against what the library's own
// drawing passes down (#3026), on each device, at rest and hovered: every section in each of its
// layouts and every element, on each of the grounds e2e/export/text-there.spec.ts draws in a browser.
// The Header and the Footer pass nothing down, so only that one checks them.

const told = vi.hoisted(() => ({ texts: [] as unknown[] }));

vi.mock("./box-text.js", async (original) => {
  const actual = await original<typeof import("./box-text.js")>();
  const Told = ({ children }: { readonly children?: ReactNode }) => {
    told.texts.push(actual.textAround());
    return children;
  };
  return {
    ...actual,
    SectionBoxText: ({ texts, children }: Parameters<typeof actual.SectionBoxText>[0]) => (
      <actual.SectionBoxText texts={texts}>
        <Told>{children}</Told>
      </actual.SectionBoxText>
    ),
    ElementBoxText: ({ values, children }: Parameters<typeof actual.ElementBoxText>[0]) => (
      <actual.ElementBoxText values={values}>
        <Told>{children}</Told>
      </actual.ElementBoxText>
    ),
  };
});

type Props = Readonly<Record<string, unknown>>;

/** What only shows on hovering, on one device or as text, beside the grounds at rest. */
const ALL_GROUNDS: readonly Props[] = [
  ...Object.values(GROUNDS),
  { lookHoverColor: "primary" },
  { lookHoverColor: "accent/20", lookBackground: "primary" },
  { lookBackground: { $responsive: { mobile: "primary", desktop: "default" } } },
  { lookColor: "accent" },
  { lookColor: "accent", lookBackground: "primary" },
];
const facts = {
  componentOf: (type: string) => CATALOGUE[type],
  valuesOf: (each: NodeDoc) => each.props,
};

/** What the drawing passes down inside the `at`th of the nodes round the last, on each device. */
function drawnIn(top: NodeDoc, at: number): Around.TextsAround | undefined {
  told.texts = [];
  renderNodesToHtml([top], siteLibrary, EDITOR_RENDER_CONTEXT);
  return told.texts[at] as Around.TextsAround | undefined;
}

/** Expects what's said of the last of `nodes`, each holding the next, to be what's drawn. */
function expectSaid(nodes: readonly NodeDoc[], at = nodes.length - 1): void {
  const [top] = nodes;
  if (top === undefined) throw new Error("No nodes");
  const drawn = drawnIn(top, at);
  for (const device of DEVICES) {
    const { palette: _, ...said } = textDownTo(nodes, facts, device);
    expect(said, `${JSON.stringify(nodes.at(-1))} in ${top.type}, on ${device}`).toEqual(
      drawn?.[device],
    );
  }
}

const COLOURS = ["page", "inverse"] as const;

describe("what's said of a text, as it's drawn", () => {
  const sections = Object.entries(siteLibrary.components).filter(
    ([, { place }]) => place === "section",
  );

  it.each(sections)("in a %s, in each layout, on every ground", (type, def) => {
    const layout = def.fields.variant;
    const layouts = layout?.kind === "select" ? layout.options.map(({ value }) => value) : [""];
    for (const variant of layouts) {
      for (const colors of COLOURS) {
        for (const ground of ALL_GROUNDS) {
          expectSaid([
            node(type, { ...def.defaults, ...(variant && { variant }), ...ground, colors }),
          ]);
        }
      }
    }
  });

  /** Those that draw nothing until they're filled in, or hold nothing: none has a text of its own. */
  const EMPTY = [
    "Image",
    "Spacer",
    "Divider",
    "SocialLinks",
    "EmbedVideo",
    "EmbedMap",
    "PostTags",
    "ShareButtons",
  ];
  const elements = Object.entries(siteLibrary.components).filter(
    ([, { place = "element", fields }]) => place === "element" && "lookBackground" in fields,
  );

  it("is of every element but those that hold nothing", () => {
    const holding = elements.filter(([type, { defaults }]) => {
      const element = node(type, defaults);
      return drawnIn(node("Section", { content: [element] }), 1) !== undefined;
    });
    const without = elements.filter((each) => !holding.includes(each)).map(([type]) => type);
    expect(without).toEqual(EMPTY);
  });

  it.each(elements.filter(([type]) => !EMPTY.includes(type)))(
    "in a %s with a Background, on every ground",
    (type, def) => {
      for (const ground of ALL_GROUNDS) {
        for (const own of [
          ...OWN_GROUNDS,
          { lookHoverColor: "primary" },
          { lookColor: "accent" },
        ]) {
          const element = node(type, { ...def.defaults, ...own });
          expectSaid([node("Section", { ...ground, content: [element] }), element]);
        }
      }
    },
  );

  it("in a column of columns", () => {
    for (const ground of ALL_GROUNDS) {
      const heading = node("Heading", { lookBackground: "secondary/30" });
      const column = node("Column", { content: [heading] });
      const columns = node("Columns", { ...ground, columns: [column] });
      const section = node("Section", { lookBackground: "primary", content: [columns] });
      expectSaid([section, columns, column, heading], 2);
    }
  });
});
