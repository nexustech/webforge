import { join } from "node:path";
import { createTypeCheck } from "@webforge/pipeline/check-types";
import { gatherTypeFiles } from "@webforge/tools/type-files";
import { describe, test } from "vitest";
import { measure } from "./measure.js";

// Checking the types of one of a site's own components (ADR 0028 point 8, #2167): the check itself,
// without the process it runs in, and with TypeScript's library read already.

const CARD = `import { defineCustomComponent, Picture, RichText } from "@webforge/component";

export default defineCustomComponent({
  label: "Prices",
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    blurb: { kind: "richtext", label: "Description" },
    prices: {
      kind: "list",
      label: "Prices",
      itemLabel: "Price",
      fields: {
        name: { kind: "text", label: "Name" },
        price: { kind: "text", label: "Price" },
        photo: { kind: "media", label: "Photo" },
      },
      defaults: { name: "New price", price: "£0" },
    },
  },
  defaults: { title: "Our prices", blurb: "<p>Baked here.</p>", prices: [] },
  render: ({ title, blurb, prices }) => (
    <section className="p-8">
      <h2>{title}</h2>
      <RichText value={blurb} />
      <ul>
        {prices.map((item) => (
          <li key={item.id}>
            <Picture value={item.photo} className="h-12 w-12 object-cover" />
            {item.name}: {item.price}
          </li>
        ))}
      </ul>
    </section>
  ),
});
`;

describe("a site's own component's types", () => {
  test("check a usual one, after a change to it", async ({ bench }) => {
    const check = createTypeCheck(gatherTypeFiles(join(import.meta.dirname, "../..")).types);
    let round = 0;
    await measure(bench, "component-types", () => {
      round += 1;
      // A new text each time, as somebody types.
      const answer = check(`${CARD}// ${round}`);
      if (answer?.found.length !== 0) throw new Error("The benchmark's component has a mistake");
    });
  });
});
