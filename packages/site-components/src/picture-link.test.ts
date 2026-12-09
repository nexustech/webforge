import { PICTURE_LINK_TYPES } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { PICTURE_LINK_FIELD } from "./picture-link.js";

describe("PICTURE_LINK_TYPES", () => {
  it("names the components whose picture takes a link of its own, as the library has them", () => {
    // `model` names them, as it can't read the catalogue; this keeps the two together (#1995).
    // A Gallery's picture takes the field with a help line of its own: its `shownWhen`, which
    // leaves the link out of a design, is the field's.
    const taking = Object.entries(siteLibrary.components)
      .filter(([, def]) =>
        Object.values(def.fields).some(
          (field) => "shownWhen" in field && field.shownWhen === PICTURE_LINK_FIELD.shownWhen,
        ),
      )
      .map(([type]) => type);
    expect(taking.toSorted()).toEqual([...PICTURE_LINK_TYPES].toSorted());
  });
});
