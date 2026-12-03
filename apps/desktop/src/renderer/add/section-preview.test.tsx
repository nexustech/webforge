// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import type { NodeDoc, SharedSectionId } from "@webforge/model";
import { renderNodesToHtml, siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { SITE_CSS_DEBOUNCE_MS } from "../editor/site-css.js";
import { previewTheme, themePreviewOf } from "../editor/theme-preview.js";
import { canvasSettingsContext } from "../site-settings/index.js";
import { stubFrames } from "../testing/frames.test-helper.js";
import {
  createItemPreviews,
  createSectionPreviews,
  itemFit,
  ownItemContexts,
  previewContext,
  SAMPLE_LIST,
  sampleNode,
  showsAnything,
  smallestText,
  textOf,
} from "./section-preview.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HOURS = "shared-hours" as SharedSectionId;
const { theme } = starterSite();
/** The section "Opening hours" stores: the same object until it is edited, as in the document. */
const HOURS_SECTION: NodeDoc = {
  type: "Section",
  props: { id: "s", content: [{ type: "Heading", props: { id: "t", text: "Opening hours" } }] },
};

function setUp(status: "compiled" | "failed" = "compiled") {
  const compileCss = vi.fn(async () =>
    status === "compiled"
      ? {
          status,
          css: '@font-face {\n  font-family: "Inter";\n  src: url("webforge-font:inter-latin-400-normal.woff2");\n}\n.wf-hero{color:red}',
          bodyClass: "flex min-h-screen flex-col bg-base-100 font-sans text-base-content",
        }
      : { status },
  );
  const previews = createSectionPreviews({
    library: siteLibrary,
    theme: () => theme,
    sharedSection: (id) => (id === HOURS ? HOURS_SECTION : undefined),
    compileCss,
  });
  return { previews, compileCss };
}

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
  /** A section as its preview draws it: its defaults and sample, with sample site details. */
  const sampled = (type: string) => {
    const node = sampleNode(siteLibrary, type);
    if (node === undefined) throw new Error(`no ${type}`);
    const page = document.createElement("div");
    page.innerHTML = renderNodesToHtml([node], siteLibrary, previewContext());
    return page;
  };
  const sections = Object.entries(siteLibrary.components)
    .filter(([, definition]) => definition.place === "section")
    .map(([type]) => type);

  it("draws every section with something to see, a Section with its sample heading and text", () => {
    for (const type of sections) {
      expect([type, showsAnything(sampled(type).innerHTML)]).toEqual([type, true]);
    }
    // A Section's sample (#1450): an instruction, so no one keeps it as their own words (T10).
    const section = sampled("Section");
    expect(section.querySelector(".site-heading")?.textContent).toBe("A heading for this section");
    expect(section.querySelector(".site-text")?.textContent).toBe(
      "Write something for this section.",
    );
    // A sample never goes on the page: the Section added is empty.
    expect(siteLibrary.components.Section?.defaults.content).toEqual([]);
  });

  it("draws each section's items, and what the site gives it as samples, never the site's own", () => {
    // A Gallery's images: the space each takes.
    expect(sampled("Gallery").querySelectorAll(".site-gallery-image")).toHaveLength(6);
    // The FAQ's, Features' and Stats' own sample items.
    expect(sampled("Faq").textContent).toContain("When are you open?");
    // Latest posts: three sample posts, newest first.
    const posts = sampled("LatestPosts").textContent;
    expect(posts).toContain("Our new opening hours");
    expect(posts).toContain("A look behind the scenes");
    // Contact buttons and details: a sample phone number and email address.
    const buttons = sampled("ContactButtons");
    expect(buttons.querySelector('a[href^="tel:"]')).not.toBeNull();
    expect(buttons.querySelector('a[href^="mailto:hello@example.com"]')).not.toBeNull();
    expect(sampled("ContactDetails").textContent).toContain("01632 960123");
    // A sample never goes on the page: the Gallery added is empty.
    expect(siteLibrary.components.Gallery?.defaults.images).toEqual([]);
  });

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

  it("gives the same sample node each time, so its drawing is kept, and none for a type it hasn't", () => {
    expect(sampleNode(siteLibrary, "Gallery")).toBe(sampleNode(siteLibrary, "Gallery"));
    expect(sampleNode(siteLibrary, "NoSuchKind")).toBeUndefined();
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

/** Lets `ms` pass, and what it set going. */
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe("createItemPreviews (3.13a)", () => {
  it("draws the item as it is, at each device's width, in a frame that runs no scripts", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({ library: siteLibrary, theme: () => theme, compileCss });
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };

    const { container, rerender } = render(previews(button, "mobile"));
    // The space it takes until it's drawn, then hidden, not removed: a node removed mid-Tab threw
    // a dialog's focus back to the dialog (#1672).
    const space = container.querySelector<HTMLElement>("div[aria-hidden]");
    expect(space?.hidden).toBe(false);
    await wait(0);
    const frame = () => container.querySelector("iframe");
    expect(space?.isConnected).toBe(true);
    expect(space?.hidden).toBe(true);

    expect(frame()?.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame()?.style.width).toBe("375px");
    const page = frame()?.getAttribute("srcdoc") ?? "";
    expect(page).toContain("Book now");
    // Without its link yet, greyed out as the canvas draws it (#1256).
    expect(page).toContain("btn-disabled");
    expect(page).toContain(".wf-hero{color:red}");
    // Its own font faces: a frame is a document of its own.
    expect(page).toContain("@font-face");
    expect(page).toContain(`data-theme="${theme.preset}"`);

    // Drawn again once the change has settled, as the site CSS is.
    rerender(previews({ ...button, props: { ...button.props, label: "Call us" } }, "mobile"));
    await wait(0);
    expect(frame()?.getAttribute("srcdoc")).toContain("Book now");
    await wait(SITE_CSS_DEBOUNCE_MS + 20);
    expect(frame()?.getAttribute("srcdoc")).toContain("Call us");
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("draws the person's own item in the editor's context, and sample details only when given them (#1450)", async () => {
    const { compileCss } = setUp();
    const links: NodeDoc = { type: "SocialLinks", props: { id: "l" } };
    /** The page `previews` draws the Social links in. */
    const drawn = async (previews: ReturnType<typeof createItemPreviews>) => {
      const { container } = render(previews(links, "desktop"));
      await wait(0);
      const page = container.querySelector("iframe")?.getAttribute("srcdoc") ?? "";
      cleanup();
      return page;
    };
    const source = { library: siteLibrary, theme: () => theme, compileCss };

    // Style This: the site's own profiles, never sample ones.
    expect(await drawn(createItemPreviews(source))).not.toContain("example.com");
    // Theme Studio: sample profiles, to see the look against.
    expect(await drawn(createItemPreviews(source, previewContext()))).toContain(
      'href="https://example.com/facebook"',
    );
  });

  it("shows a colour being dragged in a frame once it has loaded, and none in one still loading (#1318)", async () => {
    const { compileCss } = setUp();
    const session = { history: {} };
    const previews = createItemPreviews({
      library: siteLibrary,
      theme: () => theme,
      compileCss,
      themePreview: themePreviewOf(session),
    });
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };
    const { container } = render(previews(button, "mobile"));
    await wait(0);
    const frame = container.querySelector("iframe");
    if (frame === null) throw new Error("no frame");

    // A frame between documents: its document has no head yet. Dragging must not throw, which took
    // the whole window down (#1318).
    const loading = { head: null, body: null };
    Object.defineProperty(frame, "contentDocument", { configurable: true, value: loading });
    const dragged = { ...theme, colors: { ...theme.colors, primary: { l: 0.6, c: 0.2, h: 30 } } };
    const frames = stubFrames();
    expect(() =>
      act(() => {
        previewTheme(session, dragged);
        frames.run();
      }),
    ).not.toThrow();

    // Loaded: the colour shows over the drawing's CSS.
    const loaded = document.implementation.createHTMLDocument();
    Object.defineProperty(frame, "contentDocument", { configurable: true, value: loaded });
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    expect(loaded.head.querySelector("style[data-webforge-theme-preview]")?.textContent).toContain(
      "--color-primary",
    );
  });

  it("draws both devices from one compile of the item as it is (3.13a review)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({ library: siteLibrary, theme: () => theme, compileCss });
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };

    const { container } = render(
      <>
        {previews(button, "desktop")}
        {previews(button, "mobile")}
      </>,
    );
    await wait(0);

    expect(container.querySelectorAll("iframe")).toHaveLength(2);
    expect(container.querySelector("iframe")?.style.width).toBe("1280px");
    expect(compileCss).toHaveBeenCalledOnce();
  });

  it("draws a kind with its look, and again in a theme given anew (#613, CT-11)", async () => {
    const compileCss = vi.fn(async () => ({ status: "compiled" as const, css: "", bodyClass: "" }));
    const previews = createItemPreviews({ library: siteLibrary, theme: () => theme, compileCss });
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };
    const looked = (lookCorners: string) => ({ ...theme, looks: { Button: { lookCorners } } });

    // As Theme Studio's strip does: the same preview, shown on, while the theme changes.
    const { container, rerender } = render(previews(button, "desktop", looked("full")));
    await wait(0);
    const page = () => container.querySelector("iframe")?.getAttribute("srcdoc") ?? "";
    expect(page()).toContain("rounded-full!");

    rerender(previews(button, "desktop", looked("none")));
    await wait(SITE_CSS_DEBOUNCE_MS + 20);
    expect(page()).toContain("rounded-none!");
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("draws a section as a page, never larger than the device, and shown at its place's width (CT-11)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({ library: siteLibrary, theme: () => theme, compileCss });
    const hero: NodeDoc = { type: "Hero", props: { id: "h" } };
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);

    const { container } = render(previews(hero, "desktop"));
    await wait(0);
    const frame = () => container.querySelector("iframe");
    expect(frame()?.style.transform).toBe("translate(0px, 0px) scale(0.5)");
    // A page has no box of its own.
    expect(frame()?.getAttribute("srcdoc")).not.toContain("--wf-box-width");
    width.mockReturnValue(2560);
    cleanup();
    const again = render(previews(hero, "desktop"));
    await wait(0);
    expect(again.container.querySelector("iframe")?.style.transform).toBe(
      "translate(0px, 0px) scale(1)",
    );
    width.mockRestore();
  });

  it("draws an element at its own size, in a box as wide as its place (#1712)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({ library: siteLibrary, theme: () => theme, compileCss });
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);

    const { container } = render(previews(button, "desktop"));
    await wait(0);
    const frame = container.querySelector("iframe");
    // Not scaled to the device's width, as a page is: a Button stays as big as it is.
    expect(frame?.style.transform).toBe("translate(0px, 0px) scale(1)");
    // Still as wide as the device, for its media queries.
    expect(frame?.style.width).toBe("1280px");
    const page = frame?.getAttribute("srcdoc") ?? "";
    // Its box: the place's width, a least height, and the containing block of anything fixed.
    expect(page).toContain("width: var(--wf-box-width)");
    expect(page).toContain("min-height: 72px");
    expect(page).toContain("contain: layout");
    expect(frame?.contentDocument?.documentElement.style.getPropertyValue("--wf-box-width")).toBe(
      "640px",
    );
    // The box shown is the place's width.
    expect(frame?.parentElement?.style.width).toBe("640px");
    width.mockRestore();
  });

  it("shows the last drawing as it was fitted until the next kind is drawn (#1712)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({ library: siteLibrary, theme: () => theme, compileCss });
    const hero: NodeDoc = { type: "Hero", props: { id: "h" } };
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };
    const { container, rerender } = render(previews(hero, "desktop"));
    await wait(0);
    const page = () => container.querySelector("iframe")?.getAttribute("srcdoc") ?? "";
    expect(page()).not.toContain("--wf-box-width");

    // Another kind chosen: the Hero stays a page while the Button is drawn, then the Button is boxed.
    rerender(previews(button, "desktop"));
    await wait(0);
    expect(page()).not.toContain("--wf-box-width");
    await wait(SITE_CSS_DEBOUNCE_MS + 20);
    expect(page()).toContain("Book now");
    expect(page()).toContain("--wf-box-width");
  });

  it("reads the smallest text drawn, not text hidden or in a closed details (#1725 review)", () => {
    document.body.innerHTML = `
      <div id="box">
        <h2 style="font-size: 24px">Questions</h2>
        <p style="font-size: 16px">Shown</p>
        <p style="font-size: 6px; display: none">Hidden</p>
        <details><summary style="font-size: 14px">Opening hours</summary>
          <p id="closed" style="font-size: 8px">Nine to five</p></details>
      </div>`;
    const box = document.getElementById("box") as HTMLElement;
    // Chromium gives a closed details' content a rect, but doesn't draw it: checkVisibility()
    // says so. The test DOM has no layout, so a stub plays Chromium's part.
    const closed = document.getElementById("closed") as HTMLElement;
    closed.checkVisibility = () => false;
    expect(smallestText(box)).toBe(14);
    closed.checkVisibility = () => true;
    expect(smallestText(box)).toBe(8);
    document.body.innerHTML = "<div id='empty'><span> </span></div>";
    expect(smallestText(document.getElementById("empty") as HTMLElement)).toBeUndefined();
  });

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

