import type { NodeDoc, ThemeTokens } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { CATALOGUE, colourUseOf } from "@webforge/site-components/catalogue-data";
import { contrastNeeded, contrastOn, drawnColor, resolveColorRef } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { contrastRule } from "./rules/look.js";
import { findIn, presetNamed } from "./test-site.test-helper.js";

// A section's title and subtitle in a colour of their own, on its colour when hovered (#3065).

const studio = presetNamed("studio");
const [WHITE, BLACK, PALE, GREY] = ["[#ffffff]", "[#000000]", "[#eeeeee]", "[#888888]"] as const;
const tablets = (desktop: string, tablet: string) => ({ $responsive: { desktop, tablet } });
type Look = Readonly<Record<string, unknown>>;

const section = (look: Look, type = "TextSection", id = "s") =>
  testNode(type, id, { title: "Our story", text: "", lookBackground: BLACK, ...look });
const rowsIn = (nodes: readonly NodeDoc[], theme: ThemeTokens = studio) =>
  findIn(contrastRule, { ...testSite(nodes), theme })
    .filter(({ place }) => place.kind === "element")
    .map(({ key, values = {} }) => {
      const { part, device } = values;
      return [key.split("/").slice(1).join("/"), part, device].filter(Boolean).join(" ");
    });
const rows = (look: Look, type?: string) => rowsIn([section(look, type)]);

describe("a title and a subtitle with a colour of their own, hovered", () => {
  const TITLE = { lookTitleColor: WHITE };

  it("are said on the section's hovered colour where they can't be read on it", () => {
    expect(rows({ ...TITLE, lookHoverColor: PALE })).toEqual(["s/lookHoverColor/hovered title"]);
    const subtitle = { text: "<p>Since 1990</p>", lookSubtitleColor: WHITE };
    expect(rows({ ...subtitle, lookHoverColor: PALE })).toEqual([
      "s/lookHoverColor/hovered subtitle",
    ]);
    expect(rows({ ...TITLE, lookHoverColor: "[#222222]" })).toEqual([]);
  });

  it("have a row at rest too where they can't be read there, and only that where they can hovered", () => {
    expect(rows({ lookTitleColor: BLACK, lookHoverColor: PALE })).toEqual(["s/lookTitleColor"]);
    expect(rows({ ...TITLE, lookBackground: WHITE, lookHoverColor: PALE })).toEqual([
      "s/lookTitleColor",
      "s/lookHoverColor/hovered title",
    ]);
  });

  it("share the field's one row with the section's own text, the worst of them", () => {
    const text = { text: "<p>Since 1990</p>", lookHoverColor: PALE };
    expect(rows({ ...text, lookTitleColor: WHITE, lookColor: GREY })).toEqual([
      "s/lookHoverColor/hovered title",
    ]);
    expect(rows({ ...text, lookTitleColor: GREY, lookColor: WHITE })).toEqual([
      "s/lookHoverColor/hovered",
    ]);
  });

  it("need the contrast their size asks for", () => {
    const grey = { lookTitleColor: GREY, lookHoverColor: WHITE };
    expect(rows(grey)).toEqual([]);
    expect(rows({ ...grey, lookSize: "body" })).toEqual(["s/lookHoverColor/hovered title"]);
  });

  it("aren't said where they aren't drawn", () => {
    expect(rows({ ...TITLE, title: "", lookHoverColor: PALE })).toEqual([]);
    const off = { lookSubtitleColor: WHITE, showText: false, text: "<p>Since 1990</p>" };
    expect(rows({ ...off, lookHoverColor: PALE }, "Faq")).toEqual([]);
  });

  it("say so where it's on tablets only, and nothing on a phone, which has no pointer", () => {
    expect(rows({ ...TITLE, lookHoverColor: tablets("[#222222]", PALE) })).toEqual([
      "s/lookHoverColor/hovered/small title tablets",
    ]);
    const title = { lookTitleColor: tablets("[#111111]", WHITE), lookHoverColor: PALE };
    expect(rows({ ...title, lookBackground: tablets(WHITE, BLACK) })).toEqual([
      "s/lookHoverColor/hovered/small title tablets",
    ]);
    const onPhones = { $responsive: { desktop: "[#222222]", mobile: PALE } };
    expect(rows({ ...TITLE, lookHoverColor: onPhones })).toEqual([]);
  });

  it("are measured on what shows through a Hero's overlay", () => {
    const hero = { ...TITLE, variant: "background", overlayColor: "neutral", lookHoverColor: PALE };
    const under = (overlay: string) => rows({ ...hero, overlay }, "Hero");
    expect(under("0")).toEqual(["s/lookHoverColor/hovered title"]);
    expect(under("80")).toEqual([]);
  });

  it("aren't said in a Footer column, where a section's own colours aren't drawn", () => {
    const column = testNode("FooterColumn", "c", {
      content: [section({ ...TITLE, lookHoverColor: PALE })],
    });
    const site = testSite([]);
    const inFooter = (look: Look) => ({
      ...site,
      theme: studio,
      layout: { ...site.layout, footer: [testNode("Footer", "f", { ...look, columns: [column] })] },
    });
    for (const look of [{}, { lookHoverColor: PALE }]) {
      const found = findIn(contrastRule, inFooter(look));
      expect(found.filter(({ key }) => key.includes("/s/lookHoverColor"))).toEqual([]);
    }
  });

  it("are on the page's colour through a faint one, in a striped place too", () => {
    const striped: ThemeTokens = {
      ...studio,
      sections: { ...studio.sections, rhythm: "alternating" },
      colors: { ...studio.colors, "base-200": { l: 0.2, c: 0, h: 0 } },
    };
    const faint = { ...TITLE, lookHoverColor: "primary/10" };
    const nodes = ["one", "two"].map((id) => section(faint, "TextSection", id));
    expect(rowsIn(nodes, striped)).toEqual([
      "one/lookHoverColor/hovered title",
      "two/lookHoverColor/hovered title",
    ]);
  });
});

