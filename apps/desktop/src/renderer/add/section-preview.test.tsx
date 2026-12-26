// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import type { NodeDoc, SharedSectionId } from "@webforge/model";
import {
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  siteLibrary,
} from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { shownPostOf } from "../editor/shown-post.js";
import { SITE_CSS_DEBOUNCE_MS } from "../editor/site-css.js";
import { sitePosts, sitePostsOf } from "../editor/site-posts.js";
import { canvasImageResolver } from "../media/index.js";
import { addBlog } from "../site/index.js";
import { canvasSettingsContext } from "../site-settings/index.js";
import { editPage, sessionWith } from "../testing/fixtures.js";
import { ownItemContexts, previewContext, sampleNode } from "./preview-samples.js";
import { createSectionPreviews, itemFit, textOf } from "./section-preview.js";
import { HOURS, SHOP_HASH, setUp, shopPhoto, theme } from "./section-preview.test-helper.js";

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

/** Waits until a change to the site has settled, and what follows it is drawn. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, SITE_CSS_DEBOUNCE_MS + 20)));

describe("createSectionPreviews (UX-10)", () => {
  it("draws a section with its defaults and the CSS its classes need, in a shadow root", async () => {
    const { previews, compileCss } = setUp();

    const root = await shown(
      previews({ type: "Hero", label: "Hero", category: "Heroes", icon: "star" }),
    );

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
      icon: "star",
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
      library: () => library,
      theme: () => theme,
      sharedSection: () => section,
      sharedContext: () => EDITOR_RENDER_CONTEXT,
      compileCss,
    });
    const item = {
      type: HOURS,
      label: "Hours",
      category: "Shared sections",
      icon: "star",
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
      library: () => siteLibrary,
      theme: () => current,
      sharedSection: () => undefined,
      sharedContext: () => EDITOR_RENDER_CONTEXT,
      compileCss,
    });
    const hero = { type: "Hero", label: "Hero", category: "Heroes", icon: "star" };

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

    expect(
      previews({ type: "Heading", label: "Heading", category: "Text", icon: "star" }),
    ).toBeNull();
    expect(
      previews({
        type: "shared-gone",
        label: "Gone",
        category: "Shared sections",
        icon: "star",
        sharedSectionId: "shared-gone" as SharedSectionId,
      }),
    ).toBeNull();
    expect(
      await shown(previews({ type: "Hero", label: "Hero", category: "Heroes", icon: "star" })),
    ).toBeNull();
  });
});

describe("the Add panel's previews as the section looks once filled in (#1175)", () => {
  it("has no card for a section that shows nothing, so no empty card opens", async () => {
    const { compileCss } = setUp();
    const empty = "shared-empty" as SharedSectionId;
    const previews = createSectionPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      // A shared section kept with nothing in it yet, drawn as the site holds it.
      sharedSection: (id) =>
        id === empty ? { type: "Section", props: { id: "e", content: [] } } : undefined,
      sharedContext: () => EDITOR_RENDER_CONTEXT,
      compileCss,
    });

    expect(
      previews({
        type: empty,
        label: "Empty",
        category: "Shared",
        icon: "star",
        sharedSectionId: empty,
      }),
    ).toBeNull();
    expect(compileCss).not.toHaveBeenCalled();
    // A Gallery's is drawn with its sample images.
    const root = await shown(
      previews({ type: "Gallery", label: "Gallery", category: "Galleries", icon: "star" }),
    );
    expect(root?.querySelectorAll(".site-gallery-image")).toHaveLength(6);
  });

  it("draws a section a third of its size, and at least 120 px tall", async () => {
    const { previews } = setUp();
    const root = await shown(
      previews({ type: "Hero", label: "Hero", category: "Heroes", icon: "star" }),
    );
    const css = root?.querySelector("style")?.textContent ?? "";
    expect(css).toContain(".wf-preview { width: 960px; min-height: 360px;");
    expect(css).toContain("transform: scale(0.3333333333333333)");
  });

  it("draws the Contact buttons, which float on a site, at their own size; a shared copy as a page (#1725)", async () => {
    const { compileCss } = setUp();
    const shared = "shared-buttons" as SharedSectionId;
    const context = previewContext();
    const previews = createSectionPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      sharedSection: (id) =>
        id === shared ? (sampleNode(siteLibrary, "ContactButtons") ?? undefined) : undefined,
      // With the details its buttons need, or they show nothing.
      sharedContext: () => context,
      compileCss,
    });
    const cssOf = async (item: Parameters<typeof previews>[0]) =>
      (await shown(previews(item)))?.querySelector("style")?.textContent ?? "";

    const own = await cssOf({
      type: "ContactButtons",
      label: "Contact buttons",
      category: "Contact",
      icon: "star",
    });
    expect(own).toContain(".wf-preview { width: 320px; min-height: 120px;");
    expect(own).toContain("transform: scale(1)");
    cleanup();
    // A shared section is drawn as the site holds it, as a page, whatever its kind.
    const page = await cssOf({
      type: shared,
      label: "Buttons",
      category: "Shared",
      icon: "star",
      sharedSectionId: shared,
    });
    expect(page).toContain(".wf-preview { width: 960px;");
  });
});

describe("the Add panel's previews of shared sections, with the site's own pictures and details (#2837)", () => {
  const { settings } = starterSite();
  const HERO = { type: "Hero", label: "Hero", category: "Heroes", icon: "star" };
  const shared = {
    type: HOURS,
    label: "Shop",
    category: "Shared",
    icon: "star",
    sharedSectionId: HOURS,
  };
  /** The previews as the Add area makes them, of a site whose shared section is `section`. */
  function ofSite(section: NodeDoc, contact: Partial<typeof settings.contact> = {}) {
    const { compileCss } = setUp();
    const listeners = new Set<() => void>();
    let site = {
      ...starterSite(),
      settings: { ...settings, contact: { ...settings.contact, ...contact } },
      media: shopPhoto(),
    };
    const own = ownItemContexts({
      siteNow: () => site,
      bindingsOf: canvasSettingsContext,
      imagesOf: canvasImageResolver,
      postsNow: sitePosts(() => site),
      postNow: () => undefined,
    });
    const previews = createSectionPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      sharedSection: () => section,
      sharedContext: () => own().own.bare,
      compileCss,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    const setMedia = (media: typeof site.media) =>
      act(() => {
        site = { ...site, media };
        for (const listener of listeners) listener();
      });
    return { previews, compileCss, setMedia };
  }
  /** A Section holding only an Image, which has the shop's picture. */
  const photo: NodeDoc = {
    type: "Section",
    props: {
      id: "s",
      content: [{ type: "Image", props: { id: "i", image: { mediaId: "shop" } } }],
    },
  };

  it("draws its picture, so one holding only an Image has a card", async () => {
    const { previews } = ofSite(photo);
    const root = await shown(previews(shared));
    expect(root?.querySelector("img")?.getAttribute("src")).toBe(
      `webforge-media://original/${SHOP_HASH}`,
    );
  });

  it("draws the site's contact details, and no sample of one it hasn't set", async () => {
    const { previews } = ofSite(
      { type: "ContactDetails", props: { id: "c" } },
      { phone: "+44 20 7946 0000", email: "" },
    );
    const words = (await shown(previews(shared)))?.querySelector(".wf-preview")?.textContent;
    expect(words).toContain("+44 20 7946 0000");
    expect(words).not.toContain("example.com");
  });

  it("draws the card shown again once a change to Media has settled, not at every key", async () => {
    const { previews, compileCss, setMedia } = ofSite(photo);
    const root = await shown(previews(shared));
    const alt = () => root?.querySelector("img")?.getAttribute("alt");
    expect(alt()).toBe("Our shop front");

    for (const typed of ["O", "Ou", "Our door"]) setMedia(shopPhoto(typed));
    expect(compileCss).toHaveBeenCalledTimes(1);
    await settle();
    expect(alt()).toBe("Our door");
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("draws nothing for a closed card, or a library section, when Media changes", async () => {
    const { previews, compileCss, setMedia } = ofSite(photo);
    // The panel asks for each row's card, whether or not it's open.
    previews(shared);
    await shown(previews(HERO));
    expect(compileCss).toHaveBeenCalledTimes(1);

    setMedia(shopPhoto("Our door"));
    previews(shared);
    await settle();
    expect(compileCss).toHaveBeenCalledTimes(1);
  });
});