describe("Style This… with the site's contact details (#1772, #1785)", () => {
  const { settings } = starterSite();
  /** Site Settings with `phone` and `email` as the site's contact details. */
  const withContact = (phone: string, email: string) => ({
    ...settings,
    contact: { ...settings.contact, phone, email },
  });
  const buttons: NodeDoc = sampleNode(siteLibrary, "ContactButtons") ?? {
    type: "ContactButtons",
    props: { id: "c" },
  };
  /** Settings that stay the same object, as the document's do until they change. */
  const fixed = (shown: ReturnType<typeof withContact>) => () => shown;
  /** The line under the previews naming `details` as samples. */
  const sampleLine = (details: string) =>
    `Sample ${details}: add yours in Site Settings › Contact & hours`;

  /** Style This's previews, drawn from `current()`'s settings, with a way to say they changed. */
  function styleThis(current: () => ReturnType<typeof withContact>) {
    const { compileCss } = setUp();
    const listeners = new Set<() => void>();
    // As the theme area gives it.
    const context = ownItemContexts(current, canvasSettingsContext);
    const previews = createItemPreviews(
      {
        library: siteLibrary,
        theme: () => theme,
        compileCss,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      context,
    );
    const changed = () =>
      act(() => {
        for (const listener of listeners) listener();
      });
    return { previews, compileCss, changed };
  }

  /** What the preview of `node` shows: its page, and the words under it. */
  async function shownPreview(
    previews: ReturnType<typeof createItemPreviews>,
    node: NodeDoc,
    note = true,
  ) {
    const { container } = render(previews(node, "desktop", undefined, note));
    await wait(0);
    return {
      page: () => container.querySelector("iframe")?.getAttribute("srcdoc") ?? "",
      words: () => container.querySelector("p")?.textContent ?? "",
    };
  }

  it("shows the site's own contact details, with no line under it", async () => {
    const { previews } = styleThis(fixed(withContact("+44 20 7946 0000", "rosa@bakery.test")));
    const { page, words } = await shownPreview(previews, buttons);
    expect(page()).toContain("tel:");
    expect(page()).toContain("mailto:rosa@bakery.test");
    expect(page()).not.toContain("example.com");
    expect(words()).toBe("");
  });

  it("fills in the samples for the details the site hasn't set, and says so under it", async () => {
    const { previews } = styleThis(fixed(withContact("", "")));
    const { page, words } = await shownPreview(previews, buttons);
    // The Add panel's samples, the one set: never an empty box.
    expect(page()).toContain("mailto:hello@example.com");
    expect(page()).toContain("tel:");
    // Each named: the buttons show the phone and the email, not the business name or address.
    expect(words()).toBe(sampleLine("phone number and email address"));
  });

  it("says it once, under the first preview shown, not under each (#1785)", async () => {
    const { previews } = styleThis(fixed(withContact("", "")));
    const { page, words } = await shownPreview(previews, buttons, false);
    expect(page()).toContain("mailto:hello@example.com");
    expect(words()).toBe("");
  });

  it("fills in only what's missing: the site's phone, the sample email", async () => {
    const { previews } = styleThis(fixed(withContact("+44 20 7946 0000", "")));
    const { page, words } = await shownPreview(previews, buttons);
    expect(page()).toContain("mailto:hello@example.com");
    expect(page()).toContain("tel:+442079460000");
    // Which one is the sample (#1785).
    expect(words()).toBe(sampleLine("email address"));
  });

  it("draws the preview shown again once Site Settings change, and not for any other change", async () => {
    let current = withContact("", "");
    const { previews, compileCss, changed } = styleThis(() => current);
    const { page, words } = await shownPreview(previews, buttons);
    expect(words()).toBe(sampleLine("phone number and email address"));
    expect(compileCss).toHaveBeenCalledTimes(1);

    // Another change to the site: the same settings, the same context, nothing drawn again.
    changed();
    await wait(SITE_CSS_DEBOUNCE_MS + 20);
    expect(compileCss).toHaveBeenCalledTimes(1);

    // The email typed in Site Settings with Style This open: drawn again with it.
    current = withContact("+44 20 7946 0000", "rosa@bakery.test");
    changed();
    await wait(SITE_CSS_DEBOUNCE_MS + 20);
    expect(page()).toContain("mailto:rosa@bakery.test");
    expect(words()).toBe("");
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("says nothing under an item that shows no contact detail", async () => {
    const { previews } = styleThis(fixed(withContact("", "")));
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };
    const { page, words } = await shownPreview(previews, button);
    expect(page()).toContain("Book now");
    expect(words()).toBe("");
  });

  describe("an item that shows nothing: not drawn, its place kept, and why in the canvas's words (#1785)", () => {
    /** What Style This shows for `node`: whether it drew a frame, and the words in its place. */
    async function nothingShown(node: NodeDoc, settingsNow = withContact("", ""), note = true) {
      const { previews, compileCss } = styleThis(fixed(settingsNow));
      const { container } = render(previews(node, "desktop", undefined, note));
      await wait(0);
      const place = [...container.querySelectorAll<HTMLElement>("p")].at(0);
      return {
        frame: container.querySelector("iframe"),
        words: place?.textContent ?? "",
        height: place?.style.minHeight,
        compileCss,
      };
    }

    it("Social links without profiles: the canvas's hint, never in a picture (§8.2)", async () => {
      const shown = await nothingShown({ type: "SocialLinks", props: { id: "l" } });
      expect(shown.frame).toBeNull();
      expect(shown.words).toBe("Add your social profiles in Site Settings, under Social & sharing");
      // The place a preview takes kept, so switching to one that draws doesn't move the rest.
      expect(shown.height).toBe("80px");
      // Nothing to compile for what isn't drawn.
      expect(shown.compileCss).not.toHaveBeenCalled();
    });

    it("Contact buttons with none turned on: the new hint, whatever the details", async () => {
      const off: NodeDoc = {
        ...buttons,
        props: { ...buttons.props, call: false, whatsapp: false, email: false },
      };
      const shown = await nothingShown(off);
      expect(shown.frame).toBeNull();
      expect(shown.words).toBe(
        "Turn on the Call, WhatsApp or Email button in the Edit panel's Style tab, under Options",
      );
    });

    it("Contact buttons whose details are set but can't be linked to: no samples, the hint", async () => {
      const shown = await nothingShown(buttons, withContact("call us", "rosa"));
      expect(shown.frame).toBeNull();
      expect(shown.words).toBe(
        "Add a phone number or email address that visitors can use, in Site Settings › Contact & hours or in the Edit panel",
      );
    });

    it("keeps its place, without words, on the devices after the first", async () => {
      const shown = await nothingShown(
        { type: "SocialLinks", props: { id: "l" } },
        undefined,
        false,
      );
      expect(shown.frame).toBeNull();
      expect(shown.words).toBe("");
      expect(shown.height).toBe("80px");
    });
  });
});

describe("the preview's words (#1736)", () => {
  it("joins two hints' text with a space, not running them together", () => {
    expect(textOf("<p><span>Add a phone number</span><span>Turn on a button</span></p>")).toBe(
      "Add a phone number Turn on a button",
    );
    expect(textOf("<p> </p>")).toBeUndefined();
  });

  it("lists the sample details without a comma before and, as British English does", () => {
    expect(SAMPLE_LIST.format(["phone number", "email address", "address"])).toBe(
      "phone number, email address and address",
    );
  });
});
