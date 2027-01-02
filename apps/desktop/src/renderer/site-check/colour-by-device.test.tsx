// @vitest-environment happy-dom

import { act, cleanup, render, screen } from "@testing-library/react";
import { type FieldSpec, fieldOff } from "@webforge/editor-ui";
import { atLevel } from "@webforge/editor-ui/simple-mode";
import { type Breakpoint, type NodeDoc, type Responsive, resolveResponsive } from "@webforge/model";
import { perDevice, testNode } from "@webforge/model/testing";
import { type Finding, runRule, SITE_CHECK_RULES } from "@webforge/site-check";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { colourField } from "../fields/index.js";
import { sessionWith } from "../testing/fixtures.js";
import { describeDetail } from "./describe.js";

// The Edit panel and Site Check say the same of a colour, on each device (#3031, #3065, #3078).

afterEach(cleanup);

type Look = Readonly<Record<string, unknown>>;
const FIELD: FieldSpec<"color"> = { kind: "color", label: "Colour", options: [] };
const FIELDS = ["lookColor", "lookTitleColor", "lookSubtitleColor", "lookBackground"];
const ALL = [...FIELDS, "lookHoverColor"];
const [WHITE, BLACK, PALE] = ["[#ffffff]", "[#000000]", "[#eeeeee]"];
const [DARK, GREY] = ["[#222222]", "[#888888]"];
const story = (look: Look) =>
  testNode("TextSection", "s", { title: "Our story", text: "<p>Since 1990</p>", ...look });
const holding = (look: Look, ...content: NodeDoc[]) =>
  testNode("Section", "s", { ...look, content });
const words = (look: Look = {}) => testNode("Text", "t", { text: "<p>Open late</p>", ...look });

function sessionOn(node: NodeDoc) {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  home.doc.content = [node];
  return sessionWith(site);
}

/** Draws the colour field `name` of what's selected, in Advanced mode, with `value`. */
function draw(session: ReturnType<typeof sessionOn>, name: string, value: unknown) {
  const Field = colourField({ session, toOwn: undefined });
  render(
    <Field
      id="field"
      labelId="label"
      name={name}
      field={FIELD}
      value={value}
      onChange={vi.fn()}
      onCommit={vi.fn()}
      {...fieldOff(undefined)}
    />,
    { wrapper: atLevel("advanced") },
  );
}

/** What the warning under each colour field of `id` says on `viewed`, by the field's name. */
function panel(node: NodeDoc, viewed: Breakpoint, id = "s"): Record<string, string> {
  const session = sessionOn(node);
  session.select(id);
  session.setViewport(viewed);
  const held = id === "s" ? node : (node.props.content as NodeDoc[])[0];
  return Object.fromEntries(
    ALL.flatMap((name) => {
      const value = held?.props[name] as Responsive<unknown>;
      if (value === undefined) return [];
      draw(session, name, resolveResponsive(value, viewed));
      const said = screen.queryByText(/hard to read/i)?.textContent;
      cleanup();
      return said == null ? [] : [[name, said]];
    }),
  );
}

/** Site Check's rows for `id`, and what each says. */
function rows(node: NodeDoc, id = "s") {
  const site = sessionOn(node).history.document.getState();
  const rule = SITE_CHECK_RULES.find((each) => each.id === "contrast");
  if (rule === undefined) throw new Error("No contrast rule");
  const isHere = ({ place }: Finding) => place.kind === "element" && place.nodeId === id;
  return runRule(rule, { site, catalogue: siteLibrary.components as never })
    .filter((each) => isHere(each) && each.waitsFor === undefined)
    .map((each) => ({
      field: ALL.find((name) => each.key.split("/").includes(name)) ?? each.key,
      says: describeDetail(each, site, siteLibrary, true) ?? "",
      device: each.place.kind === "element" ? each.place.devices?.[0] : undefined,
    }));
}

const PART = /\b(title|subtitle)\b/i;
const ONLY = /^On [a-z ]+ only\./;

