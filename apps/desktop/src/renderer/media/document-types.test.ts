import { FILE_MIME_TYPES } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { documentIcon, documentTypeName } from "./document-types.js";

describe("document types (1.28)", () => {
  it("names every type Media takes, with an icon", () => {
    for (const type of FILE_MIME_TYPES) {
      expect(documentTypeName(type)).not.toBe("");
      expect(documentIcon(type)).toBeDefined();
    }
    expect(documentTypeName("text/csv")).toBe("CSV file");
  });
});
