import { CARD_TURN_COLORS, CARD_TURNS_CLASS, type NodeDoc } from "@webforge/model";
import { AA_TEXT, contrastRatio, inverseColors, THEME_PRESETS } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { turningCardsComponents } from "./card-colours.example.js";
import { cardColours } from "./card-colours.js";
import { siteLibrary } from "./catalogue/index.js";
import { catalogueOf } from "./catalogue-of.js";
import { withComponents } from "./define.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

/** The example section with one card, of `values`, in `layout`, as the export draws it. */
function drawn(
  values: Readonly<Record<string, unknown>> = {},
  layout = "cards",
  section: Readonly<Record<string, unknown>> = {},
) {
  const { TurningCards, TurningCard } = turningCardsComponents;
  const card: NodeDoc = {
    type: "TurningCard",
    props: { ...TurningCard.defaults, ...values, id: "card" },
  };
  return renderNodesToHtml(
    [
      {
        type: "TurningCards",
        props: {
          ...TurningCards.defaults,
          ...section,
          variant: layout,
          items: [card],
          id: "cards",
        },
      },
    ],
    { components: turningCardsComponents },
    EDITOR_RENDER_CONTEXT,
  );
}

describe("cardColours (#1641)", () => {
  it("leaves a card that takes no turn as cards draw today", () => {
    expect(cardColours(false, "surface")).toEqual({
      card: "bg-base-200",
      mark: "text-primary",
      muted: "opacity-80",
      button: "",
      ground: "surface",
    });
    const html = drawn({}, "list");
    expect(html).not.toContain(CARD_TURNS_CLASS);
    expect(html).not.toContain("wf-turned-card");
    expect(html).toContain('<p class="text-small opacity-80">From £2.50</p>');
  });

  it("doesn't fade a plain card's small line in a text colour the person chose for the section", () => {
    const FADED = '<p class="text-small opacity-80">From £2.50</p>';
    const FULL = '<p class="text-small">From £2.50</p>';
    const photo = { backgroundImage: { mediaId: "photo", alt: "" }, backgroundOverlay: "neutral" };
    for (const section of [{ lookColor: "primary" }, { ...photo, lookColor: "primary" }]) {
      expect(drawn({}, "list", section)).toContain(FULL);
    }
    // A background of the section's own is behind the card, whose text is the page's colour.
    expect(drawn({}, "list", { lookBackground: "accent" })).toContain(FADED);
    // Nor does the colour reach into a card in the other palette, which sets its own.
    expect(drawn({ featured: true }, "list", { lookColor: "primary" })).toContain(FADED);
  });

  it("draws all of a turned card in its text's colour, at full strength", () => {
    const html = drawn();
    expect(html).toContain(CARD_TURNS_CLASS);
    const card = html.slice(html.lastIndexOf("site-turning-card "));
    expect(card).toContain("wf-turned-card");
    // Neither Brand, which its mark is in today, nor a fade can be read on all three colours.
    expect(card).not.toMatch(/\btext-primary\b|\bopacity-|\bbg-base-/);
    expect(card).toContain('<p class="text-small">From £2.50</p>');
    expect(card).toContain("btn-outline btn-primary [--btn-color:var(--wf-turn-text,");
  });

  it("tells the catalogue which cards take a turn, for Site Check and the colour field", () => {
    const library = withComponents(siteLibrary, turningCardsComponents);
    expect(catalogueOf(library).TurningCard?.ownSurface).toEqual([
      { draws: "flipped", when: { featured: true } },
      { draws: "flipped", whenParent: { reversed: true } },
      { draws: "turns", whenParent: { variant: "cards" } },
      { draws: "turns", whenParent: { turned: true } },
    ]);
  });

  it("leaves a card that stands out to its own colours, on no turn", () => {
    const html = drawn({ featured: true });
    expect(html).not.toContain("wf-turned-card");
    expect(html).toContain('bg-base-100 text-base-content" data-theme="wf_inverse"');
  });

  it("can be read in every theme, page and reversed, in each colour it takes", () => {
    for (const theme of THEME_PRESETS) {
      for (const colors of [theme.colors, inverseColors(theme)]) {
        for (const role of CARD_TURN_COLORS) {
          expect(
            contrastRatio(colors[`${role}-content`], colors[role]),
            `${theme.preset}: ${role}`,
          ).toBeGreaterThanOrEqual(AA_TEXT);
        }
      }
    }
  });
});
