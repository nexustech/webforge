import { describe, expect, it } from "vitest";
import { type Collects, collectsOf } from "./collects.js";

describe("collectsOf (#1643)", () => {
  const message: Collects = { what: "message" };
  const signup: Collects = { what: "signup", addressField: "action", when: { under: "signup" } };

  it("gives a component's declaration, or none for one that collects nothing", () => {
    expect(collectsOf(undefined, {})).toBeUndefined();
    expect(collectsOf(message, {})).toBe(message);
  });

  it("collects only while each field in `when` has its value", () => {
    expect(collectsOf(signup, { under: "signup" })).toBe(signup);
    expect(collectsOf(signup, { under: "buttons" })).toBeUndefined();
  });

  it("counts a field not set as the component's default, never as missing", () => {
    expect(collectsOf(signup, {}, { under: "buttons" })).toBeUndefined();
    expect(collectsOf(signup, {}, { under: "signup" })).toBe(signup);
    expect(collectsOf(signup, { under: undefined }, { under: "signup" })).toBe(signup);
    // A value of its own wins over the default.
    expect(collectsOf(signup, { under: "buttons" }, { under: "signup" })).toBeUndefined();
    // With no default either, it isn't the value `when` asks for.
    expect(collectsOf(signup, {})).toBeUndefined();
  });

  it("lets a toggle govern it, by `true` or `false` (#1995)", () => {
    const toggled: Collects = { what: "message", when: { asks: true } };
    expect(collectsOf(toggled, { asks: true })).toBe(toggled);
    expect(collectsOf(toggled, { asks: false })).toBeUndefined();
    expect(collectsOf(toggled, {}, { asks: true })).toBe(toggled);
    // A toggle's value isn't its text.
    expect(collectsOf(toggled, { asks: "true" })).toBeUndefined();
  });
});
