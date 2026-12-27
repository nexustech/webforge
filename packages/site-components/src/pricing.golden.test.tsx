import { expect, it } from "vitest";
import { renderComponent } from "./component-test-kit.test-helper.js";

// Pricing with none of the options it gained in #1589 to #1593 set, in each layout and in both
// colours, with several plans and with one. Written on main's code before the first of them: every
// line must stay as it was, as a site saved before those options must draw the same page.

const plan = (id: string, props: Readonly<Record<string, unknown>>) => ({
  type: "PricingPlan",
  props: {
    id,
    name: "Weekly",
    price: "£32",
    period: "a visit",
    details: "<p>All of this:</p><ul><li>Kitchen</li><li>Bathroom</li></ul>",
    buttonLabel: "Book now",
    link: { kind: "url", href: "https://example.com/" },
    featured: false,
    badge: "Recommended",
    ...props,
  },
});

const PLANS: Readonly<Record<string, readonly ReturnType<typeof plan>[]>> = {
  "three plans": [
    plan("a", { name: "One-off" }),
    plan("b", { featured: true }),
    plan("c", { badge: "", buttonLabel: "" }),
  ],
  "one plan": [plan("a", { link: undefined })],
  "one highlighted plan": [plan("a", { featured: true, badge: "" })],
};

it("draws Pricing as it did before its plans' options, while none is set", async () => {
  const out = ["cards", "list"].flatMap((variant) =>
    ["page", "inverse"].flatMap((colors) =>
      Object.entries(PLANS).flatMap(([name, items]) => [
        `=== ${variant}, ${colors}, ${name}`,
        renderComponent("Pricing", { variant, colors, items }).replaceAll("><", ">\n<"),
      ]),
    ),
  );
  await expect(`${out.join("\n")}\n`).toMatchFileSnapshot("../test/golden/pricing.html");
});
