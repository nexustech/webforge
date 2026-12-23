// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import type { NodeDoc, SharedSectionId } from "@webforge/model";
import { type ComponentLibrary, siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sampleNode } from "./preview-samples.js";
import { createSectionPreviews, itemFit, textOf } from "./section-preview.js";
import { HOURS, setUp, theme } from "./section-preview.test-helper.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Shows `node` and waits for its drawing; the preview's shadow root, if it drew one. */
async function shown(node: ReturnType<ReturnType<typeof createSectionPreviews>>) {
  const { container } = render(node);
  await act(async () => undefined);
  // Theme Studio's are in a box of their size (#626): the drawing's host is inside it.
  return [...container.querySelectorAll("div")].find((each) => each.shadowRoot)?.shadowRoot ?? null;
}

describe("createSectionPreviews (UX-10)", () => {
  it("draws a section with its defaults and the CSS its classes need, in a shadow root", async () => {
    const { previews, compileCss } = setUp();

    const root = await shown(previews({ type: "Hero", label: "Hero", category: "Heroes" }));

    expect(root?.querySelector("style")?.textContent).toContain(".wf-hero{color:red}");
    // In the site's theme, with the page's colours and font but not its whole-page layout.
    const page = root?.querySelector<HTMLElement>(".wf-preview");
    expect(page?.dataset.theme).toBe(theme.preset);
    expect(page?.className).toBe("wf-preview bg-base-100 font-sans text-base-content");
    // Font faces are declared for the editor window: a shadow root's own are ignored.
    expect(root?.querySelector("style")?.textContent).not.toContain("@font-face");
    const fonts = document.head.querySelector("style[data-webforge-preview-fonts]");
    expect(fonts?.textContent).toMatch(/^@font-face \{ font-family: "Inter";.*\}$/);
    expect(root?.querySelector(".wf-preview")?.innerHTML).not.toBe("");
    expect(compileCss).toHaveBeenCalledWith(
      expect.objectContaining({ theme, candidates: expect.any(Array) }),
    );
  });

  it("draws a shared section as the site holds it, and each one once", async () => {
    const { previews, compileCss } = setUp();
    const item = {
      type: HOURS,
      label: "Hours",
      category: "Shared sections",
      sharedSectionId: HOURS,
    };

    await shown(previews(item));
    cleanup();
    const root = await shown(previews(item));

    expect(root?.querySelector(".wf-preview")?.textContent).toContain("Opening hours");
    expect(compileCss).toHaveBeenCalledTimes(1);
  });

  it("draws a shared section again with another list of components (#2158)", async () => {
    const { compileCss } = setUp();
    const heading = siteLibrary.components.Heading;
    if (heading === undefined) throw new Error("No Heading");
    let library: ComponentLibrary = siteLibrary;
    const section: NodeDoc = {
      type: "Section",
      props: { id: "s", content: [{ type: "Heading", props: { id: "t", text: "Opening hours" } }] },
    };
    const previews = createSectionPreviews({
      get library() {
        return library;
      },
      theme: () => theme,
      sharedSection: () => section,
      compileCss,
    });
    const item = {
      type: HOURS,
      label: "Hours",
      category: "Shared sections",
      sharedSectionId: HOURS,
    };
    await shown(previews(item));
    cleanup();

    library = {
      components: {
        ...siteLibrary.components,
        Heading: { ...heading, render: () => <p>The site's own heading</p> },
      },
    };
    const root = await shown(previews(item));

    expect(root?.querySelector(".wf-preview")?.textContent).toContain("The site's own heading");
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("draws a section once, and again once the theme has changed", async () => {
    let current = theme;
    const compileCss = vi.fn(async () => ({
      status: "compiled" as const,
      css: "",
      bodyClass: "",
    }));
    const previews = createSectionPreviews({
      library: siteLibrary,
      theme: () => current,
      sharedSection: () => undefined,
      compileCss,
    });
    const hero = { type: "Hero", label: "Hero", category: "Heroes" };

    await shown(previews(hero));
    cleanup();
    await shown(previews(hero));
    expect(compileCss).toHaveBeenCalledTimes(1);

    current = { ...theme };
    cleanup();
    await shown(previews(hero));
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("has none for an element, a shared section gone, or CSS that failed", async () => {
    const { previews } = setUp("failed");

    expect(previews({ type: "Heading", label: "Heading", category: "Text" })).toBeNull();
    expect(
      previews({
        type: "shared-gone",
        label: "Gone",
        category: "Shared sections",
        sharedSectionId: "shared-gone" as SharedSectionId,
      }),
    ).toBeNull();
    expect(await shown(previews({ type: "Hero", label: "Hero", category: "Heroes" }))).toBeNull();
  });
});

describe("the Add panel's previews as the section looks once filled in (#1175)", () => {
  it("has no card for a section that shows nothing, so no empty card opens", async () => {
    const { compileCss } = setUp();
    const empty = "shared-empty" as SharedSectionId;
    const previews = createSectionPreviews({
      library: siteLibrary,
      theme: () => theme,
      // A shared section kept with nothing in it yet, drawn as the site holds it.
      sharedSection: (id) =>
        id === empty ? { type: "Section", props: { id: "e", content: [] } } : undefined,
      compileCss,
    });

    expect(
      previews({ type: empty, label: "Empty", category: "Shared", sharedSectionId: empty }),
    ).toBeNull();
    expect(compileCss).not.toHaveBeenCalled();
    // A Gallery's is drawn with its sample images.
    const root = await shown(
      previews({ type: "Gallery", label: "Gallery", category: "Galleries" }),
    );
    expect(root?.querySelectorAll(".site-gallery-image")).toHaveLength(6);
  });

  it("draws a section a third of its size, and at least 120 px tall", async () => {
    const { previews } = setUp();
    const root = await shown(previews({ type: "Hero", label: "Hero", category: "Heroes" }));
    const css = root?.querySelector("style")?.textContent ?? "";
    expect(css).toContain(".wf-preview { width: 960px; min-height: 360px;");
    expect(css).toContain("transform: scale(0.3333333333333333)");
  });

  it("draws the Contact buttons, which float on a site, at their own size; a shared copy as a page (#1725)", async () => {
    const { compileCss } = setUp();
    const shared = "shared-buttons" as SharedSectionId;
    const previews = createSectionPreviews({
      library: siteLibrary,
      theme: () => theme,
      sharedSection: (id) =>
        id === shared ? (sampleNode(siteLibrary, "ContactButtons") ?? undefined) : undefined,
      compileCss,
    });
    const cssOf = async (item: Parameters<typeof previews>[0]) =>
      (await shown(previews(item)))?.querySelector("style")?.textContent ?? "";

    const own = await cssOf({
      type: "ContactButtons",
      label: "Contact buttons",
      category: "Contact",
    });
    expect(own).toContain(".wf-preview { width: 320px; min-height: 120px;");
    expect(own).toContain("transform: scale(1)");
    cleanup();
    // A shared section is drawn as the site holds it, as a page, whatever its kind.
    const page = await cssOf({
      type: shared,
      label: "Buttons",
      category: "Shared",
      sharedSectionId: shared,
    });
    expect(page).toContain(".wf-preview { width: 960px;");
  });
});

describe("itemFit (#1712)", () => {
  it("fits elements at their own size and the rest as a page (#1712)", () => {
    expect(itemFit(siteLibrary, "Button")).toBe("own");
    expect(itemFit(siteLibrary, "Divider")).toBe("own");
    expect(itemFit(siteLibrary, "Hero")).toBe("page");
    // A section that floats at its own size on a site (#1725).
    expect(itemFit(siteLibrary, "ContactButtons")).toBe("own");
    expect(itemFit(siteLibrary, "Footer")).toBe("page");
    // A type the library doesn't have is drawn as an element would be.
    expect(itemFit(siteLibrary, "Unknown")).toBe("own");
  });
});

describe("the preview's words (#1736)", () => {
  it("joins two hints' text with a space, not running them together", () => {
    expect(textOf("<p><span>Add a phone number</span><span>Turn on a button</span></p>")).toBe(
      "Add a phone number Turn on a button",
    );
    expect(textOf("<p> </p>")).toBeUndefined();
  });
});
