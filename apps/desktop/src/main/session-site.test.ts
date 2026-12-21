import type { StoredBlob } from "@webforge/storage";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type BoundToSite,
  bindToSite,
  type SessionSite,
  type SiteOperations,
} from "./session-site.js";
import type { SiteStore } from "./site/site-store.js";

describe("the site's operations, written once (#2418)", () => {
  it("are each the call's own arguments and answer, without the site", () => {
    type Bound = BoundToSite<{
      readonly op: (site: SiteStore, count: number, name: string) => Promise<boolean>;
      readonly none: (site: SiteStore) => string;
    }>;

    expectTypeOf<Bound["op"]>().toEqualTypeOf<(count: number, name: string) => Promise<boolean>>();
    expectTypeOf<Bound["none"]>().toEqualTypeOf<() => string>();
    // A readonly rest parameter, which the table's `satisfies` lets through, is bound too.
    expectTypeOf<
      BoundToSite<{
        readonly rest: (site: SiteStore, ...names: readonly string[]) => number;
      }>["rest"]
    >().toEqualTypeOf<(...names: readonly string[]) => number>();
    // An operation of something else than a site is no call of one.
    expectTypeOf<
      BoundToSite<{ readonly odd: (count: number) => string }>["odd"]
    >().toEqualTypeOf<never>();
    // As the session's are, from their own modules.
    expectTypeOf<SessionSite["readMedia"]>().toEqualTypeOf<
      (hash: string) => Promise<StoredBlob | undefined>
    >();
    expectTypeOf<SessionSite["saveSiteZip"]>().parameters.toEqualTypeOf<[path: string]>();
  });

  it("refuses an operation whose first argument isn't the site, where it's listed", () => {
    const listed = {
      readMedia: (site: SiteStore, hash: string) => `${String(site)}${hash}`,
      // @ts-expect-error A number isn't a site: the table refuses it, rather than giving `never`.
      wrong: (count: number) => count,
    } as const satisfies SiteOperations;

    expect(Object.keys(listed)).toEqual(["readMedia", "wrong"]);
  });

  it("are called with the site, then the call's own arguments", () => {
    const site = { name: "site" } as unknown as SiteStore;
    const operations = {
      two: (on: SiteStore, first: number, second: string) => ({ on, first, second }),
      none: (on: SiteStore) => on,
    } as const satisfies SiteOperations;

    const bound = bindToSite(operations, site);

    expect(bound.two(1, "b")).toEqual({ on: site, first: 1, second: "b" });
    expect(bound.none()).toBe(site);
    expect(Object.keys(bound)).toEqual(["two", "none"]);
  });
});
