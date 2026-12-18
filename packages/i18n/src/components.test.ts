import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type ComponentMessageKey,
  type ComponentParamsOf,
  isComponentMessageKey,
  optionsOf,
  plural,
  t,
  template,
} from "./components.js";
import * as app from "./translate.js";

describe("@webforge/i18n/components (#1150)", () => {
  it("has the site components' strings, and the app's own", () => {
    expect(t("field.title")).toBe("Title");
    expect(t("siteText.slideOf", { n: 2, total: 5 })).toBe("2 of 5");
    expect(template("siteText.slideOf")).toBe("{n} of {total}");
    expect(t("command.about")).toBe("About Webforge");
    expect(plural("ui.picker.match", 3)).toBe(app.plural("ui.picker.match", 3));
    expect(isComponentMessageKey("field.title")).toBe(true);
    expect(isComponentMessageKey("app.name")).toBe(true);
    expect(isComponentMessageKey("field.nothing")).toBe(false);
  });

  it("keeps them out of the app's own catalogue, which main reads", () => {
    expect(app.isMessageKey("field.title")).toBe(false);
    expect(app.isMessageKey("app.name")).toBe(true);
    expectTypeOf<"field.title">().toExtend<ComponentMessageKey>();
    expectTypeOf<"field.title">().not.toExtend<app.MessageKey>();
    expectTypeOf<ComponentParamsOf<"siteText.slideOf">>().toEqualTypeOf<"n" | "total">();
    // These lines only type-check; they would fail the build if the checks broke.
    const checks = () => {
      // @ts-expect-error: the app's own t doesn't take a component's key.
      app.t("field.title");
      // @ts-expect-error: the message needs {n} and {total}.
      t("siteText.slideOf");
    };
    expect(checks).toBeTypeOf("function");
  });
});

describe("optionsOf (#1975, #2578)", () => {
  it("labels each value by its key in the catalogue, in the values' order", () => {
    expect(optionsOf("field.look.case.", ["normal", "uppercase", "lowercase"] as const)).toEqual([
      { label: "As typed", value: "normal" },
      { label: "CAPITALS", value: "uppercase" },
      { label: "lower case", value: "lowercase" },
    ]);
  });

  it("takes numbers as values, keeping them numbers (#2586)", () => {
    expect(optionsOf("theme.studio.weight.", [400, 700] as const)).toEqual([
      { label: "Regular", value: 400 },
      { label: "Bold", value: 700 },
    ]);
  });

  it("takes only keys the catalogue has, from a prefix ending in a dot", () => {
    // Types only: each of these would label an option with a key that isn't there.
    const wrong = () => [
      // @ts-expect-error: a value with no key under the prefix.
      optionsOf("field.look.case.", ["normal", "shouting"] as const),
      // @ts-expect-error: a prefix that no key starts.
      optionsOf("field.look.nothing.", ["normal"] as const),
      // @ts-expect-error: a prefix without its dot, which `pnpm ui-strings` wouldn't count.
      optionsOf("field.look.case", [".normal"] as const),
      // @ts-expect-error: a number with no key under the prefix.
      optionsOf("theme.studio.weight.", [450] as const),
    ];
    expect(wrong).toBeTypeOf("function");
  });
});
