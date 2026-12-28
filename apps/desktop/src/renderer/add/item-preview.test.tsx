// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import type { NodeDoc } from "@webforge/model";
import { type ComponentLibrary, siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { EditorSession } from "../editor/editor-session.js";
import { shownPostOf } from "../editor/shown-post.js";
import { SITE_CSS_DEBOUNCE_MS } from "../editor/site-css.js";
import { sitePostsOf } from "../editor/site-posts.js";
import { previewTheme, themePreviewOf } from "../editor/theme-preview.js";
import { canvasImageResolver } from "../media/index.js";
import { addBlog } from "../site/index.js";
import { canvasSettingsContext } from "../site-settings/index.js";
import { editPage, sessionWith } from "../testing/fixtures.js";
import { stubFrames } from "../testing/frames.test-helper.js";
import { createItemPreviews, smallestText } from "./item-preview.js";
import { ownItemContexts, previewContext, sampleNode } from "./preview-samples.js";
import { SHOP_HASH, setUp, shopPhoto, theme } from "./section-preview.test-helper.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Lets `ms` pass, and what it set going. */
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe("createItemPreviews (3.13a)", () => {
  it("draws the item as it is, at each device's width, in a frame that runs no scripts", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      compileCss,
    });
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

  it("draws an item again with another list of components (#2158)", async () => {
    const { compileCss } = setUp();
    const buttonDef = siteLibrary.components.Button;
    if (buttonDef === undefined) throw new Error("No Button");
    let library: ComponentLibrary = siteLibrary;
    const previews = createItemPreviews({
      library: () => library,
      theme: () => theme,
      compileCss,
    });
    const button: NodeDoc = { type: "Button", props: { id: "b", label: "Book now", link: "" } };
    const { container, rerender } = render(previews(button, "mobile"));
    await wait(0);
    const frame = () => container.querySelector("iframe");
    expect(frame()?.getAttribute("srcdoc")).toContain("Book now");

    library = {
      components: {
        ...siteLibrary.components,
        Button: { ...buttonDef, render: () => <p>The site’s own button</p> },
      },
    };
    rerender(previews(button, "mobile"));
    await wait(SITE_CSS_DEBOUNCE_MS + 20);

    expect(frame()?.getAttribute("srcdoc")).toContain("The site’s own button");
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
    const source = { library: () => siteLibrary, theme: () => theme, compileCss };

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
      library: () => siteLibrary,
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
    loaded.body.innerHTML = '<p class="text-(--wf-on-primary-300)!">On a shade</p>';
    Object.defineProperty(frame, "contentDocument", { configurable: true, value: loaded });
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    expect(loaded.head.querySelector("style[data-webforge-theme-preview]")?.textContent).toContain(
      "--color-primary",
    );
    // And the text's on a shade of it, which the drawing has (#2974).
    expect(loaded.head.querySelector("style[data-webforge-theme-preview]")?.textContent).toContain(
      "--wf-on-primary-300: oklch(",
    );
  });

  it("draws both devices from one compile of the item as it is (3.13a review)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      compileCss,
    });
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
    const previews = createItemPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      compileCss,
    });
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
    const previews = createItemPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      compileCss,
    });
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
    const previews = createItemPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      compileCss,
    });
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

  it("fits its outline to an element scaled down, with no bare strip beside it (#2837)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews(
      { library: () => siteLibrary, theme: () => theme, compileCss },
      { ...previewContext(), image: canvasImageResolver(shopPhoto()) },
    );
    const image: NodeDoc = { type: "Image", props: { id: "i", image: { mediaId: "shop" } } };
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
    // Four times as tall as an element is drawn.
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);

    const { container } = render(previews(image, "desktop"));
    await wait(20);
    const frame = container.querySelector("iframe");
    expect(frame?.style.transform).toBe("translate(0px, 0px) scale(0.25)");
    expect(frame?.parentElement?.style.width).toBe("160px");
    expect(frame?.parentElement?.style.height).toBe("200px");
    width.mockRestore();
    height.mockRestore();
  });

  it("shows the last drawing as it was fitted until the next kind is drawn (#1712)", async () => {
    const { compileCss } = setUp();
    const previews = createItemPreviews({
      library: () => siteLibrary,
      theme: () => theme,
      compileCss,
    });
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
});

