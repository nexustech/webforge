import { siteTextFor } from "@webforge/i18n/site-text";
import type { NodeDoc } from "@webforge/model";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "../catalogue/index.js";
import { openWindow, runBehaviour } from "../component-test-kit.test-helper.js";
import { ENLARGE_ATTRIBUTE, EnlargeLink, singleLightboxHtml } from "../lightbox.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";
import type { RenderContext, ResolvedImage } from "../schema.js";

// The "lightbox" behaviour (2.7a) on a Gallery as the export renders it.

/** Image `id` as the export resolves it: its full-size file is `assets/img/<id>-1600.jpg`. */
const resolved = (id: string): ResolvedImage => ({
  sources: [
    {
      type: "image/webp",
      srcset: `assets/img/${id}-640.webp 640w, assets/img/${id}-1600.webp 1600w`,
    },
  ],
  src: `assets/img/${id}-1600.jpg`,
  fallback: { type: "image/jpeg", srcset: `assets/img/${id}-640.jpg 640w` },
  width: 1600,
  height: 1200,
  alt: `Photo ${id}`,
});
const context: RenderContext = { ...EDITOR_RENDER_CONTEXT, image: resolved };

const image = (id: string, caption = ""): NodeDoc => ({
  type: "GalleryImage",
  props: { id, image: { mediaId: id }, caption },
});

/** A Gallery of `ids`, the second one with a caption. */
const galleryOf = (ids: readonly string[]): NodeDoc => ({
  type: "Gallery",
  props: {
    id: "gallery",
    title: "Our work",
    images: ids.map((id, index) => image(id, index === 1 ? "Our oven" : "")),
  },
});

/** A page of its own with `nodes` (a Gallery of `ids`), and `lightbox.js` run on it. */
function page(ids = ["a", "b", "c"], nodes: readonly NodeDoc[] = [galleryOf(ids)]) {
  const happy = openWindow({ width: 1024, height: 768 });
  const window = happy as unknown as typeof globalThis;
  const { document } = window;
  const html = renderNodesToHtml(nodes, siteLibrary, context);
  // As the export does: the single-picture lightbox once, for a page with an Image that opens
  // larger (#646).
  const shared = html.includes(`${ENLARGE_ATTRIBUTE}=`)
    ? singleLightboxHtml(siteTextFor("en"))
    : "";
  document.body.innerHTML = `<button id="before">Before</button>${html}${shared}`;
  runBehaviour("lightbox", window);
  const dialog = document.querySelector<HTMLDialogElement>("dialog[data-wf-lightbox]");
  const items = [...document.querySelectorAll<HTMLAnchorElement>("a[data-wf-lightbox-item]")];
  const shown = () => document.querySelector<HTMLImageElement>("[data-wf-lightbox-image]");
  const text = (selector: string) => document.querySelector(selector)?.textContent;
  const button = (name: string) => {
    const found = dialog?.querySelector<HTMLButtonElement>(`[data-wf-lightbox-${name}]`);
    if (found == null) throw new Error(`No ${name} button`);
    return found;
  };
  return { window, document, dialog, items, shown, text, button };
}

