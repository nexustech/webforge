import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { setup } from "./api.test-helper.js";
import { type Location, nodesAt } from "./locations.js";

const heading = { type: "Heading", props: { id: "added", text: "Added" } };

describe("nodesAt under a draft (#1990)", () => {
  it("gives a page's, the Header's and the Footer's own list, which a recipe splices", () => {
    const site = setup().history.document.getState();
    for (const location of [
      { kind: "page", pageId: site.homePageId },
      { kind: "layout", part: "header" },
      { kind: "layout", part: "footer" },
    ] satisfies Location[]) {
      const after = produce(site, (draft) => {
        nodesAt(draft, location)?.splice(0, 0, heading);
      });
      expect(nodesAt(after, location)?.[0], location.kind).toEqual(heading);
      expect(nodesAt(site, location)?.[0]).not.toEqual(heading);
    }
  });
});
