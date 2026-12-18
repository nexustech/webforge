import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { libraryFields } from "./component-def.js";

describe("libraryFields (#1991)", () => {
  it("gives a component's fields by its type, and none for a type the library doesn't have", () => {
    const fieldsOf = libraryFields(siteLibrary);
    expect(fieldsOf("Section")?.content?.kind).toBe("slot");
    expect(fieldsOf("Nowhere")).toBeUndefined();
    expect(fieldsOf("constructor")).toBeUndefined();
  });
});
