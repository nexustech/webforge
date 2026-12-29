// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import type { NodeDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import { sessionWith } from "../../testing/fixtures.js";
import { fieldTarget } from "../field-target.js";
import { ItemCss } from "./ItemCss.js";

afterEach(cleanup);

const TEXT = "text-(--wf-on-accent-o80--from--accent-content--over--primary)!";

it("names the text's colour for what's behind the item where it is (#3017)", async () => {
  const site = structuredClone(starterSite());
  const page = site.pages[site.homePageId];
  if (page === undefined) throw new Error("no home page");
  const heading: NodeDoc = {
    type: "Heading",
    props: { id: "heading", text: "Hello", lookBackground: "accent/80" },
  };
  page.doc.content = [
    { type: "Section", props: { id: "section", lookBackground: "primary", content: [heading] } },
  ];
  const session = sessionWith(site);
  session.select("heading");
  const target = fieldTarget(site, session.library, site.homePageId, "heading");
  const component = siteLibrary.components.Heading;
  if (target === undefined || component === undefined) throw new Error("no Heading");
  render(
    <ItemCss
      session={session}
      node={heading}
      target={target}
      component={component}
      services={{
        api: {
          itemHtml: vi.fn(async () => ({
            status: "html" as const,
            html: `<h2 class="bg-accent/80! ${TEXT} wf-links-as-text">Hello</h2>`,
          })),
          classCss: vi.fn(async () => ({ status: "css" as const, css: [] })),
        },
        drawings: createStore(() => 0),
        copyText: vi.fn(async () => null),
        onOpenStylesheet: vi.fn(),
      }}
    />,
  );
  const classes = await screen.findByRole("region", { name: "Classes by control" });
  expect(classes.textContent).toContain(TEXT);
});