describe("the Add panel's previews of shared sections, with the site's own posts (#2856)", () => {
  const card = {
    type: HOURS,
    label: "News",
    category: "Shared",
    icon: "star",
    sharedSectionId: HOURS,
  };
  /** The previews as the Add area makes them, of `session`'s site, whose shared section is `section`. */
  function ofSession(session: ReturnType<typeof sessionWith>, section: NodeDoc) {
    const { document } = session.history;
    const own = ownItemContexts({
      siteNow: () => document.getState(),
      bindingsOf: canvasSettingsContext,
      imagesOf: canvasImageResolver,
      postsNow: sitePostsOf(session),
      postNow: () => undefined,
    });
    return createSectionPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      sharedSection: () => section,
      sharedContext: () => own().own.bare,
      compileCss: setUp().compileCss,
      subscribe: (listener) => document.subscribe(listener),
    });
  }
  const latest = (title: string): NodeDoc => ({ type: "LatestPosts", props: { id: "l", title } });
  const wordsOf = (root: ShadowRoot | null) => root?.querySelector(".wf-preview")?.textContent;

  it("draws the site's posts under its title, and without one", async () => {
    const session = sessionWith();
    addBlog(session);
    for (const title of ["News", ""]) {
      const words = wordsOf(await shown(ofSession(session, latest(title))(card)));
      expect(words).toContain(title);
      expect(words).toContain("Our first post");
      cleanup();
    }
  });

  it("has a card without a title only while the site has a Blog", () => {
    const session = sessionWith();
    const previews = ofSession(session, latest(""));
    expect(previews(card)).toBeNull();
    addBlog(session);
    expect(previews(card)).not.toBeNull();
    session.history.undo();
    expect(previews(card)).toBeNull();
  });

  it("follows a post's title once it has settled", async () => {
    const session = sessionWith();
    const postId = addBlog(session);
    const root = await shown(ofSession(session, latest(""))(card));
    act(() =>
      editPage(session, postId, (post) => {
        post.title = "Spring menu";
      }),
    );
    await settle();
    expect(wordsOf(root)).toContain("Spring menu");
  });

  it("is the same with a post shown: a card stands for the section on any page (#2904)", async () => {
    const session = sessionWith();
    addBlog(session);
    expect(shownPostOf(session)()).toBeDefined();
    const tags: NodeDoc = {
      type: "Section",
      props: {
        id: "s",
        content: [
          {
            type: "Heading",
            props: { id: "h", text: "A title", bindings: { text: "item.title" } },
          },
          { type: "ShareButtons", props: { id: "b" } },
        ],
      },
    };
    expect(wordsOf(await shown(ofSession(session, tags)(card)))).toBe("A title");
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
