import { describe, expect, it } from "vitest";
import { CATALOGUE } from "./catalogue-data.js";
import { asParent, saidFieldsOf } from "./said-by.js";

describe("the fields that say what somebody said (#3142)", () => {
  const slide = CATALOGUE.CarouselSlide;
  const carousel = (props: Record<string, unknown>) =>
    asParent(CATALOGUE.Carousel, { type: "Carousel", props });
  if (slide === undefined) throw new Error("no slide");

  it("are a slide's in a Carousel's Testimonials layout only", () => {
    expect(saidFieldsOf(slide, {}, carousel({ variant: "testimonials" }))).toEqual([
      "text",
      "name",
    ]);
    expect(saidFieldsOf(slide, {}, carousel({ variant: "logos" }))).toEqual([]);
    // Its default layout, not set; and nobody can say of one that's held by nothing.
    expect(saidFieldsOf(slide, {}, carousel({}))).toEqual([]);
    expect(saidFieldsOf(slide, {}, undefined)).toEqual([]);
  });

  it("are a Quote's wherever it is, and none of a component that has none", () => {
    const { Quote, Heading } = CATALOGUE;
    if (Quote === undefined || Heading === undefined) throw new Error("no component");
    expect(saidFieldsOf(Quote, {}, undefined)).toEqual(["quote", "name", "source"]);
    expect(saidFieldsOf(Heading, {}, undefined)).toEqual([]);
  });

  it("may ask about its own values, its defaults counted", () => {
    const own = {
      saidBy: { fields: ["text"], when: { kind: "review" } },
      defaults: { kind: "review" },
    };
    expect(saidFieldsOf(own, {}, undefined)).toEqual(["text"]);
    expect(saidFieldsOf(own, { kind: "note" }, undefined)).toEqual([]);
  });
});