/** Each colour that falls short, with the fields that say so, which part, and on which devices only. */
const CASES: readonly (readonly [
  name: string,
  node: NodeDoc,
  expected: Readonly<Record<string, readonly [part?: string | undefined, only?: string]>>,
])[] = [
  [
    "a white title on black, pale when hovered",
    story({ lookTitleColor: WHITE, lookBackground: BLACK, lookHoverColor: PALE, text: "" }),
    { lookHoverColor: ["title"] },
  ],
  [
    "the same for a subtitle",
    story({ lookSubtitleColor: WHITE, lookBackground: BLACK, lookHoverColor: PALE, title: "" }),
    { lookHoverColor: ["subtitle"] },
  ],
  [
    "the same title, dark when hovered",
    story({ lookTitleColor: WHITE, lookBackground: BLACK, lookHoverColor: DARK, text: "" }),
    {},
  ],
  [
    "a dark title on black, pale when hovered",
    story({ lookTitleColor: DARK, lookBackground: BLACK, lookHoverColor: PALE, text: "" }),
    { lookTitleColor: [] },
  ],
  [
    "a white title on white, pale when hovered",
    story({ lookTitleColor: WHITE, lookBackground: WHITE, lookHoverColor: PALE, text: "" }),
    { lookTitleColor: [], lookHoverColor: ["title"] },
  ],
  [
    "a title for tablets only, lost when hovered",
    story({
      lookTitleColor: perDevice(DARK, DARK, WHITE),
      lookBackground: perDevice(WHITE, WHITE, BLACK),
      lookHoverColor: PALE,
      text: "",
    }),
    { lookHoverColor: ["title", "On tablets only."] },
  ],
  [
    "a hover colour for tablets only",
    story({
      lookTitleColor: WHITE,
      lookBackground: BLACK,
      lookHoverColor: perDevice(DARK, DARK, PALE),
      text: "",
    }),
    { lookHoverColor: ["title", "On tablets only."] },
  ],
  [
    "a hover colour for phones only, which never show one",
    story({
      lookTitleColor: WHITE,
      lookBackground: BLACK,
      lookHoverColor: perDevice(DARK, PALE),
      text: "",
    }),
    {},
  ],
  [
    "a title larger on phones, where its colours are nearer",
    story({
      lookTitleColor: WHITE,
      lookBackground: perDevice(BLACK, GREY),
      lookSize: perDevice("body", "h1"),
      text: "",
    }),
    {},
  ],
  [
    "a title smaller on phones, in the same colours",
    story({
      lookTitleColor: WHITE,
      lookBackground: GREY,
      lookSize: perDevice("h1", "body"),
      text: "",
    }),
    { lookTitleColor: [undefined, "On phones only."] },
  ],
  [
    "a section in Reversed colours",
    story({ colors: "inverse", lookTitleColor: "base-100", lookHoverColor: "base-100", text: "" }),
    { lookTitleColor: [], lookHoverColor: ["title"] },
  ],
  [
    "a Background for phones only, under a Text colour",
    holding({ lookBackground: perDevice("theme", BLACK), lookColor: DARK }, words()),
    { lookColor: [undefined, "On phones only."] },
  ],
  [
    "one for tablets only",
    holding({ lookBackground: perDevice("theme", "theme", BLACK), lookColor: DARK }, words()),
    { lookColor: [undefined, "On tablets only."] },
  ],
  [
    "one for both",
    holding({ lookBackground: perDevice("theme", undefined, BLACK), lookColor: DARK }, words()),
    { lookColor: [undefined, "On phones and tablets only."] },
  ],
  [
    "a Text colour lost while only its section is hovered, and not the box it's in",
    holding(
      { lookColor: WHITE, lookBackground: BLACK, lookHoverColor: PALE },
      testNode("Columns", "c", {
        lookHoverColor: BLACK,
        columns: [testNode("Column", "k", { content: [words()] })],
      }),
    ),
    { lookHoverColor: [] },
  ],
];

