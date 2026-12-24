import { scaledTestTimeout } from "@webforge/test-run";
import fc from "fast-check";
import { applyPatches, enablePatches, produceWithPatches } from "immer";
import { describe, expect, it } from "vitest";
import { siteDocArbitrary } from "../test/arbitraries.js";
import v25Site from "../test/fixtures/v25/site.json" with { type: "json" };
import v26Site from "../test/fixtures/v26/site.json" with { type: "json" };
import type { PageId } from "./ids.js";
import { migrateSite } from "./migrations.js";
import type { SiteDoc } from "./site-doc.js";
import { changedDocuments, pageDocumentId, restoreSite } from "./site-documents.js";

// restoreSite (#664, for 4.6's Restore): a version replaces the site in one history step, and only
// the documents that differ change. The step is made as the history makes one (Immer, with its
// patches); the editor's own test of a restore is in page-updated.test.ts.

enablePatches();

/** A copy of `value`, as the file gives a version back: JSON. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** `site` restored to `target` in one step, as the history records it: the site after, and Undo. */
function restored(site: SiteDoc, target: SiteDoc) {
  const [after, forward, inverse] = produceWithPatches(site, (draft) => {
    restoreSite(draft, target);
  });
  return { after, changed: forward.length > 0, undo: () => applyPatches(after, inverse) };
}

/**
 * Whole sites are slow to make: fewer runs than fast-check's 100, and a timeout a loaded
 * `pnpm check` can't reach, as `site-documents.test.ts` has (#728), scaled to the run's workers
 * (ADR 0014, #2467).
 */
const RUNS = { numRuns: 50 };
const TIMEOUT_MS = scaledTestTimeout(30_000);

describe("restoreSite (#664)", () => {
  it(
    "gives the version in one step, which Undo takes back whole",
    () => {
      fc.assert(
        fc.property(siteDocArbitrary, siteDocArbitrary, (site, version) => {
          const restore = restored(site, version);
          expect(restore.after).toEqual(version);

          expect(restore.undo()).toEqual(site);
        }),
        RUNS,
      );
    },
    TIMEOUT_MS,
  );

  it(
    "changes only the page that differs: one document to save",
    () => {
      fc.assert(
        fc.property(siteDocArbitrary, fc.nat(), (site, which) => {
          const id = site.pageOrder[which % site.pageOrder.length] as PageId;
          const page = site.pages[id];
          if (page === undefined) return;
          const version = copy(site);
          version.pages[id] = { ...copy(page), title: `${page.title} (before)` };

          const { after, changed } = restored(site, version);

          expect(changed).toBe(true);
          expect(changedDocuments(site, after)).toEqual([
            { type: "put", id: pageDocumentId(id), kind: "page", content: after.pages[id] },
          ]);
          expect(after.theme).toBe(site.theme);
        }),
        RUNS,
      );
    },
    TIMEOUT_MS,
  );

  it(
    "changes nothing when the version is the site as it is, keys in another order",
    () => {
      fc.assert(
        fc.property(siteDocArbitrary, (site) => {
          // A version read back from the file: the same JSON, its keys in the order it was parsed.
          const { settings, ...rest } = copy(site);
          const restore = restored(site, { settings, ...rest });

          // No step at all: the history records none.
          expect(restore.changed).toBe(false);
          expect(restore.after).toBe(site);
        }),
        RUNS,
      );
    },
    TIMEOUT_MS,
  );

  it("restores the site's own components, and a version saved before them to none (C1)", () => {
    const site = migrateSite(v26Site);
    expect(Object.keys(site.components)).toEqual(["pricecard0000000"]);

    // A version saved at 25, before the part, reads as a site without any: restoring it removes
    // them in the same step, and Undo brings them back.
    const before = restored(site, migrateSite(v25Site));
    expect(before.after.components).toEqual({});
    expect(before.undo().components).toEqual(site.components);

    // And back again: a version that has them restores them.
    expect(restored(before.after, site).after.components).toEqual(site.components);
  });
});
