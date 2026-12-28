import { type ColorRole, INVERSE_THEME } from "@webforge/model";
import { AA_TEXT, contrastRatio, inverseColors, THEME_PRESETS } from "@webforge/themes";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { smallLineField } from "./frame.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import { smallLineComponents } from "./small-line.example.js";
import { SmallLine, TextGroundContext } from "./typography.js";

/** The example section with `values`, as the export draws it. */
const drawn = (values: Readonly<Record<string, unknown>>) =>
  renderNodesToHtml(
    [
      {
        type: "SmallLines",
        props: { ...smallLineComponents.SmallLines.defaults, ...values, id: "lines" },
      },
    ],
    { components: smallLineComponents },
    {
      ...EDITOR_RENDER_CONTEXT,
      image: () => ({
        sources: [],
        src: "loaves.jpg",
        fallback: { type: "image/jpeg", srcset: "loaves.jpg 640w" },
        width: 640,
        height: 427,
        alt: "",
      }),
    },
  );
const FADED_NOTE = '<p class="mt-3 text-small opacity-80">No booking fee</p>';
const PLAIN_NOTE = '<p class="mt-3 text-small">No booking fee</p>';
const BRAND_EYEBROW =
  '<p class="mb-2 wf-eyebrow font-accent text-small text-primary">Since 1987</p>';
const PLAIN_EYEBROW = '<p class="mb-2 wf-eyebrow font-accent text-small">Since 1987</p>';

describe("smallLineField (#1640)", () => {
  it("is one line of plain text, typed in the Edit panel, with its section's own label", () => {
    expect(smallLineField("Note")).toEqual({ kind: "text", label: "Note" });
    expect(smallLineField("Note", "Under the button")).toEqual({
      kind: "text",
      label: "Note",
      help: "Under the button",
    });
  });
});

describe("SmallLine (#1640)", () => {
  it("draws nothing for an empty text, spaces or a section stored without one", () => {
    for (const text of ["", "  \n ", undefined]) {
      expect(renderToStaticMarkup(<SmallLine text={text} className="mt-4" />)).toBe("");
    }
    expect(drawn({ eyebrow: "", smallNote: " " })).not.toContain('<p class="m');
  });

  it("draws its text as it's written, trimmed, with no links or marks", () => {
    expect(renderToStaticMarkup(<SmallLine text=" Free <b>bread</b> " />)).toBe(
      '<p class="text-small opacity-80">Free &lt;b&gt;bread&lt;/b&gt;</p>',
    );
  });

  it("is faded, and an eyebrow in the main colour, on the page's surfaces, reversed too", () => {
    for (const values of [
      { variant: "plain" },
      { variant: "raised" },
      { variant: "plain", colors: "inverse" },
      { variant: "picture", overlayColor: "base", overlay: "60" },
      // A picture that's chosen but isn't behind the text in this layout.
      { variant: "plain", image: { mediaId: "loaves" } },
    ]) {
      const html = drawn(values);
      expect(html, JSON.stringify(values)).toContain(FADED_NOTE);
      expect(html, JSON.stringify(values)).toContain(BRAND_EYEBROW);
    }
    expect(drawn({ variant: "plain", colors: "inverse" })).toContain(INVERSE_THEME);
  });

  it("is never in the main colour on a dark band", () => {
    // Or in the layout for a picture without one, under Neutral.
    for (const values of [
      { variant: "banner" },
      { variant: "picture", overlayColor: "neutral", overlay: "60" },
    ]) {
      const html = drawn(values);
      expect(html, JSON.stringify(values)).toContain(FADED_NOTE);
      expect(html, JSON.stringify(values)).toContain(PLAIN_EYEBROW);
    }
  });

  it("is neither over a picture, nor on a background of the person's own", () => {
    for (const values of [
      { variant: "picture", image: { mediaId: "loaves" } },
      { variant: "picture", image: { mediaId: "loaves" }, colors: "inverse" },
      { variant: "plain", lookBackground: "primary" },
      { variant: "plain", lookGradientDirection: "toRight" },
      // In the layout for a picture without one, whatever its overlay leaves to see (#3026).
      ...["base", "neutral"].flatMap((overlayColor) =>
        ["0", "60"].flatMap((overlay) =>
          [
            { lookBackground: "primary/80" },
            { lookBackground: overlayColor === "base" ? "base-100" : "neutral" },
            {
              lookGradientDirection: "toRight",
              lookGradientFrom: overlayColor === "base" ? "base-100" : "neutral",
              lookGradientTo: "primary",
            },
            { lookHoverColor: "primary" },
          ].map((look) => ({ variant: "picture", overlay, overlayColor, ...look })),
        ),
      ),
      // Only when it's hovered: the text goes with that colour then (#2974).
      { variant: "plain", lookHoverColor: "primary" },
    ]) {
      const html = drawn(values);
      expect(html, JSON.stringify(values)).toContain(PLAIN_NOTE);
      expect(html, JSON.stringify(values)).toContain(PLAIN_EYEBROW);
    }
  });

  it("isn't faded in a text colour of the person's own, on one device or all", () => {
    for (const lookColor of [
      "primary",
      { $responsive: { desktop: "default", mobile: "accent" } },
    ]) {
      const html = drawn({ variant: "plain", lookColor });
      expect(html).toContain(PLAIN_NOTE);
      expect(html).toContain(PLAIN_EYEBROW);
    }
    expect(drawn({ variant: "plain", lookColor: "default" })).toContain(FADED_NOTE);
  });

  it("can be read on every ground, in every theme, page and reversed", () => {
    const SURFACES = ["base-100", "base-200", "base-300"] as const;
    // What each look's classes draw, so a change to one is measured: its colour and opacity.
    const shown = (look: "note" | "eyebrow", ground: "surface" | "band") => {
      const html = renderToStaticMarkup(
        <TextGroundContext value={ground}>
          <SmallLine text="Since 1987" look={look} />
        </TextGroundContext>,
      );
      const own: ColorRole = ground === "band" ? "neutral-content" : "base-content";
      return {
        color: html.includes("text-primary") ? ("primary" as const) : own,
        opacity: Number(/opacity-(\d+)/.exec(html)?.[1] ?? 100) / 100,
      };
    };
    for (const theme of THEME_PRESETS) {
      for (const colors of [theme.colors, inverseColors(theme)]) {
        for (const look of ["note", "eyebrow"] as const) {
          for (const [ground, backgrounds] of [
            ["surface", SURFACES],
            ["band", ["neutral"]],
          ] as const) {
            const { color, opacity } = shown(look, ground);
            for (const background of backgrounds) {
              expect(
                contrastRatio(colors[color], colors[background], opacity),
                `${theme.preset}: ${look} on ${background}`,
              ).toBeGreaterThanOrEqual(AA_TEXT);
            }
          }
        }
      }
    }
  });
});
