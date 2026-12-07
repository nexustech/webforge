import type { ThemeTokens } from "@webforge/model";
import { type ClassCatalogue, loadClassCatalogue, type StyleResources } from "@webforge/pipeline";
import type {
  ClassCatalogueJob,
  ClassCatalogueOutcome,
  ClassCssJob,
  ClassCssOutcome,
} from "../shared/export-worker-protocol.js";

/** Catalogues kept, by theme: a theme edit makes a new one, and Undo may bring the last back. */
const KEEP = 3;

/**
 * Answers the class catalogue's jobs (#276) in the canvas styles worker: the list of classes, or
 * the CSS some of them produce, one answer for each job. Each theme's catalogue is loaded once and
 * kept for the next jobs, of either kind. Never throws: a failure is `classes-failed`, with no
 * details.
 */
export function createClassCatalogues(
  loadResources: () => StyleResources | Promise<StyleResources>,
): {
  readonly catalogue: (job: ClassCatalogueJob) => Promise<ClassCatalogueOutcome>;
  readonly css: (job: ClassCssJob) => Promise<ClassCssOutcome>;
} {
  const byTheme = new Map<string, Promise<ClassCatalogue>>();
  const catalogueFor = (theme: ThemeTokens): Promise<ClassCatalogue> => {
    const key = JSON.stringify(theme);
    let catalogue = byTheme.get(key);
    if (catalogue === undefined) {
      catalogue = Promise.resolve(loadResources()).then((resources) =>
        loadClassCatalogue(resources, theme),
      );
      catalogue.catch(() => byTheme.delete(key));
    }
    // The most recently used last, so the oldest goes first.
    byTheme.delete(key);
    byTheme.set(key, catalogue);
    for (const old of [...byTheme.keys()].slice(0, Math.max(0, byTheme.size - KEEP))) {
      byTheme.delete(old);
    }
    return catalogue;
  };
  return {
    catalogue: async (job) => {
      try {
        const catalogue = await catalogueFor(job.theme);
        return {
          type: "class-catalogue",
          classes: [...catalogue.classes],
          variants: [...catalogue.variants],
          variables: [...catalogue.variables],
        };
      } catch {
        return { type: "classes-failed" };
      }
    },
    css: async (job) => {
      try {
        const catalogue = await catalogueFor(job.theme);
        return { type: "class-css", css: catalogue.cssFor(job.classes) };
      } catch {
        return { type: "classes-failed" };
      }
    },
  };
}
