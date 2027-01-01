import type { StoredComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { createWrittenCode } from "./written-code.js";

const card = testComponent("card000000000000", { label: "Price card" });
const at = (source: string): StoredComponent => ({ ...card, source });
const by = (app: string) => ({ by: { app }, losing: [] });

describe("which components an AI wrote (#2170)", () => {
  it("finds a version by its type and its very code", () => {
    const written = createWrittenCode();
    const version = { component: at("a"), ...by("Assistant") };
    written.add(version);
    expect(written.of(at("a"))).toBe(version);
    expect(written.of(at("a "))).toBeUndefined();
    expect(written.of({ ...testComponent("other00000000000"), source: "a" })).toBeUndefined();
  });

  it("follows the versions back to the one the site had", () => {
    const written = createWrittenCode();
    written.add({ component: at("b"), before: at("a"), ...by("Claude") });
    written.add({ component: at("c"), before: at("b"), ...by("Assistant") });
    const versions = written.versionsOf(at("c"));
    expect(versions.map(({ component }) => component.source)).toEqual(["c", "b"]);
    expect(versions.at(-1)?.before?.source).toBe("a");
    expect(written.versionsOf(at("a"))).toEqual([]);
  });

  it("doesn't take the site's own code for an AI's that put it back, and always ends", () => {
    const written = createWrittenCode();
    written.add({ component: at("b"), before: at("a"), ...by("Claude") });
    written.add({ component: at("a"), before: at("b"), ...by("Assistant") });
    expect(written.of(at("a"))).toBeUndefined();
    // Back to a version of its own: who first wrote that stays.
    written.add({ component: at("c"), before: at("a"), ...by("Claude") });
    written.add({ component: at("b"), before: at("c"), ...by("Assistant") });
    expect(written.of(at("b"))?.by.app).toBe("Claude");
    expect(written.versionsOf(at("b"))).toHaveLength(1);
  });
});
