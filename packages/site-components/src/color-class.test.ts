import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { colorClass } from "./color-class.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";

describe("colorClass (1.37, ADR 0009)", () => {
  it("gives a colour ref's class, and none for the element's own colour or anything else", () => {
    expect(colorClass("text", "primary")).toBe("text-primary");
    expect(colorClass("text", "primary-300/80")).toBe("text-primary-300/80");
    expect(colorClass("bg", "[#1F6FEB]/50")).toBe("bg-[#1f6feb]/50");
    expect(colorClass("text", "default")).toBe("");
    // Nothing that isn't a colour ref reaches a class.
    expect(colorClass("text", "red-500 hidden")).toBe("");
    expect(colorClass("text", "[#1f6feb] x")).toBe("");
    expect(colorClass("text", 42)).toBe("");
  });

  it("colours a Heading with the ref its field stores", () => {
    const heading = siteLibrary.components.Heading;
    if (heading === undefined) throw new Error("no Heading");
    const html = (color: string) =>
      renderToStaticMarkup(
        heading.render({
          values: { ...heading.defaults, text: "Hi", color },
          slots: {},
          context: EDITOR_RENDER_CONTEXT,
          id: "h",
        }),
      );

    expect(html("primary-300/80")).toContain("text-primary-300/80");
    expect(html("[#1f6feb]")).toContain("text-[#1f6feb]");
    expect(html("default")).not.toContain("text-primary");
  });
});
