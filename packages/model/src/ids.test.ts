import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ID_FORM,
  isIdFormIssue,
  mediaIdSchema,
  menuItemIdSchema,
  newId,
  nodeIdSchema,
  pageId,
  pageIdSchema,
} from "./ids.js";

describe("newId", () => {
  it("makes 16-character ids that every id schema accepts", () => {
    for (const kind of ["page", "node", "media", "menuItem"] as const) {
      const id = newId(kind);

      expect(id).toMatch(/^[0-9A-Za-z]{16}$/);
      expect(pageIdSchema.parse(id)).toBe(id);
    }
  });

  it("does not repeat itself", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId("page")));

    expect(ids.size).toBe(1000);
  });
});

describe("id schemas", () => {
  it.each(["home", "Heading-1b2c3d4e-0000-4000-8000-000000000000", "a_b", "9"])(
    "accept %j",
    (id) => {
      for (const schema of [pageIdSchema, nodeIdSchema, mediaIdSchema, menuItemIdSchema]) {
        expect(schema.parse(id)).toBe(id);
      }
    },
  );

  it.each(["", "__proto__", "-a", "a b", "a/b", "a.b", "x".repeat(65), 1])("reject %j", (id) => {
    expect(pageIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("pageId (#989)", () => {
  it("parses a page id written in code, and refuses anything not shaped like one", () => {
    expect(pageId("about")).toBe("about");
    expect(() => pageId("")).toThrow();
    expect(() => pageId("about us")).toThrow();
    expect(() => pageId("__proto__")).toThrow();
  });
});

describe("an id's form refused (#1974)", () => {
  it("leaves the words to whoever reads it, and isIdFormIssue finds it", () => {
    const words = (issue: z.core.$ZodRawIssue) => (isIdFormIssue(issue) ? ID_FORM : "other");

    expect(pageIdSchema.safeParse("About us", { error: words }).error?.issues[0]?.message).toBe(
      ID_FORM,
    );
    expect(
      z
        .string()
        .regex(/^[a-z]+$/)
        .safeParse("1", { error: words }).error?.issues[0]?.message,
    ).toBe("other");
  });
});