describe("Style This… with the site's contact details and pictures (#1772, #1785, #2837)", () => {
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
  function styleThis(current: () => ReturnType<typeof withContact>, media = shopPhoto) {
    const { compileCss } = setUp();
    const listeners = new Set<() => void>();
    // As the theme area gives it.
    let pictures = media();
    const context = ownItemContexts({
      siteNow: () => ({ settings: current(), media: pictures }),
      bindingsOf: canvasSettingsContext,
      imagesOf: canvasImageResolver,
      postsNow: () => undefined,
      postNow: () => undefined,
    });
    const previews = createItemPreviews(
      {
        library: () => siteLibrary,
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
    const setMedia = (next: typeof pictures) => {
      pictures = next;
      changed();
    };
    return { previews, compileCss, changed, setMedia };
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

  /** What `node`'s preview draws, as a document to look in. */
  async function drawnPage(node: NodeDoc, media?: typeof shopPhoto) {
    const { previews } = styleThis(fixed(withContact("", "")), media);
    const { page } = await shownPreview(previews, node);
    return new DOMParser().parseFromString(page(), "text/html");
  }
  const ORIGINAL = `webforge-media://original/${SHOP_HASH}`;
  const image: NodeDoc = { type: "Image", props: { id: "i", image: { mediaId: "shop" } } };

  it("draws a section's background image, with its overlay over it (#2837)", async () => {
    const page = await drawnPage({
      type: "Faq",
      props: {
        id: "f",
        backgroundImage: { mediaId: "shop" },
        overlay: "60",
        overlayColor: "neutral",
      },
    });
    const picture = page.querySelector("picture");
    expect(picture?.querySelector("img")?.getAttribute("src")).toBe(ORIGINAL);
    expect(picture?.nextElementSibling?.className).toContain("bg-neutral");
  });

  it("draws an Image's picture, and the canvas's placeholder once it has gone from Media (#2837)", async () => {
    const src = (page: Document) => page.querySelector("img")?.getAttribute("src");
    expect(src(await drawnPage(image))).toBe(ORIGINAL);
    cleanup();
    expect(src(await drawnPage(image, () => ({})))).toMatch(/^data:image\/svg\+xml/);
  });

  it("draws the preview shown again once Media changes (#2837)", async () => {
    const { previews, compileCss, setMedia } = styleThis(fixed(withContact("", "")));
    const { page } = await shownPreview(previews, image);
    expect(page()).toContain("Our shop front");
    setMedia(shopPhoto("Our door"));
    await wait(SITE_CSS_DEBOUNCE_MS + 20);
    expect(page()).toContain("Our door");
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
      expect(shown.words).toBe("Turn on Call, WhatsApp or Email in Style › Options");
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

describe("Style This… with the site's posts and the post shown (#2856, #2904)", () => {
  /** Style This's preview of `node`, drawn from `session` as the theme area gives it. */
  async function styled(session: EditorSession, node: NodeDoc) {
    const { document } = session.history;
    const { compileCss } = setUp();
    const previews = createItemPreviews(
      {
        library: () => siteLibrary,
        theme: () => theme,
        compileCss,
        subscribe: (listener) => document.subscribe(listener),
      },
      ownItemContexts({
        siteNow: () => document.getState(),
        bindingsOf: canvasSettingsContext,
        imagesOf: canvasImageResolver,
        postsNow: sitePostsOf(session),
        postNow: shownPostOf(session),
      }),
    );
    const { container } = render(previews(node, "desktop", undefined, true));
    await wait(0);
    return {
      /** The page drawn, or `null` when nothing is. */
      page: () => {
        const html = container.querySelector("iframe")?.getAttribute("srcdoc");
        return html == null ? null : new DOMParser().parseFromString(html, "text/html").body;
      },
      words: () => container.querySelector("p")?.textContent ?? "",
      compileCss,
    };
  }
  const settled = () => wait(SITE_CSS_DEBOUNCE_MS + 20);

  /** A site showing its Blog's first post, tagged News, with its web address. */
  function onPost({ tags = "News", url = "https://rosasbakery.co.uk/" } = {}) {
    const session = sessionWith();
    const home = session.ui.getState().pageId;
    const postId = addBlog(session);
    const setEntry = (entry: Readonly<Record<string, string>>) =>
      editPage(session, postId, (post) => {
        post.entry = { ...post.entry, ...entry };
      });
    const rename = (title: string) =>
      editPage(session, postId, (post) => {
        post.title = title;
      });
    if (tags !== "") setEntry({ tags });
    session.edit("props", "Web address", (draft) => {
      draft.settings.address.url = url;
    });
    return { session, home, setEntry, rename };
  }
  const latest: NodeDoc = { type: "LatestPosts", props: { id: "l", title: "News" } };
  const postTags: NodeDoc = { type: "PostTags", props: { id: "t" } };
  const share: NodeDoc = { type: "ShareButtons", props: { id: "s" } };
  const title: NodeDoc = {
    type: "Heading",
    props: { id: "h", text: "Post title", bindings: { text: "item.title" } },
  };

  it("shows a Latest posts with the site's posts, and follows a changed title (#2856)", async () => {
    const { session, home, rename } = onPost();
    session.showPage(home);
    const { page } = await styled(session, latest);
    expect(page()?.textContent).toContain("Our first post");

    act(() => rename("Spring menu"));
    await settled();
    expect(page()?.textContent).toContain("Spring menu");
  });

  it("shows a Latest posts' title alone with no Blog, or why it has nothing to show (#2856)", async () => {
    const { page } = await styled(sessionWith(), latest);
    expect(page()?.textContent?.trim()).toBe("News");
    cleanup();
    const untitled = await styled(sessionWith(), { type: "LatestPosts", props: { id: "l" } });
    expect(untitled.page()).toBeNull();
    expect(untitled.words()).toBe(
      "Add a blog (Site panel › Add Page › Blog) to list its posts here",
    );
  });

  it("shows the post's own tags, share links and title, and follows a changed tag (#2904)", async () => {
    const { session, setEntry } = onPost();
    const links = await styled(session, share);
    expect(links.page()?.querySelectorAll("a")).toHaveLength(5);
    expect(links.page()?.innerHTML).toContain(
      encodeURIComponent("https://rosasbakery.co.uk/blog/"),
    );
    cleanup();
    expect((await styled(session, title)).page()?.textContent).toContain("Our first post");
    cleanup();

    const { page, compileCss } = await styled(session, postTags);
    expect(page()?.textContent).toContain("News");
    act(() => setEntry({ tags: "Recipes" }));
    await settled();
    expect(page()?.textContent).toContain("Recipes");
    expect(compileCss).toHaveBeenCalledTimes(2);
  });

  it("says what the post hasn't got in the canvas's words, and draws nothing (#2904)", async () => {
    const { session, setEntry } = onPost({ tags: "", url: "" });
    setEntry({ date: "" });
    const date: NodeDoc = {
      type: "Text",
      props: { id: "d", text: "<p>Date</p>", bindings: { text: "item.date" } },
    };
    for (const [node, words] of [
      [postTags, "The post's Tags: add it in Page Settings"],
      [date, "The post's Date: add it in Page Settings"],
      [
        share,
        "Share buttons show once your site has its web address: add it in Site Settings › Web address",
      ],
    ] as const) {
      const shown = await styled(session, node);
      expect(shown.page()).toBeNull();
      expect(shown.words()).toBe(words);
      cleanup();
    }
  });

  it("leaves the hints out of a Section that shows something else (§8.2, #2904)", async () => {
    const { session } = onPost({ tags: "", url: "" });
    const { page, words } = await styled(session, {
      type: "Section",
      props: { id: "s", content: [postTags, share, title] },
    });
    expect(page()?.textContent?.trim()).toBe("Our first post");
    expect(words()).toBe("");
  });

  it("shows what is bound to a post as its own words on another page (#2904)", async () => {
    const { session, home } = onPost();
    session.showPage(home);
    expect((await styled(session, title)).page()?.textContent).toContain("Post title");
    cleanup();
    const none = await styled(session, postTags);
    expect(none.page()).toBeNull();
    expect(none.words()).toBe("Nothing to show yet");
  });
});
