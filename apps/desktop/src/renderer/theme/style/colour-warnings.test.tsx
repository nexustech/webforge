// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import type { EditorLevel } from "@webforge/editor-ui";
import { atLevel } from "@webforge/editor-ui/simple-mode";
import type { CollectionId, PageId } from "@webforge/model";
import { testNode, testSite } from "@webforge/model/testing";
import { SITE_CHECK_RULES } from "@webforge/site-check";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { themePreset } from "@webforge/themes";
import { afterEach, describe, expect, it } from "vitest";
import { sessionWith } from "../../testing/fixtures.js";
import { StyleGroups } from "./StyleGroups.js";

afterEach(cleanup);

const contrast = SITE_CHECK_RULES.find((rule) => rule.id === "contrast");

/** Greys for Accent: about 4:1 on the page, enough for large text only, and about 2:1, for none. */
const MIDDLING = { l: 0.6, c: 0, h: 0 };
const FAINT = { l: 0.78, c: 0, h: 0 };

/**
 * What the Edit panel's fields, in *Style this ‹kind›…*, and Site Check each say of an element of
 * `type` with `props`, selected on a page of its own, with Accent as `accent`: the contrast and
 * what it needs, from the panel's words in Advanced mode.
 */
function said(
  type: string,
  props: Readonly<Record<string, unknown>>,
  accent = MIDDLING,
  level: EditorLevel = "advanced",
) {
  const theme = themePreset("high-contrast-rounded");
  if (theme === undefined) throw new Error("no theme");
  const node = testNode(type, "it", { ...CATALOGUE[type]?.defaults, ...props });
  const section = CATALOGUE[type]?.place === "section";
  const site = testSite([section ? node : testNode("Section", "s", { content: [node] })], {
    theme: { ...theme, colors: { ...theme.colors, secondary: accent } },
  });
  const session = sessionWith(site);
  session.select("it");
  render(<StyleGroups session={session} />, { wrapper: atLevel(level) });
  const warnings = screen.queryAllByText(/^Hard to/).map((each) => each.textContent ?? "");
  const checked = (contrast?.check({ site, catalogue: CATALOGUE }) ?? [])
    .filter(({ place }) => place.kind === "element")
    .map(({ values }) => ({
      ratio: Math.floor(Number(values?.ratio) * 10) / 10,
      needed: values?.required,
    }));
  const panel = warnings.map((words) => {
    const [ratio, needed] = [...words.matchAll(/(\d+(?:\.\d+)?):1/g)].map(([, n]) => Number(n));
    return { ratio, needed };
  });
  cleanup();
  return { warnings, panel, checked };
}

describe("a colour field's warning and Site Check's (#2945)", () => {
  it("say the same of a title, a subtitle, a text and an icon", () => {
    const cases = [
      ["TextSection", { lookTitleColor: "secondary" }, []],
      ["TextSection", { lookTitleColor: "secondary", lookSize: "body" }, [4.5]],
      ["TextSection", { lookSubtitleColor: "secondary" }, [4.5]],
      ["TextSection", { lookSubtitleColor: "secondary", lookSubtitleSize: "h1" }, []],
      ["TextSection", { lookColor: "secondary" }, [4.5]],
      ["TextSection", { lookColor: "secondary", lookBackground: "base-200" }, [4.5]],
      ["Hero", { lookTitleColor: "secondary" }, []],
      // It draws no subtitle.
      ["Faq", { lookSubtitleColor: "secondary" }, []],
      ["Text", { lookColor: "secondary" }, [4.5]],
    ] as const;
    for (const [type, props, needed] of cases) {
      const { panel, checked } = said(type, props);
      expect(panel, `${type} ${JSON.stringify(props)}`).toEqual(checked);
      expect(checked.map((each) => each.needed)).toEqual(needed);
    }
    // Too faint for large text too.
    for (const [type, props] of [
      ["TextSection", { lookTitleColor: "secondary" }],
      ["Hero", { lookTitleColor: "secondary" }],
    ] as const) {
      const { panel, checked } = said(type, props, FAINT);
      expect(checked.map((each) => each.needed)).toEqual([3]);
      expect(panel).toEqual(checked);
    }
  });

  it("are on the ground a section's layout draws, not always the page (#2935)", () => {
    const banner = { variant: "banner" };
    const cases = [
      // The colour a dark banner draws its title in, and the band's own.
      ["CallToAction", { ...banner, lookTitleColor: "neutral-content" }, 0],
      ["CallToAction", { ...banner, lookTitleColor: "neutral" }, 1],
      ["CallToAction", { ...banner, lookTitleColor: "neutral", lookBackground: "base-100" }, 0],
      ["CallToAction", { ...banner, lookTitleColor: "base-content", colors: "inverse" }, 0],
      ["AnnouncementBar", { lookColor: "base-content" }, 1],
      ["Hero", { variant: "background", lookTitleColor: "neutral" }, 1],
      ["Newsletter", { lookColor: "secondary" }, 1],
    ] as const;
    for (const [type, props, count] of cases) {
      const { panel, checked } = said(type, props);
      expect(checked, `${type} ${JSON.stringify(props)}`).toHaveLength(count);
      expect(panel, `${type} ${JSON.stringify(props)}`).toEqual(checked);
    }
  });

  it("are on a gradient's harder end for text on it", () => {
    const { warnings, panel, checked } = said("TextSection", {
      lookSubtitleColor: "secondary",
      lookGradientDirection: "toRight",
      lookGradientFrom: "base-100",
      lookGradientTo: "secondary",
    });
    expect(warnings).toEqual([expect.stringMatching(/^Hard to read on the gradient/)]);
    expect(panel).toEqual(checked);
  });

  it("are silent on every colour that's no text's, in Simple and Advanced", () => {
    for (const level of ["simple", "advanced"] as const) {
      const { warnings, checked } = said(
        "TextSection",
        {
          lookBackground: "base-200",
          lookGradientDirection: "toRight",
          lookGradientFrom: "base-100",
          lookGradientTo: "base-300",
          lookBorder: "thin",
          lookBorderColor: "base-300",
          lookHoverColor: "base-200",
        },
        MIDDLING,
        level,
      );
      expect(warnings, level).toEqual([]);
      expect(checked, level).toEqual([]);
    }
  });

  it("are on an element's own background in a Blog's design, not the page", () => {
    const theme = themePreset("light");
    if (theme === undefined) throw new Error("no theme");
    const text = testNode("Text", "it", { ...CATALOGUE.Text?.defaults, lookColor: "neutral" });
    const section = testNode("Section", "s", { content: [text], lookBackground: "neutral" });
    const site = testSite([], { theme });
    const blog = "blog000000000000" as CollectionId;
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const post = "post000000000000" as PageId;
    site.collections[blog] = {
      id: blog,
      preset: "blog",
      name: "Blog",
      folder: "blog",
      fields: [],
      design: { before: [section], after: [] },
    };
    site.pages[post] = {
      ...structuredClone(home),
      id: post,
      slug: "spring",
      folder: "blog",
      title: "Spring",
      collection: blog,
    };
    site.pageOrder.push(post);
    const session = sessionWith(site, post);
    session.select("it");
    render(<StyleGroups session={session} />, { wrapper: atLevel("advanced") });
    expect(screen.queryAllByText(/^Hard to read/)).toHaveLength(1);
  });
});