describe("the lightbox behaviour (2.7a)", () => {
  it("opens the image clicked large, with its caption, and says which it is", () => {
    const { dialog, items, shown, text, window } = page();

    const click = new window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    items[1]?.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(dialog?.open).toBe(true);
    expect(shown()?.getAttribute("src")).toBe("assets/img/b-1600.jpg");
    expect(shown()?.alt).toBe("Photo b");
    expect(text("[data-wf-lightbox-caption]")).toBe("Our oven");
    expect(text("[data-wf-lightbox-status]")).toBe("2 of 3");
  });

  it("goes through the images with its buttons and the arrow keys, round past either end", () => {
    const { items, shown, text, button, dialog, window } = page();
    items[0]?.click();

    button("previous").click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/c-1600.jpg");
    expect(text("[data-wf-lightbox-status]")).toBe("3 of 3");
    button("next").click();
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
    dialog?.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    expect(text("[data-wf-lightbox-status]")).toBe("2 of 3");
    dialog?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
    // Alt+Left is the browser's Back.
    dialog?.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true }),
    );
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
  });

  it("leaves a picture with a link of its own out, counting and going through the rest (#1531)", () => {
    const linked: NodeDoc = {
      type: "Gallery",
      props: {
        id: "gallery",
        title: "Our work",
        images: [
          image("a"),
          {
            type: "GalleryImage",
            props: {
              id: "b",
              image: { mediaId: "b" },
              caption: "",
              link: { kind: "page", pageId: "about" },
            },
          },
          image("c"),
        ],
      },
    };
    const { items, shown, text, button } = page([], [linked]);
    // The linked one goes where its link says: it's no image of the larger view's.
    expect(items).toHaveLength(2);
    items[0]?.click();
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 2");

    // Next goes past the linked one, and the count is of those it shows.
    button("next").click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/c-1600.jpg");
    expect(text("[data-wf-lightbox-status]")).toBe("2 of 2");
    button("next").click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/a-1600.jpg");
    button("previous").click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/c-1600.jpg");
  });

  it("moves with a swipe, not with a mouse drag", () => {
    const { items, text, dialog, window } = page();
    items[0]?.click();
    const swipe = (from: number, to: number, pointerType = "touch") => {
      dialog?.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: from, pointerType }));
      dialog?.dispatchEvent(new window.PointerEvent("pointerup", { clientX: to, pointerType }));
    };

    swipe(300, 100);
    expect(text("[data-wf-lightbox-status]")).toBe("2 of 3");
    swipe(100, 300);
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
    swipe(100, 130);
    swipe(300, 100, "mouse");
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
  });

  it("follows the arrow keys and a swipe where text runs from right to left (#2984)", () => {
    const { items, text, dialog, window } = page();
    if (dialog !== null) dialog.style.direction = "rtl";
    items[0]?.click();
    const press = (key: string) =>
      dialog?.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
    const swipe = (from: number, to: number) => {
      const pointerType = "touch";
      dialog?.dispatchEvent(new window.PointerEvent("pointerdown", { clientX: from, pointerType }));
      dialog?.dispatchEvent(new window.PointerEvent("pointerup", { clientX: to, pointerType }));
    };

    // The next image is on the left, so a swipe to the right brings it in.
    press("ArrowLeft");
    expect(text("[data-wf-lightbox-status]")).toBe("2 of 3");
    press("ArrowRight");
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
    swipe(100, 300);
    expect(text("[data-wf-lightbox-status]")).toBe("2 of 3");
    swipe(300, 100);
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
  });

  it("has no image in its picture until one is opened, nor once it closes (#1924)", () => {
    const { items, dialog, document, shown } = page();
    const picture = document.querySelector("[data-wf-lightbox-picture]");
    // An `<img>` needs a `src`: the page as exported has none in the lightbox.
    expect(picture?.children).toHaveLength(0);
    expect(document.querySelectorAll("dialog img")).toHaveLength(0);

    items[0]?.click();
    expect(picture?.lastElementChild).toBe(shown());
    expect(shown()?.getAttribute("src")).toBe("assets/img/a-1600.jpg");

    dialog?.close();
    expect(picture?.children).toHaveLength(0);
    expect(shown()).toBeNull();

    // And back when one opens again, with its own sources only.
    items[2]?.click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/c-1600.jpg");
    expect(
      [...(picture?.children ?? [])].map((child) => child.getAttribute("srcset") ?? ""),
    ).toEqual([
      "assets/img/c-640.webp 640w, assets/img/c-1600.webp 1600w",
      "assets/img/c-640.jpg 640w",
    ]);
  });

  it("shows the image opened next after closing while one was still loading (#1924)", () => {
    const { items, dialog, shown } = page();
    items[0]?.click();
    // Closed before its file has loaded (happy-dom loads none): taken out with nothing left to
    // load, and no handler of its own to write to it later.
    const first = shown();
    dialog?.close();
    expect(first?.isConnected).toBe(false);
    expect(first?.hasAttribute("src")).toBe(false);
    expect(first?.hasAttribute("srcset")).toBe(false);

    items[1]?.click();
    expect(dialog?.open).toBe(true);
    expect(shown()?.getAttribute("src")).toBe("assets/img/b-1600.jpg");
    expect(shown()?.alt).toBe("Photo b");
  });

  it("gives the focus back to the image clicked when it closes", () => {
    const { items, dialog, document } = page();
    items[2]?.focus();
    items[2]?.click();

    dialog?.close();

    expect(document.activeElement).toBe(items[2]);
  });

  it("leaves a click with a modifier to the browser: the file in a new tab", () => {
    const { items, dialog, window } = page();

    const click = new window.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    });
    items[0]?.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(false);
    expect(dialog?.open).toBe(false);
  });

  it("hides its buttons for one image: there's nowhere to go", () => {
    const { button } = page(["a"]);

    expect(button("previous").hidden).toBe(true);
    expect(button("next").hidden).toBe(true);
  });

  it("shows the large image from its own sources, as wide as the screen", () => {
    const { items, document } = page();
    items[1]?.click();

    const picture = document.querySelector("[data-wf-lightbox-picture]");
    const sources = [...(picture?.querySelectorAll("source") ?? [])];
    expect(
      sources.map((source) => [source.getAttribute("srcset"), source.getAttribute("sizes")]),
    ).toEqual([["assets/img/b-640.webp 640w, assets/img/b-1600.webp 1600w", "100vw"]]);
    const shown = document.querySelector<HTMLImageElement>("[data-wf-lightbox-image]");
    expect(shown?.getAttribute("srcset")).toBe("assets/img/b-640.jpg 640w");
    expect(shown?.getAttribute("sizes")).toBe("100vw");
    // The next image replaces them, not adds to them.
    items[2]?.click();
    expect(picture?.querySelectorAll("source")).toHaveLength(1);
  });

  it("goes to the first and last image with Home and End, with the focus left on the page too", () => {
    const { items, text, dialog, document, window } = page();
    const press = (key: string) =>
      document.body.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
    items[1]?.click();

    // After a click Safari leaves the focus on the page, not in the dialog.
    press("End");
    expect(text("[data-wf-lightbox-status]")).toBe("3 of 3");
    press("Home");
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
    // Closed, the keys are the page's again.
    dialog?.close();
    press("End");
    expect(text("[data-wf-lightbox-status]")).toBe("1 of 3");
  });
});

