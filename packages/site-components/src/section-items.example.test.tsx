import { describe, expect, it } from "vitest";
import page from "../../../docs/components.md?raw";
import { EDITOR_RENDER_CONTEXT } from "./library.js";
import { renderNodesToHtml } from "./render-static.js";
import { cardsComponents } from "./section-items.example.js";
import source from "./section-items.example.tsx?raw";

const library = { components: cardsComponents };
const cards = cardsComponents.Cards;
const drawn = (props: Readonly<Record<string, unknown>> = {}) =>
  renderNodesToHtml(
    [{ type: "Cards", props: { ...cards.defaults, ...props, id: "cards" } }],
    library,
    EDITOR_RENDER_CONTEXT,
  );

describe("docs/components.md's section with items (#1997)", () => {
  it("is on the page word for word", () => {
    const own = source.replaceAll("\r\n", "\n");
    const example = own.slice(
      own.indexOf("// docs:start\n") + "// docs:start\n".length,
      own.indexOf("// docs:end"),
    );
    expect(page.replaceAll("\r\n", "\n")).toContain(`\`\`\`tsx\n${example}\`\`\``);
  });

  it("is placed with its starter cards, under its header, laid out as its layout says", () => {
    const html = drawn();
    expect(html).toContain('<div class="mx-auto max-w-3xl text-center">');
    expect(html.match(/class="site-card rounded-box bg-base-200 p-6"/g)).toHaveLength(2);
    expect(cards.defaults.items).toEqual([
      { type: "Card", props: { id: "card-0", title: "Sponge", text: "<p>Light, with jam.</p>" } },
      { type: "Card", props: { id: "card-1", title: "Fruit", text: "<p>Rich, with brandy.</p>" } },
    ]);
    expect(
      drawn({ variant: "list" }).match(/site-card rounded-box bg-base-200 p-6 md:flex/g),
    ).toHaveLength(2);
  });

  it("tells its cards their hover effect", () => {
    expect(drawn({ hover: "lift" })).toContain("motion-safe:hover:-translate-y-1");
  });
});