describe("what's hard to read by a section's colours", () => {
  it.each(CASES)("is the same in the panel as in Site Check: %s", (_name, node, expected) => {
    const said = (text: string) => [PART.exec(text)?.[0].toLowerCase(), ONLY.exec(text)?.[0]];
    const fields = Object.fromEntries(
      Object.entries(expected).map(([field, [part, only]]) => [field, [part, only]]),
    );
    const shown = Object.entries(panel(node, "desktop")).map(([field, text]) => [
      field,
      said(text),
    ]);
    expect(Object.fromEntries(shown), "the panel").toEqual(fields);
    const found = rows(node).map(({ field, says }) => [field, said(says)]);
    expect(Object.fromEntries(found), "Site Check").toEqual(fields);
    // Where Site Check's link shows it, the panel says it there, with nothing more to say.
    for (const { field, device } of rows(node)) {
      const there = panel(node, device ?? "desktop")[field];
      expect(there, field).toBeDefined();
      expect(there).not.toMatch(ONLY);
    }
  });
});

describe("the panel, with the site shown on another device than the fault's", () => {
  it("measures a colour on what's behind it on that device", () => {
    // Dark text reads on a computer's white, and on a phone it's on black; and the other way round.
    const node = holding({ lookBackground: perDevice(WHITE, BLACK), lookColor: DARK }, words());
    expect(panel(node, "mobile").lookColor).toMatch(/^Hard to read/);
    const other = holding({ lookBackground: perDevice(BLACK, WHITE), lookColor: DARK }, words());
    expect(panel(other, "desktop").lookColor).toMatch(/^Hard to read/);
    expect(panel(other, "mobile").lookColor).toMatch(
      /^On computers and tablets only\. Hard to read/,
    );
  });

  it("follows the device shown, with nothing else changed", () => {
    const session = sessionOn(
      holding({ lookBackground: perDevice("theme", BLACK), lookColor: DARK }, words()),
    );
    session.select("s");
    draw(session, "lookColor", DARK);
    const said = () => screen.getByText(/hard to read/i).textContent;
    expect(said()).toMatch(ONLY);
    act(() => session.setViewport("mobile"));
    expect(said()).not.toMatch(ONLY);
  });

  it("says of a colour when hovered, on a phone, that it's on the others", () => {
    const look = { lookTitleColor: WHITE, lookBackground: BLACK, lookHoverColor: PALE, text: "" };
    for (const each of [look, { ...look, lookBackground: perDevice(BLACK, DARK) }]) {
      expect(panel(story(each), "mobile").lookHoverColor).toMatch(
        /^On computers and tablets only\./,
      );
      expect(panel(story(each), "tablet").lookHoverColor).not.toMatch(ONLY);
    }
  });

  it("names every other set of devices", () => {
    const shown = (background: unknown, viewed: Breakpoint) =>
      ONLY.exec(
        panel(holding({ lookBackground: background, lookColor: DARK }, words()), viewed)
          .lookColor ?? "",
      )?.[0];
    expect(shown(perDevice(BLACK, undefined, WHITE), "mobile")).toBe("On computers only.");
    expect(shown(perDevice(BLACK, BLACK, WHITE), "tablet")).toBe("On computers and phones only.");
    expect(shown(perDevice(WHITE, BLACK), "tablet")).toBe("On phones only.");
    expect(shown(perDevice(WHITE, WHITE, BLACK), "mobile")).toBe("On tablets only.");
  });

  it("says a Heading's own on its Colour field alone, and its Background's for a phone", () => {
    const heading = (look: Look) =>
      holding({}, testNode("Heading", "h", { text: "Hours", ...look }));
    const chosen = heading({ lookColor: DARK, lookBackground: perDevice("theme", BLACK) });
    expect(Object.keys(panel(chosen, "desktop", "h"))).toEqual(["lookColor"]);
    expect(Object.keys(panel(chosen, "mobile", "h"))).toEqual(["lookColor"]);
  });
});