describe("the lightbox of an Image that opens larger (3.20)", () => {
  const enlarged = (props: Record<string, unknown>, id = "it"): NodeDoc => ({
    type: "Image",
    props: { id, image: { mediaId: "shop" }, enlarge: true, ...props },
  });

  it("opens its one picture whole, with its caption, without moving or counting", () => {
    const { items, dialog, shown, text, document, window } = page(
      [],
      [enlarged({ shape: "portrait", caption: "The shop" })],
    );
    expect(items).toHaveLength(1);
    expect(document.querySelector("[data-wf-lightbox-previous]")).toBeNull();
    expect(document.querySelector("[data-wf-lightbox-status]")).toBeNull();

    const click = new window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    items[0]?.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(dialog?.open).toBe(true);
    expect(shown()?.getAttribute("src")).toBe("assets/img/shop-1600.jpg");
    expect(shown()?.alt).toBe("Photo shop");
    // The Image's caption.
    expect(text("[data-wf-lightbox-caption]")).toBe("The shop");
    // Whole: the picture's own shape, not the Image's crop, set on the picture it's in (#1924).
    const look = shown()?.parentElement?.className;
    expect(look).toContain("[&_img]:object-contain");
    expect(look).not.toContain("aspect");
    expect(shown()?.className).toBe("");

    items[0]?.focus();
    dialog?.close();
    expect(document.activeElement).toBe(items[0]);
  });

  it("shows no caption when the Image has none", () => {
    const { items, text } = page([], [enlarged({})]);
    items[0]?.click();

    expect(text("[data-wf-lightbox-caption]")).toBe("");
  });

  it("shares one lightbox on a page, each Image opening its own picture and caption in it (#646)", () => {
    const { items, shown, text, document } = page(
      [],
      [
        enlarged({ image: { mediaId: "shop" }, caption: "The shop" }, "one"),
        enlarged({ image: { mediaId: "oven" }, caption: "The oven" }, "two"),
        enlarged({ image: { mediaId: "bread" } }, "three"),
      ],
    );
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(items).toHaveLength(3);

    items[1]?.click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/oven-1600.jpg");
    expect(text("[data-wf-lightbox-caption]")).toBe("The oven");
    document.querySelector<HTMLDialogElement>("dialog")?.close();

    items[2]?.click();
    expect(shown()?.getAttribute("src")).toBe("assets/img/bread-1600.jpg");
    expect(text("[data-wf-lightbox-caption]")).toBe("");
  });

  it("leaves the arrow keys, Home, End and a swipe alone: there's nothing to go to (#646)", () => {
    const { items, dialog, shown, document, window } = page(
      [],
      [enlarged({}, "one"), enlarged({ image: { mediaId: "oven" } }, "two")],
    );
    items[0]?.click();
    // Anything that showed a picture again would set its address back.
    shown()?.setAttribute("src", "untouched");

    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End"]) {
      const press = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      document.body.dispatchEvent(press);
      expect(press.defaultPrevented, key).toBe(false);
    }
    dialog?.dispatchEvent(
      new window.PointerEvent("pointerdown", { pointerType: "touch", clientX: 300 }),
    );
    dialog?.dispatchEvent(
      new window.PointerEvent("pointerup", { pointerType: "touch", clientX: 100 }),
    );

    expect(shown()?.getAttribute("src")).toBe("untouched");
    expect(dialog?.open).toBe(true);
  });

  it("opens a picture of a site's own component, whose link itself has the mark (#2164)", () => {
    const { window, document } = page([], []);
    const link = (id: string) =>
      renderToStaticMarkup(
        EnlargeLink({
          href: `${id}.jpg`,
          name: id,
          siteText: siteTextFor("en"),
          alone: true,
          children: createElement("img", { src: `${id}-640.jpg`, alt: id }),
        }),
      );
    document.body.innerHTML = `${link("a")}${link("b")}${singleLightboxHtml(siteTextFor("en"))}`;
    runBehaviour("lightbox", window);
    const [, second] = document.querySelectorAll<HTMLAnchorElement>("a");
    second?.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(document.querySelector("dialog")?.open).toBe(true);
    expect(document.querySelector("[data-wf-lightbox-image]")?.getAttribute("src")).toBe("b.jpg");
  });
});
