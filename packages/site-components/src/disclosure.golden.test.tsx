import { expect, it } from "vitest";
import { renderComponent } from "./component-test-kit.test-helper.js";

// An FAQ and an Accordion with none of the options they gained in #1542 and #1606 to #1610 set, in
// each layout and in both colours, two items each. Written on main's code before the first of them:
// every line must stay as it was, as a site saved before those options must draw the same page.

const QUESTIONS = [
  { id: "a", question: "When are you open?", answer: "<p>Every day.</p><p>From nine.</p>" },
  { id: "b", question: "How do I book?", answer: "<ul><li>Call us</li></ul>" },
].map((props) => ({ type: "FaqItem", props }));

const ITEMS = [
  { id: "a", title: "Allergies", text: "<p>Nuts and eggs.</p>" },
  { id: "b", title: "Delivery", text: "<p>Within five miles.</p>" },
].map((props) => ({ type: "AccordionItem", props }));

it("draws an FAQ and an Accordion as before their options, while none is set", async () => {
  const drawn = (name: string, type: string, props: Readonly<Record<string, unknown>>) => [
    `=== ${name}`,
    renderComponent(type, props).replaceAll("><", ">\n<"),
  ];
  const out = [
    ...["accordion", "columns", "open"].flatMap((variant) =>
      ["page", "inverse"].flatMap((colors) =>
        ["narrow", "wide"].flatMap((contentWidth) =>
          drawn(`FAQ, ${variant}, ${colors}, ${contentWidth}`, "Faq", {
            variant,
            colors,
            contentWidth,
            title: "Questions",
            items: QUESTIONS,
          }),
        ),
      ),
    ),
    ...[false, true].flatMap((oneOpen) =>
      drawn(`Accordion, ${oneOpen ? "one open" : "any open"}`, "Accordion", {
        id: "acc",
        oneOpen,
        items: ITEMS,
      }),
    ),
  ];
  expect(out.join("\n").match(/<details/g)).toHaveLength(2 * 8 + 2 * 2);
  await expect(`${out.join("\n")}\n`).toMatchFileSnapshot("../test/golden/disclosure.html");
});
