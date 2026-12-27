import { DEFAULT_THEME } from "@webforge/model";
import { withoutDeadButtons } from "@webforge/site-components";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadNodeResources } from "../src/node-resources.js";
import { createDrawingsCheck, drawnApart } from "../src/own-drawings.js";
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

  it("is read as a website has it, without the buttons that go nowhere", async () => {
    const held = '<p>Hi</p><a class="btn"></div>Go</a>';
    // The merge review of PR 3001: a link the cleaning leaves deep in a button.
    const nested =
      '<a class="btn"><div><div>Go <a>in</a></div></div></a><p class="fixed inset-0">Bye</p>';
    // Out of its place with the button round it, which is what no page has.
    const inside =
      '<a class="btn"><table><main><table><tr><td>x</td></tr></table></main></table></a><p>k</p>';
    const given = { held: { html: held }, nested: { html: nested }, inside: { html: inside } };

    expect(await checked(given)).toEqual(given);
    // So what's left of it closes no tag it didn't open.
    expect(withoutDeadButtons(nested)).toBe('<p class="fixed inset-0">Bye</p>');
  });
});

describe("a page's own classes and those of what a component drew (#2163)", () => {
  const root = (tag: string, html: string) => `<${tag} class="wf-own relative">${html}</${tag}>`;

  it("are told apart, whatever is in either", () => {
    const inner =
      '<section class="a"><section class="b">x</section></section><div class="c"></div>';
    expect(
      drawnApart(
        `<main><p class="p">1</p>${root("section", inner)}<p class="q">2</p>${root("div", "<div>3</div>")}</main>`,
      ),
    ).toEqual({
      page: `<main><p class="p">1</p>${root("section", "")}<p class="q">2</p>${root("div", "")}</main>`,
      drawn: `${inner}\n<div>3</div>`,
    });
    expect(drawnApart("<p>wf-own</p>")).toEqual({ page: "<p>wf-own</p>", drawn: undefined });
  });

  it("counts all that follows as drawn when an element doesn't end", () => {
    expect(drawnApart(`<p>1</p><div class="wf-own"><div>2</div><p class="x">3</p>`).drawn).toBe(
      '<div>2</div><p class="x">3</p>',
    );
  });
});
