import { DEFAULT_THEME } from "@webforge/model";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadNodeResources } from "../src/node-resources.js";
import { createDrawingsCheck } from "../src/own-drawings.js";
import type { PipelineResources } from "../src/resources.js";

// The cleaning off, as if a hostile class had got past its check of the name: the check of what it
// compiles to has to stop it alone.
vi.mock("@webforge/site-components", async (original) => ({
  ...(await original<typeof import("@webforge/site-components")>()),
  cleanedDrawing: (drawing: unknown) => drawing,
}));

let resources: PipelineResources;
beforeAll(async () => {
  resources = await loadNodeResources();
});

const checked = (drawings: Parameters<ReturnType<typeof createDrawingsCheck>>[0]) =>
  createDrawingsCheck()(drawings, DEFAULT_THEME, resources);

describe("what a site's own components drew, before a build uses it (#2163)", () => {
  it("is as it was when no class of it is refused, one that adds no CSS included", async () => {
    const drawings = {
      card: { html: '<p class="group my-card p-4 [&amp;_a]:underline">Cakes</p>' },
      other: { problem: "untrusted" as const },
    };

    expect(await checked(drawings)).toBe(drawings);
  });

  it("loses each class that reaches past it, loads something or ends the stylesheet", async () => {
    const card = { html: '<p class="p-4">Cakes</p>' };
    const drawings = await checked({
      card,
      bad: {
        html:
          '<div class="group [body:has(&amp;)]:hidden p-4"><p class="[a:1/theme(--zz,*)]">' +
          'class="[a:1/theme(--zz,*)]"</p><i id="x" class="bg-[url(//x.example/a)] flex"></i></div>',
      },
    });

    expect(drawings).toEqual({
      card,
      bad: {
        // Only its tags change, never what it says.
        html:
          '<div class="group p-4"><p>class="[a:1/theme(--zz,*)]"</p>' +
          '<i id="x" class="flex"></i></div>',
      },
    });
    expect(drawings.card).toBe(card);
  });

  it("can't be shown when a browser would read it as more than its own element", async () => {
    const card = { html: '<p class="p-4">Cakes</p>' };
    const drawings = await checked({
      card,
      bad: { html: "<table><main><table><tr><td>x</td></tr></table></main></table>" },
    });

    expect(drawings).toEqual({ card, bad: { problem: "loose-in-table" } });
  });
});
