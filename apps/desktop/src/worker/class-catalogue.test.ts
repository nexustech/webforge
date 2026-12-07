import { DEFAULT_THEME } from "@webforge/model";
import { loadNodeResources } from "@webforge/pipeline/node";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { createClassCatalogues } from "./class-catalogue.js";

// Timeouts (#1052): the first use of the worker's Node resources loads Tailwind, the image codecs
// and the fonts, and a build runs them: seconds alone, several times that on a busy machine. So
// these tests set their own timeouts.

describe("createClassCatalogues (#276)", () => {
  it(
    "lists the site's classes, gives their CSS, and loads each theme once",
    async () => {
      const load = vi.fn(loadNodeResources);
      const answer = createClassCatalogues(load);
      const theme = { ...DEFAULT_THEME, preset: "light" };

      const listed = await answer.catalogue({ type: "class-catalogue", theme });
      expect(listed).toMatchObject({ type: "class-catalogue" });
      if (listed.type !== "class-catalogue") return;
      expect(listed.classes).toContain("bg-primary");
      expect(listed.variants).toContain("md");

      const css = await answer.css({ type: "class-css", theme, classes: ["btn", "pading-4"] });
      expect(css).toMatchObject({ type: "class-css" });
      if (css.type !== "class-css") return;
      expect(css.css[0]).toContain(".btn");
      expect(css.css[1]).toBeNull();
      expect(load).toHaveBeenCalledOnce();
    },
    scaledTestTimeout(60_000),
  );

  it("answers classes-failed, with no details, when the styles can't load", async () => {
    const answer = createClassCatalogues(() => {
      throw new Error("C:Users\rosa\no-tailwind");
    });

    await expect(
      answer.catalogue({ type: "class-catalogue", theme: DEFAULT_THEME }),
    ).resolves.toEqual({
      type: "classes-failed",
    });
  });
});
