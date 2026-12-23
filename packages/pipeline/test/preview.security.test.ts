// Timeouts (#1052): these tests load the pipeline's Node resources (Tailwind, the image codecs, the
// fonts) and build sites with them, which takes seconds alone and several times that on a busy
// machine. Each sets its own timeout, scaled to the run (ADR 0014).
// Security review S6 (docs/reviews/2026-10-30-security-review.md), restored by #649.
import type { SiteSnapshot } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { loadNodeResources } from "../src/node-resources.js";
import { createPipeline } from "../src/pipeline.js";
import type { BuiltSite } from "../src/site-build/types.js";

describe("security review servers-2: preview of an untrusted site's scripts", () => {
  it(
    "leaves custom.js out of a preview while the site's scripts haven't been enabled",
    async () => {
      const resources = await loadNodeResources();
      const snapshot: SiteSnapshot = {
        ...sampleSite(),
        code: {
          css: "",
          head: "",
          bodyEnd: "",
          js: "fetch('http://127.0.0.1:3000/api', { method: 'POST', mode: 'no-cors' });",
        },
      };
      const pipeline = createPipeline();
      let site: BuiltSite | undefined;
      for await (const event of pipeline.build(snapshot, siteLibrary, resources, {
        mode: "preview",
      })) {
        if (event.stage === "done") site = event.site;
      }
      if (site === undefined) throw new Error("The preview didn't finish");
      const custom = [...site.files.keys()].filter((path) => /^assets\/js\/custom\./.test(path));
      expect(custom).toEqual([]);
      expect(new TextDecoder().decode(site.files.get("index.html"))).not.toContain("custom.");
    },
    scaledTestTimeout(120_000),
  );
});
