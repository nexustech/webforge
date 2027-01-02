import type { Page } from "@playwright/test";
import type { StoredComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";

// A site's own components (ADR 0028) for a spec: kept in its site's file, which the canvas then
// draws (C4, #2162), or drawn over the app's own calls (C3).

/** What `components.draw` answers. */
type Drawn = { readonly status: string; readonly reason?: string; readonly html?: string };

/** What `components.check` answers. */
type Checked = {
  readonly status: string;
  readonly draft?: { readonly descriptor: object };
  readonly problems?: readonly object[];
  readonly warnings?: readonly object[];
  readonly types?: string;
};

/** Whether a check has the types too, beside the rest or alone (#2167). */
type TypesAsked = "with-check" | "only";

/** The renderer's `window.webforge`, as far as these calls go. */
type OwnComponentsWindow = {
  readonly webforge: {
    readonly project: { getCurrent(): Promise<{ sessionId: string } | null> };
    readonly trust: { trust(sessionId: string, pieces: readonly object[]): Promise<unknown> };
    readonly components: {
      draw(sessionId: string, component: object, props: object): Promise<Drawn>;
      check(
        sessionId: string,
        operationId: string,
        source: string,
        types?: TypesAsked,
      ): Promise<Checked>;
      codeView(sessionId: string, now: "opened" | "closed"): Promise<null>;
      drawDraft(
        sessionId: string,
        operationId: string,
        source: string,
        props: object,
      ): Promise<{ readonly drawing: Drawn }>;
    };
  };
};

/** What each test's component says of itself. */
export const DESCRIPTOR = {
  label: "Test card",
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    blurb: { kind: "richtext", label: "Blurb" },
    photo: { kind: "media", label: "Photo" },
    more: { kind: "link", label: "More" },
  },
  defaults: { title: "Our bread", blurb: "<p>Baked here.</p>" },
} as const;

/**
 * A component's source, with {@link DESCRIPTOR}, or `descriptor`: `render` is what it draws, given
 * its `title`, `blurb`, `photo` and `more`, and `before` runs as its code loads. Named `label`.
 */
export const ownComponent = (
  render: string,
  before = "",
  label: string = DESCRIPTOR.label,
  descriptor: Pick<StoredComponent["descriptor"], "place" | "fields" | "defaults"> = DESCRIPTOR,
) => `
import { useId } from "react";
import {
  Carousel, CarouselButton, defineCustomComponent, Link, Picture, RichText, Slide, Tab, Tabs,
} from "@webforge/component";
${before}
export default defineCustomComponent({
  ...${JSON.stringify({ ...descriptor, label })},
  render: ({ title, blurb, photo, more }) => { ${render} },
});
`;

/**
 * The component `label`, which `render` draws (see {@link ownComponent}), as a site's file keeps it
 * under `id`: its source says of itself what the site keeps of it, or main doesn't draw it.
 */
export const storedOwn = (id: string, label: string, render: string): StoredComponent => ({
  ...testComponent(id, { ...DESCRIPTOR, label }),
  source: ownComponent(render, "", label),
});

/** Trusts `sources` for the open site, as its owner does when they keep a component (C8). */
export function trustSources(page: Page, sources: readonly string[]): Promise<unknown> {
  return page.evaluate(async (texts) => {
    const { project, trust } = (window as unknown as OwnComponentsWindow).webforge;
    const pieces = texts.map((text) => ({ kind: "component", text }));
    return trust.trust((await project.getCurrent())?.sessionId ?? "", pieces);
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

/** Asks for the drawing of `source`, which main gives only for an AI's (C12, #2170). */
export function drawDraft(page: Page, source: string): Promise<{ readonly drawing: Drawn }> {
  return page.evaluate(async (text) => {
    const { project, components } = (window as unknown as OwnComponentsWindow).webforge;
    const { sessionId = "" } = (await project.getCurrent()) ?? {};
    return components.drawDraft(sessionId, crypto.randomUUID(), text, {});
  }, source);
}

/** Checks the source of a component, in the open site (C8, #2166), with its `types` if asked. */
export function checkOwn(page: Page, source: string, types?: TypesAsked): Promise<Checked> {
  return page.evaluate(
    async ({ source, types }) => {
      const { project, components } = (window as unknown as OwnComponentsWindow).webforge;
      const { sessionId = "" } = (await project.getCurrent()) ?? {};
      return components.check(sessionId, crypto.randomUUID(), source, types);
    },
    { source, types },
  );
}

/** Says that the code view opened, or closed, as its window does (#2167). */
export function codeView(page: Page, now: "opened" | "closed"): Promise<null> {
  return page.evaluate(async (now) => {
    const { project, components } = (window as unknown as OwnComponentsWindow).webforge;
    const { sessionId = "" } = (await project.getCurrent()) ?? {};
    return components.codeView(sessionId, now);
  }, now);
}