describe("every section with a title's or a subtitle's colour", () => {
  const PARTS = [
    ["lookTitleColor", (def: Def) => def.titleField ?? def.mainHeading?.field],
    ["lookSubtitleColor", (def: Def) => def.subtitleField],
  ] as const;
  type Def = (typeof CATALOGUE)[string];
  const kinds = Object.entries(CATALOGUE).filter(([, { fields }]) =>
    Object.hasOwn(fields, "lookTitleColor"),
  );
  const REFS = ["primary", "base-content", "base-100", "[#ffffff]", "[#111111]"];

  it("has a row exactly where the two colours can't be read together", () => {
    expect(kinds.length).toBeGreaterThanOrEqual(20);
    const wrong: string[] = [];
    let hard = 0;
    for (const [type, def] of kinds) {
      for (const [field, nameOf] of PARTS) {
        const name = nameOf(def);
        if (name === undefined) continue;
        for (const colors of ["default", "inverse"] as const) {
          const palette = colors === "inverse" ? "inverse" : "colors";
          for (const text of REFS) {
            for (const on of REFS) {
              const values = { ...def.defaults, [name]: "Words", showText: true, colors };
              const use = colourUseOf(def, field, values);
              const ink = resolveColorRef(studio, text, "mark", palette);
              const ground = resolveColorRef(studio, on, "ground", palette);
              if (ink === undefined || ground === undefined) throw new Error(`${text} on ${on}`);
              const ratio = contrastOn(
                { colours: [drawnColor(ground.color)] },
                drawnColor(ink.color),
              );
              const isHard = use !== undefined && ratio < contrastNeeded(studio, use.styles);
              const look = { ...values, [field]: text, lookHoverColor: on };
              const found = rowsIn([testNode(type, "s", look)]).some((row) =>
                row.endsWith(field === "lookTitleColor" ? " title" : " subtitle"),
              );
              if (isHard) hard += 1;
              if (found !== isHard) wrong.push(`${type} ${field} ${colors}: ${text} on ${on}`);
            }
          }
        }
      }
    }
    expect(hard).toBeGreaterThan(500);
    expect(wrong).toEqual([]);
  });
});
