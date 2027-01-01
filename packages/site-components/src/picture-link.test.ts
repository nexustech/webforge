import { PICTURE_LINK_TYPES } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { PICTURE_LINK_FIELD } from "./picture-link.js";
import type { FieldDef } from "./schema.js";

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

/** The kinds of field whose values Site Check never reads, but for an Appearance's Underline. */
const NOT_CHECKED: ReadonlySet<string> = new Set(["select", "toggle", "slider"]);

describe("the fields hidden by `shownWhen`", () => {
  it("are none that Site Check reads, which can't see it, but a picture's link (#3032)", () => {
    // `shownWhen` is a function, which the catalogue's data leaves out: a text or a link hidden by
    // it would be checked all the same. An element's own values hide a field by `hidesWhen`.
    const hidden = Object.entries(siteLibrary.components).flatMap(([type, { fields }]) =>
      Object.entries(fields).flatMap(([name, field]: [string, FieldDef]) => [
        { at: `${type}.${name}`, name, field },
        ...Object.entries(field.kind === "list" ? field.fields : {}).map(
          ([inner, each]: [string, FieldDef]) => ({
            at: `${type}.${name}.${inner}`,
            name: inner,
            field: each,
          }),
        ),
      ]),
    );
    const byFunction = hidden.filter(({ field }) => field.shownWhen !== undefined);
    // Found at all, so the test can't pass by looking in the wrong place.
    expect(byFunction.length).toBeGreaterThan(PICTURE_LINK_TYPES.size);
    const unseen = byFunction.filter(
      ({ field, name }) =>
        field.shownWhen !== PICTURE_LINK_FIELD.shownWhen &&
        (!NOT_CHECKED.has(field.kind) || name === "lookUnderline"),
    );
    expect(unseen.map(({ at }) => at)).toEqual([]);
  });
});
