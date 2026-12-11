import { describe, expect, expectTypeOf, it } from "vitest";
import type { PageId } from "./ids.js";
import { entriesOf, isKeyOf, keysOf, mapEntriesOf } from "./records.js";

const home = "home" as PageId;
const pages: Record<PageId, string> = { [home]: "Home" };
// An object with a key on its prototype, which only the record's own keys must leave out.
const withInherited = Object.assign(Object.create({ inherited: "no" }) as object, pages) as Record<
  PageId,
  string
>;

describe("keysOf, entriesOf and isKeyOf (#989, R10)", () => {
  it("give a record's own keys and entries, typed as its keys", () => {
    const keys: PageId[] = keysOf(withInherited);
    const entries: [PageId, string][] = entriesOf(withInherited);

    expect(keys).toEqual(["home"]);
    expect(entries).toEqual([["home", "Home"]]);
    expect(keysOf({})).toEqual([]);
  });

  it("says a key is the record's own, never one every object has or one it inherits", () => {
    expect(isKeyOf(pages, "home")).toBe(true);
    expect(isKeyOf(pages, "about")).toBe(false);
    expect(isKeyOf(pages, "constructor")).toBe(false);
    expect(isKeyOf(pages, "__proto__")).toBe(false);
    expect(isKeyOf(withInherited, "inherited")).toBe(false);
  });
});

describe("mapEntriesOf (#1987)", () => {
  it("builds an object with the record's own keys, each value made from its key and value", () => {
    const sizes = { small: 1, large: 3 } as const;

    const labels = mapEntriesOf<typeof sizes, { readonly small: string; readonly large: string }>(
      sizes,
      (key, value) => `${key}: ${value}`,
    );

    expect(labels).toEqual({ small: "small: 1", large: "large: 3" });
    expect(mapEntriesOf(withInherited, (_key, value) => value.length)).toEqual({ home: 4 });
  });

  it("types each value by its own key, so a value of the wrong type fails to compile", () => {
    const entries = { count: 1, name: "a" } as const;
    type Doubled = { readonly count: number; readonly name: string };

    const doubled = mapEntriesOf<typeof entries, Doubled>(entries, (_key, value) => value);
    expectTypeOf(doubled).toEqualTypeOf<Doubled>();
    // @ts-expect-error: every value must be its key's type in the result, and a boolean is neither.
    mapEntriesOf<typeof entries, Doubled>(entries, () => true);
  });
});
