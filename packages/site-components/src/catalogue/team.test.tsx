import { t } from "@webforge/i18n/components";
import { describe, expect, it } from "vitest";
import { CARD_ROWS } from "../card-rows.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext, ResolvedImage } from "../schema.js";

const photo: ResolvedImage = {
  src: "media/sam.jpg",
  sources: [],
  fallback: { type: "image/jpeg", srcset: "media/sam.jpg 400w" },
  width: 400,
  height: 400,
  alt: "Sam in the workshop",
};

/** What the export gives, with one photo in Media. */
const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "sam" ? photo : null),
};

/** The Team section with `props` over its defaults, as the export renders it. */
const render = (props: Record<string, unknown> = {}) => renderComponent("Team", props, context);

/** Sam, with a photo, and `props` over that. */
const sam = (props: Record<string, unknown> = {}) => [
  {
    type: "TeamMember",
    props: { id: "sam", name: "Sam", role: "Joiner", photo: { mediaId: "sam" }, ...props },
  },
];

describe("the Team section", () => {
  it("renders with its starter text and three people, as the Add panel places it", () => {
    const doc = pageOf(render());

    expect(doc.querySelector(".site-team h2")?.textContent).toBe(t("starter.teamTitle"));
    const people = doc.querySelectorAll(".site-team-member");
    expect(people).toHaveLength(3);
    for (const person of people) {
      expect(person.querySelector("h3")?.textContent).toBe(t("starter.teamMemberName"));
      expect(person.textContent).toContain(t("starter.teamMemberRole"));
      // No photo yet: no image.
      expect(person.querySelector("img")).toBeNull();
    }
  });

  it("lays its people out as cards, round photos or a list", () => {
    const cards = pageOf(render({ variant: "cards", items: sam() }));
    const round = pageOf(render({ variant: "round", items: sam() }));
    const list = pageOf(render({ variant: "list", items: sam() }));

    expect(cards.querySelector(".site-team-member")?.className).toContain("bg-base-200");
    expect(cards.querySelector(".site-team-member img")?.className).toContain("aspect-square");
    expect(round.querySelector(".site-team-member")?.className).toContain("text-center");
    expect(round.querySelector(".site-team-member img")?.className).toContain("rounded-full");
    expect(round.querySelector(".flex-wrap")?.className).toBe(CARD_ROWS.twoFourGap10);
    expect(list.querySelector(".site-team-member")?.className).toContain("items-start");
    expect(list.querySelector(".flex-wrap")?.className).toBe(CARD_ROWS.twoGap8);
  });

  it("shows a photo with its alt text here, else Media's, and nothing for one gone", () => {
    const own = pageOf(render({ items: sam({ photo: { mediaId: "sam", alt: "Sam smiling" } }) }));
    const media = pageOf(render({ items: sam() }));
    const gone = pageOf(render({ items: sam({ photo: { mediaId: "gone" } }) }));

    expect(own.querySelector(".site-team-member img")?.getAttribute("alt")).toBe("Sam smiling");
    expect(media.querySelector(".site-team-member img")?.getAttribute("alt")).toBe(
      "Sam in the workshop",
    );
    expect(gone.querySelector(".site-team-member img")).toBeNull();
  });

  it("grows every card under the pointer when the section says so, and none unless it does", () => {
    const plain = pageOf(render({ items: sam() }));
    const growing = pageOf(render({ hover: "grow" }));

    expect(plain.querySelector(".site-team-member")?.className).not.toContain("hover:");
    for (const person of growing.querySelectorAll(".site-team-member")) {
      expect(person.className).toContain("motion-safe:hover:scale-105");
    }
  });
});
