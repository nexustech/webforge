import type { Page } from "@playwright/test";

// A site's own components drawn as the editor will draw them (6.23, C3 of ADR 0028), over the
// app's own calls: nothing in the editor draws one until C4 (#2162).

/** What `components.draw` answers. */
type Drawn = { readonly status: string; readonly reason?: string; readonly html?: string };

/** The renderer's `window.webforge`, as far as these calls go. */
type OwnComponentsWindow = {
  readonly webforge: {
    readonly project: { getCurrent(): Promise<{ sessionId: string } | null> };
    readonly trust: { trust(sessionId: string, texts: readonly string[]): Promise<unknown> };
    readonly components: {
      draw(sessionId: string, component: object, props: object): Promise<Drawn>;
    };
  };
};

/** What each test's component says of itself. */
const DESCRIPTOR = {
  label: "Test card",
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    blurb: { kind: "richtext", label: "Blurb" },
  },
  defaults: { title: "Our bread", blurb: "<p>Baked here.</p>" },
} as const;

/**
 * A component's source, with {@link DESCRIPTOR}: `render` is what it draws, given `title` and
 * `blurb`, and `before` runs as its code loads.
 */
export const ownComponent = (render: string, before = ""): string => `
import { useId } from "react";
import { defineCustomComponent, RichText } from "@webforge/component";
${before}
export default defineCustomComponent({
  ...${JSON.stringify(DESCRIPTOR)},
  render: ({ title, blurb }) => { ${render} },
});
`;

/** Trusts `sources` for the open site, as its owner does when they keep a component (C8). */
export function trustSources(page: Page, sources: readonly string[]): Promise<unknown> {
  return page.evaluate(async (texts) => {
    const { project, trust } = (window as unknown as OwnComponentsWindow).webforge;
    return trust.trust((await project.getCurrent())?.sessionId ?? "", texts);
  }, sources);
}

/** Draws the component `source` with `props`, in the open site. */
export function drawOwn(page: Page, source: string, props: object = {}): Promise<Drawn> {
  return page.evaluate(
    async ({ component, props }) => {
      const { project, components } = (window as unknown as OwnComponentsWindow).webforge;
      return components.draw((await project.getCurrent())?.sessionId ?? "", component, props);
    },
    { component: { source, contract: 1, descriptor: DESCRIPTOR }, props },
  );
}
