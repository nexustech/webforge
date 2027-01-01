import { siteTextFor } from "@webforge/i18n/site-text";
import type { NodeDoc, ThemeTokens } from "@webforge/model";
import {
  AA_TEXT,
  contrastOn,
  hexToOklch,
  resolveTextColour,
  seenBehind,
  themePreset,
} from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { fieldsHiddenBy } from "../component-def.js";
import { renderNodesToHtml } from "../render-static.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { holdsOverfullSlot, overfillsSlots } from "../slots.js";
import { textDownTo, textNameIn } from "../text-around.js";
import { columnLayoutsFor, imageSizes, MAX_COLUMNS, MIN_COLUMNS } from "./column-layouts.js";
import { siteLibrary } from "./index.js";

const shop: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "assets/img/shop-640.webp 640w" }],
  src: "assets/img/shop-640.jpg",
  fallback: { type: "image/jpeg", srcset: "assets/img/shop-640.jpg 640w" },
  width: 640,
  height: 427,
  alt: "Our shop",
  objectPosition: "30% 50%",
};

/** The export's context: the image `shop`, and links to pages' files. */
const context: RenderContext = {
  siteText: siteTextFor("en"),
  navigation: [],
  link: (target) => `${target}.html`,
  href: () => "#",
  image: (id) => (id === "shop" ? shop : null),
  setting: () => undefined,
};

const render = (type: string, props: Record<string, unknown>, on: RenderContext = context) =>
  renderNodesToHtml([{ type, props: { id: "it", ...props } } as NodeDoc], siteLibrary, on);

/** `type` in a Section at Medium, 896 px wide, whose width an Image's `sizes` reads (3.21). */
const inSection = (type: string, props: Record<string, unknown>) =>
  render("Section", {
    contentWidth: "medium",
    content: [{ type, props: { id: "inside", ...props } }],
  });

describe("the Image element (2.9)", () => {
  it("shows its Media image with its focal point in view, its alt text and its caption", () => {
    const html = inSection("Image", {
      image: { mediaId: "shop", alt: "The window" },
      caption: " On Mill Street ",
      rounded: true,
    });

    expect(html).toContain('<figure class="site-image w-full mx-auto max-w-none">');
    // As wide as a section's column on Desktop, the window below (X2).
    expect(html).toContain('sizes="(min-width: 1024px) 896px, (min-width: 768px) 100vw, 100vw"');
    expect(html).toContain('alt="The window"');
    expect(html).toContain('style="object-position:30% 50%"');
    expect(html).toContain('class="h-auto w-full rounded-box"');
    expect(html).toContain(
      '<figcaption class="mt-2 text-center text-sm">On Mill Street</figcaption>',
    );
  });

  describe("its shadow's corners (#1571)", () => {
    const BARE = "site-image w-full mx-auto max-w-none";
    /** The figure's own classes, which its shadow is drawn round. */
    const figure = (props: Record<string, unknown>) => {
      const html = render("Image", { image: { mediaId: "shop" }, ...props });
      return /<figure class="([^"]*)"/.exec(html)?.[1];
    };

    it("are the picture's where it has Rounded corners, a caption under it or not", () => {
      const rounded = { rounded: true, lookShadow: "large" };
      expect(figure(rounded)).toBe(`${BARE} rounded-box shadow-lg!`);
      expect(figure({ ...rounded, caption: "On Mill Street" })).toBe(
        `${BARE} rounded-box shadow-lg!`,
      );
      expect(figure({ rounded: true, lookShadowInner: true })).toContain(" rounded-box ");
    });

    it("leave an Image with no shadow, or without Rounded corners, as it was", () => {
      expect(figure({ rounded: true })).toBe(BARE);
      expect(figure({ rounded: true, lookShadow: "default" })).toBe(BARE);
      expect(figure({ rounded: true, lookShadow: "none" })).toBe(`${BARE} shadow-none!`);
      expect(figure({ rounded: true, lookBorder: "thin" })).not.toContain("rounded-box");
      expect(figure({ rounded: false, lookShadow: "large" })).toBe(`${BARE} shadow-lg!`);
    });

    it("are only on the devices with a shadow", () => {
      const lookShadow = { $responsive: { desktop: "large", mobile: "none" } };
      expect(figure({ rounded: true, lookShadow })).toBe(
        `${BARE} md:rounded-box max-md:shadow-none! md:shadow-lg!`,
      );
    });

    it("are there for a shadow it has only when hovered, on the devices with that hover", () => {
      expect(figure({ rounded: true, hover: "shadow" })).toContain(`${BARE} rounded-box `);
      expect(figure({ rounded: true, hover: "liftShadow" })).toContain(`${BARE} rounded-box `);
      expect(figure({ rounded: true, hover: "lift" })).not.toContain("rounded-box");
      const hover = { $responsive: { desktop: "shadow", mobile: "none" } };
      expect(figure({ rounded: true, hover })).toContain(`${BARE} md:rounded-box `);
      expect(figure({ rounded: false, hover: "shadow" })).not.toContain("rounded-box");
    });

    it("give way to Corners chosen in Appearance, on the devices they're chosen for", () => {
      const rounded = { rounded: true, lookShadow: "large" };
      // Marked to win (`!`), over a class that isn't.
      expect(figure({ ...rounded, lookCorners: "none" })).toBe(
        `${BARE} rounded-box rounded-none! shadow-lg!`,
      );
      const lookCorners = { $responsive: { desktop: "default", mobile: "none" } };
      expect(figure({ ...rounded, lookCorners })).toBe(
        `${BARE} rounded-box max-md:rounded-none! shadow-lg!`,
      );
    });

    it("are its frame's, whatever Rounded corners says under it", () => {
      expect(figure({ frame: "browser", lookShadow: "large" })).toBe(
        `${BARE} rounded-box shadow-lg!`,
      );
      expect(figure({ frame: "phone", lookShadow: "large" })).toContain(
        "max-w-70 rounded-[2.5rem] shadow-lg!",
      );
      expect(figure({ frame: "phone" })).not.toContain("rounded");
    });
  });

  it("is as wide as its width token per device, where its alignment puts it", () => {
    const html = render("Image", {
      image: { mediaId: "shop" },
      width: { $responsive: { desktop: "medium", mobile: "full" } },
      alignment: "right",
    });

    // Mobile first: full width on Mobile, at most medium from Tablet up.
    expect(html).toContain('<figure class="site-image w-full ml-auto max-w-none md:max-w-md">');
    expect(html).toContain('alt="Our shop"');
    expect(html).not.toContain("<figcaption");
  });

  it("is full width above a device where it is narrower", () => {
    const html = render("Image", {
      image: { mediaId: "shop" },
      width: { $responsive: { desktop: "full", mobile: "small" } },
    });

    expect(html).toContain('<figure class="site-image w-full mx-auto max-w-xs md:max-w-none">');
  });

  it("shows a hint on the canvas without its image, and nothing in the export", () => {
    expect(render("Image", {})).toBe("");
    expect(render("Image", { image: { mediaId: "gone" } })).toBe("");

    const html = render("Image", {}, { ...context, emptyImage: () => "Choose an image" });
    expect(html).toContain("border-dashed");
    expect(html).toContain("Choose an image");
  });
});

describe("an Image's sizes (2.9, X2)", () => {
  it("asks for no wider a file than its width token", () => {
    expect(inSection("Image", { image: { mediaId: "shop" }, width: "small" })).toContain(
      'sizes="(min-width: 1024px) 320px, (min-width: 768px) min(320px, 100vw), min(320px, 100vw)"',
    );
  });

  it("asks for no wider a file than its column, side by side or stacked", () => {
    const inColumns = (layout: unknown, width = "full") =>
      inSection("Columns", {
        layout,
        columns: [
          {
            type: "Column",
            props: {
              id: "c1",
              content: [{ type: "Image", props: { id: "i", image: { mediaId: "shop" }, width } }],
            },
          },
        ],
      });

    // Half the section on Tablet and Desktop, the window on Mobile, where they stack.
    expect(inColumns({ $responsive: { desktop: "equal", mobile: "stacked" } })).toContain(
      'sizes="(min-width: 1024px) 448px, (min-width: 768px) 50vw, 100vw"',
    );
    // A wide column is two thirds; a small image never more than its width token.
    expect(inColumns("wideFirst")).toContain(
      'sizes="(min-width: 1024px) 597px, (min-width: 768px) 67vw, 67vw"',
    );
    expect(inColumns("wideFirst", "small")).toContain(
      'sizes="(min-width: 1024px) 320px, (min-width: 768px) min(320px, 67vw), min(320px, 67vw)"',
    );
  });
});

describe("an Image's sizes under a shape (3.19)", () => {
  const medium = () => 448;
  const portrait = () => ({ ratio: 3 / 4 });
  // In a Section at Medium (3.21).
  const section = 896;

  it("asks for the width a picture wider than its frame shows at, to cover the frame's height", () => {
    // A 16:9 photo in a Medium Portrait frame, 448 × 597, shows 1062 px wide, never upscaled.
    const sizes = imageSizes(medium, null, section, portrait, 16 / 9);
    expect(sizes).toBe(
      "(min-width: 1024px) 1062px, (min-width: 768px) min(1062px, 238vw), min(1062px, 238vw)",
    );
    const desktop = /^\(min-width: 1024px\) (?<px>\d+)px,/.exec(sizes)?.groups?.px;
    expect(Number(desktop)).toBeGreaterThanOrEqual(((448 * 4) / 3) * (16 / 9));
  });

  it("asks for the frame's width where the picture is narrower in proportion than it", () => {
    expect(imageSizes(medium, null, section, portrait, 2 / 3)).toBe(
      imageSizes(medium, null, section),
    );
    expect(imageSizes(medium, null, section, () => ({ ratio: 1 }), 1)).toBe(
      imageSizes(medium, null, section),
    );
  });

  it("asks under a set height for at least that height × the picture's proportions", () => {
    // A 3:2 picture 480 px high is 720 px wide, more than a Small frame's 320 px.
    expect(
      imageSizes(
        () => 320,
        null,
        section,
        () => ({ height: 480 }),
        3 / 2,
      ),
    ).toBe(
      "(min-width: 1024px) 720px, (min-width: 768px) max(min(320px, 100vw), 720px), max(min(320px, 100vw), 720px)",
    );
    // As wide as a section's column, the frame covers it already on Desktop.
    expect(
      imageSizes(
        () => undefined,
        null,
        section,
        () => ({ height: 240 }),
        3 / 2,
      ),
    ).toBe("(min-width: 1024px) 896px, (min-width: 768px) max(100vw, 360px), max(100vw, 360px)");
  });

  it("follows the shape on each device, in Columns too", () => {
    const shape = (breakpoint: string) => (breakpoint === "mobile" ? { ratio: 1 } : null);
    expect(imageSizes(() => undefined, "equal", section, shape, 16 / 9)).toBe(
      "(min-width: 1024px) 448px, (min-width: 768px) 50vw, 89vw",
    );
  });
});

describe("an Image in a Footer column (HF-9)", () => {
  const inFooter = (props: Record<string, unknown>) =>
    render("Footer", {
      variant: "columns",
      columns: [
        {
          type: "FooterColumn",
          props: {
            id: "column",
            content: [
              { type: "Image", props: { id: "logo", image: { mediaId: "shop" }, ...props } },
            ],
          },
        },
      ],
    });

  it("is as high as the Header's logo at its size, Medium unless set, and as wide as that makes it", () => {
    const html = inFooter({ width: "full", shape: "square", alignment: "left" });
    expect(html).toContain('<figure class="site-image w-fit max-w-full mr-auto">');
    expect(html).toContain('class="h-10 md:h-12 w-auto max-w-full object-contain"');
    expect(html).toContain('sizes="320px"');
    expect(inFooter({ size: "small" })).toContain('class="h-8 w-auto max-w-full object-contain"');
    expect(inFooter({ size: "large", rounded: true })).toContain(
      'class="h-10 md:h-16 w-auto max-w-full object-contain rounded-box"',
    );
  });

  it("offers Size there in place of Width, Shape and Height, and only there", () => {
    const image = siteLibrary.components.Image;
    if (image === undefined) throw new Error("no Image");
    const values = { ...image.defaults };
    const column = { menuLinksToSections: false, parent: { type: "FooterColumn", values: {} } };
    const shown = (site?: typeof column) => {
      const hidden = fieldsHiddenBy(image, values, site);
      return ["size", "width", "shape", "height"].filter(
        (name) =>
          !hidden.has(name) &&
          image.fields[name]?.shownWhen?.(values, site ?? { menuLinksToSections: false }) !== false,
      );
    };
    expect(shown(column)).toEqual(["size"]);
    expect(shown()).toEqual(["width", "shape"]);
  });
});

describe("the Image element's shapes (3.19)", () => {
  const tall: ResolvedImage = { ...shop, width: 400, height: 600 };
  const of = (image: ResolvedImage): RenderContext => ({ ...context, image: () => image });

  it("draws as before with its picture's own shape, an existing Image reading as Original", () => {
    const before = render("Image", { image: { mediaId: "shop" }, rounded: true });
    expect(before).toContain('class="h-auto w-full rounded-box"');
    expect(before).not.toContain("object-cover");
    expect(render("Image", { image: { mediaId: "shop" }, rounded: true, shape: "original" })).toBe(
      before,
    );
  });

  it.each([
    ["square", "aspect-square"],
    ["landscape", "aspect-4/3"],
    ["wide", "aspect-video"],
    ["portrait", "aspect-3/4"],
  ])("cuts its picture to fill a %s frame around its focal point", (shape, aspect) => {
    for (const image of [shop, tall]) {
      const html = render("Image", { image: { mediaId: "it" }, shape, rounded: true }, of(image));
      expect(html).toContain(`class="w-full object-cover h-auto ${aspect} rounded-box"`);
      expect(html).toContain('style="object-position:30% 50%"');
    }
  });

  it("fills its width at a set height, per device", () => {
    const html = render("Image", {
      image: { mediaId: "shop" },
      shape: { $responsive: { desktop: "height", mobile: "square" } },
      height: { $responsive: { desktop: "large", tablet: "small" } },
    });
    expect(html).toContain(
      'class="w-full object-cover h-auto aspect-square md:aspect-auto md:h-60 lg:aspect-auto lg:h-120"',
    );
  });

  it("keeps the crop from Media on the devices it is Original on, on the canvas", () => {
    const cropped: ResolvedImage = { ...shop, aspectRatio: "1 / 1" };
    const html = render(
      "Image",
      { image: { mediaId: "it" }, shape: { $responsive: { desktop: "wide", mobile: "original" } } },
      of(cropped),
    );
    expect(html).toContain(
      'class="w-full object-cover h-auto aspect-[var(--picture-ratio,auto)] md:h-auto md:aspect-video"',
    );
    expect(html).toContain('style="object-position:30% 50%;--picture-ratio:1 / 1"');
    // Without a shape of its own, the crop is its inline shape, as before.
    expect(render("Image", { image: { mediaId: "it" } }, of(cropped))).toContain(
      'style="object-position:30% 50%;aspect-ratio:1 / 1;object-fit:cover"',
    );
  });

  it("asks for a file as wide as its cut picture shows", () => {
    const html = inSection("Image", {
      image: { mediaId: "shop" },
      width: "medium",
      shape: "portrait",
    });
    // 448 px wide and 597 high, a 640 × 427 picture shows 896 px wide, 200vw on a phone.
    expect(html).toContain(
      'sizes="(min-width: 1024px) 896px, (min-width: 768px) min(896px, 200vw), min(896px, 200vw)"',
    );
  });

  it("shows Height only while its Shape is Set height on some device", () => {
    const def = siteLibrary.components.Image;
    if (def === undefined) throw new Error("no Image");
    expect(fieldsHiddenBy(def, { ...def.defaults }).has("height")).toBe(true);
    expect(fieldsHiddenBy(def, { shape: "height" }).has("height")).toBe(false);
    expect(
      fieldsHiddenBy(def, { shape: { $responsive: { desktop: "wide", mobile: "height" } } }).has(
        "height",
      ),
    ).toBe(false);
    // The Spacer's Height is its own.
    const spacer = siteLibrary.components.Spacer;
    expect(spacer && fieldsHiddenBy(spacer, { ...spacer.defaults }).has("height")).toBe(false);
  });
});

describe("an Image that opens larger (3.20)", () => {
  it("links to its largest file, named for its picture, for the page's one lightbox (#646)", () => {
    const html = render("Image", {
      image: { mediaId: "shop", alt: "The window" },
      enlarge: true,
      caption: "On Mill Street",
    });

    expect(html).toContain(
      '<figure class="site-image w-full mx-auto max-w-none" data-wf-enlarge="">',
    );
    expect(html).toContain(
      '<a href="assets/img/shop-640.jpg" class="block wf-ring" aria-label="Open a larger image: The window" data-wf-lightbox-item="">',
    );
    // No lightbox of its own: the export adds one a page's Images share.
    expect(html).not.toContain("<dialog");
    expect(html).not.toContain("data-wf-gallery");
    expect(html).toMatch(
      /<\/a><figcaption class="mt-2 text-center text-sm">On Mill Street<\/figcaption><\/figure>$/,
    );
  });

  it("is named for its caption without alt text, and needs the lightbox behaviour", () => {
    expect(
      render("Image", { image: { mediaId: "shop", alt: "" }, enlarge: true, caption: "Hi" }),
    ).toContain('aria-label="Open a larger image: Hi"');
    expect(render("Image", { image: { mediaId: "shop", alt: "" }, enlarge: true })).toContain(
      'aria-label="Open a larger image"',
    );
    const behaviours = siteLibrary.components.Image?.behaviours;
    const of = (values: Record<string, unknown>) =>
      typeof behaviours === "function" ? behaviours(values) : behaviours;
    expect(of({ enlarge: true })).toContain("lightbox");
    expect(of({ enlarge: false })).not.toContain("lightbox");
  });

  it("draws as before with the toggle off", () => {
    const html = render("Image", { image: { mediaId: "shop" } });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("data-wf-enlarge");
  });
});

describe("an Image with a link (CP-9, #1541)", () => {
  /** The export's context, whose pages' links go to their files. */
  const linking: RenderContext = {
    ...context,
    href: (link) => (link.kind === "page" ? "about.html" : "#"),
  };
  const about = { kind: "page", pageId: "about" };

  it("is the link, named by its alt text alone, its caption outside it", () => {
    const html = render(
      "Image",
      { image: { mediaId: "shop", alt: "The window" }, link: about, caption: "On Mill Street" },
      linking,
    );

    expect(html).toContain('<a href="about.html" class="block wf-ring"><picture>');
    expect(html).toContain('alt="The window"');
    expect(html).not.toContain("aria-label");
    expect(html).toMatch(
      /<\/picture><\/a><figcaption class="mt-2 text-center text-sm">On Mill Street<\/figcaption><\/figure>$/,
    );
  });

  it("opens in a new tab when asked, and its focus ring follows rounded corners", () => {
    const html = render(
      "Image",
      { image: { mediaId: "shop" }, link: { ...about, newTab: true }, rounded: true },
      linking,
    );
    expect(html).toContain('target="_blank" rel="noopener"');
    expect(html).toContain("block wf-ring rounded-box");
  });

  it("goes where it links rather than opening larger, the toggle's value kept", () => {
    const html = render(
      "Image",
      { image: { mediaId: "shop" }, link: about, enlarge: true },
      linking,
    );
    expect(html).toContain('<a href="about.html"');
    expect(html).not.toContain("data-wf-enlarge");
    expect(html).not.toContain("data-wf-lightbox-item");
    const image = siteLibrary.components.Image;
    if (image === undefined) throw new Error("no Image");
    const behaviours = (values: Record<string, unknown>) =>
      typeof image.behaviours === "function" ? image.behaviours(values) : image.behaviours;
    expect(behaviours({ enlarge: true, link: about })).not.toContain("lightbox");
    // Open larger hides while there's a link, its value kept for when the link goes.
    const enlarge = image.fields.enlarge?.shownWhen;
    expect(enlarge?.({ enlarge: true, link: about }, { menuLinksToSections: false })).toBe(false);
    expect(enlarge?.({ enlarge: true }, { menuLinksToSections: false })).toBe(true);
  });

  it("draws as it did before with no link, or an empty one", () => {
    const before = render("Image", {
      image: { mediaId: "shop", alt: "The window" },
      enlarge: true,
    });
    expect(
      render("Image", { image: { mediaId: "shop", alt: "The window" }, enlarge: true, link: "" }),
    ).toBe(before);
    expect(render("Image", { image: { mediaId: "shop" } })).toBe(
      render("Image", { image: { mediaId: "shop" }, link: undefined }),
    );
  });

  it("offers its link on a page, in Columns and in a Footer column, and not in a Blog's design", () => {
    const image = siteLibrary.components.Image;
    if (image === undefined) throw new Error("no Image");
    const offered = (site: Parameters<typeof fieldsHiddenBy>[2]) =>
      !fieldsHiddenBy(image, { ...image.defaults }, site).has("link") &&
      image.fields.link?.shownWhen?.(
        { ...image.defaults },
        site ?? { menuLinksToSections: false },
      ) !== false;
    expect(offered({ menuLinksToSections: false })).toBe(true);
    expect(offered({ menuLinksToSections: false, parent: { type: "Columns", values: {} } })).toBe(
      true,
    );
    expect(
      offered({ menuLinksToSections: false, parent: { type: "FooterColumn", values: {} } }),
    ).toBe(true);
    expect(offered({ menuLinksToSections: false, inDesign: true })).toBe(false);
  });
});

describe("the Button element (2.9)", () => {
  it("draws its link with the button classes of its style and size", () => {
    expect(render("Button", { label: "Order", link: "about" })).toBe(
      '<div class="site-button flex justify-start"><a class="btn btn-primary" href="about.html">Order</a></div>',
    );
    expect(
      render("Button", {
        link: "about",
        label: "Order",
        style: "outline",
        size: "large",
        alignment: "right",
      }),
    ).toContain(
      '<div class="site-button flex justify-end"><a class="btn btn-outline btn-primary btn-lg"',
    );
    expect(
      render("Button", { link: "about", label: "Order", style: "secondary", size: "small" }),
    ).toContain('class="btn btn-secondary btn-sm"');
  });

  it("takes the theme's button style unless the person chose one (PH2-14, #423)", () => {
    const def = siteLibrary.components.Button;
    expect(def?.defaults.style).toBe("theme");
    const style = def?.fields.style;
    expect(style?.kind === "select" ? style.options.map((option) => option.label) : []).toEqual([
      "Theme's style",
      "Filled",
      "Second colour",
      "Outline",
    ]);
    // The theme's: the main buttons' classes, which the theme's CSS styles.
    expect(render("Button", { link: "about", label: "Order", style: "theme" })).toContain(
      'class="btn btn-primary"',
    );
    // Filled, as every Button was before: marked, so no theme's style reaches it.
    expect(render("Button", { link: "about", label: "Order", style: "primary" })).toContain(
      'class="btn btn-primary wf-filled"',
    );
    // The Booking button is a Button with the theme's style too.
    const booking = def?.presets?.find((preset) => preset.id === "booking");
    expect({ ...def?.defaults, ...booking?.values }.style).toBe("theme");
  });

  it("draws no link without its text", () => {
    expect(render("Button", { label: "  ", link: "about" })).toBe(
      '<div class="site-button flex justify-start"></div>',
    );
  });
});

describe("the Spacer and Divider elements (2.9)", () => {
  it("takes up its height per device, hidden from screen readers", () => {
    expect(
      render("Spacer", { height: { $responsive: { desktop: "xlarge", mobile: "small" } } }),
    ).toBe('<div class="site-spacer h-4 md:h-24" aria-hidden="true"></div>');
  });

  it("is a thematic break, or daisyUI's divider with its word read out", () => {
    expect(render("Divider", {})).toBe('<hr class="site-divider my-4 border-base-content/10"/>');
    expect(render("Divider", { text: "or" })).toBe('<div class="site-divider divider">or</div>');
  });
});

describe("the Columns element (2.9)", () => {
  const twoColumns = [0, 1].map((index) => ({
    type: "Column",
    props: {
      id: `c${index}`,
      content: [{ type: "Text", props: { id: `t${index}`, text: "<p>Hi</p>" } }],
    },
  }));

  it("lays its columns out in a grid of its own, stacked on Mobile at first", () => {
    const defaults = siteLibrary.components.Columns?.defaults;
    const html = render("Columns", { ...defaults, columns: twoColumns });

    expect(html).toMatch(/^<div class="site-columns"><div class="grid grid-flow-row /);
    expect(html).toContain(" md:grid-flow-col md:auto-cols-fr ");
    expect(html).toContain(" gap-8");
    expect(
      html.match(/<div class="site-column min-w-0"><div class="flex flex-col gap-4">/g),
    ).toHaveLength(2);
  });

  describe("Line up and Last column first (CP-14, #1544)", () => {
    const columnsOf = (props: Record<string, unknown>, columns: readonly unknown[] = twoColumns) =>
      render("Columns", {
        ...siteLibrary.components.Columns?.defaults,
        columns,
        layout: { $responsive: { desktop: "wideFirst", tablet: "equal", mobile: "stacked" } },
        ...props,
      });
    /** The classes of the grid that holds the columns, as written in the page's HTML. */
    const grid = (html: string) =>
      (/<div class="site-columns"><div class="([^"]*)"/.exec(html)?.[1] ?? "")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&");

    it("draws a Columns saved before either setting exactly as before", () => {
      // As main drew it before #1544.
      const before = `<div class="site-columns"><div class="grid grid-flow-row [&amp;&gt;*:first-child:nth-last-child(-n+3)]:col-span-1 [&amp;&gt;*:last-child:nth-child(-n+3)]:col-span-1 [&amp;&gt;*:nth-child(2):nth-last-child(2)]:col-span-1 md:grid-flow-col md:auto-cols-fr md:[&amp;&gt;*:first-child:nth-last-child(-n+3)]:col-span-1 md:[&amp;&gt;*:last-child:nth-child(-n+3)]:col-span-1 md:[&amp;&gt;*:nth-child(2):nth-last-child(2)]:col-span-1 lg:grid-flow-col lg:auto-cols-fr lg:[&amp;&gt;*:first-child:nth-last-child(-n+3)]:col-span-2 lg:[&amp;&gt;*:last-child:nth-child(-n+3)]:col-span-1 lg:[&amp;&gt;*:nth-child(2):nth-last-child(2)]:col-span-1 gap-8"><div class="site-column min-w-0"><div class="flex flex-col gap-4"><div class="site-text text-body [&amp;_a:not(.btn)]:[text-decoration-line:var(--wf-link-decoration,underline)] [&amp;_a:not(.btn):hover]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn):focus-visible]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn)]:[color:var(--wf-link-color,currentColor)] [&amp;_p+p]:mt-4 [&amp;_ol]:my-3 [&amp;_ol]:list-decimal [&amp;_ol]:pl-6 [&amp;_ul]:my-3 [&amp;_ul]:list-disc [&amp;_ul]:pl-6"><div class="contents"><p>Hi</p></div></div></div></div><div class="site-column min-w-0"><div class="flex flex-col gap-4"><div class="site-text text-body [&amp;_a:not(.btn)]:[text-decoration-line:var(--wf-link-decoration,underline)] [&amp;_a:not(.btn):hover]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn):focus-visible]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&amp;_a:not(.btn)]:[color:var(--wf-link-color,currentColor)] [&amp;_p+p]:mt-4 [&amp;_ol]:my-3 [&amp;_ol]:list-decimal [&amp;_ol]:pl-6 [&amp;_ul]:my-3 [&amp;_ul]:list-disc [&amp;_ul]:pl-6"><div class="contents"><p>Hi</p></div></div></div></div></div></div>`;

      expect(columnsOf({})).toBe(before);
      // Top and off everywhere draw the same.
      expect(columnsOf({ lineUp: "top", lastFirst: false })).toBe(before);
      expect(columnsOf({ lastFirst: { $responsive: { desktop: false, mobile: false } } })).toBe(
        before,
      );
    });

    it("lines the columns up in the middle or at the bottom", () => {
      expect(grid(columnsOf({ lineUp: "middle" })).split(" ")).toContain("items-center");
      expect(grid(columnsOf({ lineUp: "bottom" })).split(" ")).toContain("items-end");
      expect(grid(columnsOf({ lineUp: "top" }))).not.toMatch(/items-/);
    });

    it("draws them last first on the devices chosen, the wide column still drawn first", () => {
      const classes = grid(
        columnsOf({ lastFirst: { $responsive: { desktop: false, mobile: true } } }),
      ).split(" ");

      // Mobile: reversed, stacked.
      expect(classes).toEqual(
        expect.arrayContaining([
          "grid-flow-row",
          "[&>*:first-child:nth-last-child(-n+3)]:order-3",
          "[&>*:nth-child(2):nth-last-child(2)]:order-2",
          "[&>*:last-child:nth-child(-n+3)]:order-1",
        ]),
      );
      // Tablet: in their order again.
      expect(classes).toEqual(
        expect.arrayContaining([
          "md:[&>*:first-child:nth-last-child(-n+3)]:order-none",
          "md:[&>*:last-child:nth-child(-n+3)]:order-none",
        ]),
      );
      // Desktop, not reversed: First one wider as it is.
      expect(classes).toContain("lg:[&>*:first-child:nth-last-child(-n+3)]:col-span-2");

      // Reversed on Desktop: First one wider spans the last column, which is drawn first.
      const wide = grid(columnsOf({ lastFirst: true })).split(" ");
      expect(wide).toContain("lg:[&>*:last-child:nth-child(-n+3)]:col-span-2");
      expect(wide).toContain("lg:[&>*:first-child:nth-last-child(-n+3)]:col-span-1");
    });

    it("draws a layout it doesn't know as Equal, reversed or not", () => {
      for (const lastFirst of [false, true]) {
        const classes = grid(columnsOf({ layout: "wide", lastFirst })).split(" ");
        expect(classes).not.toContain("undefined");
        expect(classes).toContain("auto-cols-fr");
      }
    });

    it("offers Last column first for two or three columns only", () => {
      const field = siteLibrary.components.Columns?.fields.lastFirst;
      const site = { menuLinksToSections: false };
      const columns = (count: number) => ({ columns: Array.from({ length: count }, () => ({})) });

      expect([1, 2, 3, 4].map((count) => field?.shownWhen?.(columns(count), site))).toEqual([
        false,
        true,
        true,
        false,
      ]);
    });
  });

  it("starts with two columns, each with a text, whose ids a placed copy replaces", () => {
    const defaults = siteLibrary.components.Columns?.defaults;
    const columns = defaults?.columns as NodeDoc[] | undefined;
    expect(columns?.map((node) => node.type)).toEqual(["Column", "Column"]);
    expect(columns?.[0]?.props.content).toEqual([expect.objectContaining({ type: "Text" })]);
  });

  it("holds four columns at most, wherever it is (2.9)", () => {
    const columns = (count: number): NodeDoc => ({
      type: "Columns",
      props: {
        id: `cols-${count}`,
        columns: Array.from({ length: count }, (_, index) => ({
          type: "Column",
          props: { id: `${count}-${index}`, content: [] },
        })),
      },
    });
    const inSection = (node: NodeDoc): NodeDoc[] => [
      { type: "Section", props: { id: "s", content: [node] } },
    ];

    // A fifth added, or a Columns of five arriving: refused; four are fine.
    expect(overfillsSlots(siteLibrary, [], inSection(columns(MAX_COLUMNS)))).toBe(false);
    expect(overfillsSlots(siteLibrary, [], inSection(columns(MAX_COLUMNS + 1)))).toBe(true);
  });

  it("counts only the slots a change fills, not one already over its limit (#375)", () => {
    const column = (id: string): NodeDoc => ({ type: "Column", props: { id, content: [] } });
    const columns = (id: string, count: number): NodeDoc => ({
      type: "Columns",
      props: { id, columns: Array.from({ length: count }, (_, index) => column(`${id}${index}`)) },
    });
    const section = (...content: NodeDoc[]): NodeDoc[] => [
      { type: "Section", props: { id: "s", content } },
    ];
    // "over" holds five, as an old file might.
    const before = section(columns("over", MAX_COLUMNS + 1), columns("full", MAX_COLUMNS));
    const overfills = (...after: NodeDoc[]) =>
      overfillsSlots(siteLibrary, before, section(...after));

    // A fifth in "full", or a sixth in "over": refused, whatever else the page holds.
    expect(overfills(columns("over", MAX_COLUMNS + 1), columns("full", MAX_COLUMNS + 1))).toBe(
      true,
    );
    expect(overfills(columns("over", MAX_COLUMNS + 2), columns("full", MAX_COLUMNS))).toBe(true);
    // Anything else, and moves that leave "over" as full as it was: fine.
    const heading: NodeDoc = { type: "Heading", props: { id: "h" } };
    expect(overfills(columns("over", MAX_COLUMNS + 1), columns("full", MAX_COLUMNS), heading)).toBe(
      false,
    );
    expect(overfills(columns("full", MAX_COLUMNS), columns("over", MAX_COLUMNS + 1))).toBe(false);
    // Taking a column out of "over" is fine too.
    expect(overfills(columns("over", MAX_COLUMNS), columns("full", MAX_COLUMNS))).toBe(false);

    // What already holds a slot over its limit, which a copy of can't fix (#384).
    expect(holdsOverfullSlot(siteLibrary, section(columns("over", MAX_COLUMNS + 1)))).toBe(true);
    expect(holdsOverfullSlot(siteLibrary, section(columns("full", MAX_COLUMNS)))).toBe(false);
  });

  it("offers 2.17's presets for each number of columns", () => {
    expect(columnLayoutsFor(1)).toEqual(["equal", "stacked"]);
    expect(columnLayoutsFor(2)).toEqual(["equal", "wideFirst", "wideLast", "stacked"]);
    expect(columnLayoutsFor(3)).toEqual([
      "equal",
      "wideFirst",
      "wideMiddle",
      "wideLast",
      "stacked",
    ]);
    expect(columnLayoutsFor(MAX_COLUMNS)).toEqual(["equal", "stacked"]);
    expect([MIN_COLUMNS, MAX_COLUMNS]).toEqual([1, 4]);
  });
});

describe("the List element (2.9)", () => {
  const items = ["Bread", "Cakes"].map((text, index) => ({
    type: "ListItem",
    props: { id: `i${index}`, text },
  }));

  it("is a list of its items, with no element between them", () => {
    const html = render("List", { items });
    expect(html).toMatch(/^<ul class="site-list [^"]*list-disc space-y-2 pl-6">/);
    expect(html).toMatch(
      /"><li class="site-list-item">Bread<\/li><li class="site-list-item">Cakes<\/li><\/ul>$/,
    );
    expect(render("List", { items, style: "numbers" })).toMatch(
      /^<ol class="site-list [^"]* list-decimal/,
    );
    expect(render("List", { items, style: "plain" })).toContain("list-none space-y-2");
  });

  it("stays a list for Safari's screen reader without markers", () => {
    expect(render("List", { items, style: "plain" })).toMatch(/^<ul class="[^"]*" role="list">/);
    expect(render("List", { items })).not.toContain('role="list"');
  });
});

describe("a List's Tags (#1574)", () => {
  const items = ["Vegan", "Gluten free"].map((text, index) => ({
    type: "ListItem",
    props: { id: `i${index}`, text },
  }));
  const tags = (props: Record<string, unknown> = {}) =>
    render("List", { items, style: "tags", ...props });

  it("are a list of pills that wrap, a fixed space apart in the theme's spacing", () => {
    expect(tags()).toMatch(
      /^<div class="site-list text-body"><ul class="inline-flex max-w-full flex-wrap gap-2 align-top [^"]*" role="list"><li class="site-list-item [^"]*rounded-selector border px-3 py-1 wrap-anywhere border-transparent bg-primary\/20 text-\(--wf-on-primary-o20--from--base-content--over--base-100\)!">Vegan<\/li><li /,
    );
  });

  it("show the List's icon before their words, in the text's colour", () => {
    const html = tags({ icon: "check" });
    expect(html.match(/<svg [^>]*class="size-\[1em\] shrink-0"/g)).toHaveLength(2);
    expect(html).toContain("Vegan</span></li>");
  });

  it("sit where the List's own Align puts them, on each device", () => {
    expect(tags()).not.toContain("justify-");
    expect(tags({ lookAlign: "centre" })).toContain("align-top justify-center ");
    expect(tags({ lookAlign: { $responsive: { desktop: "right", mobile: "centre" } } })).toContain(
      "align-top max-md:justify-center md:justify-end ",
    );
  });

  it("have the List's Appearance on the element round them, as its other styles do", () => {
    const look = { lookAlign: "centre", lookWeight: "bold", lookBorder: "thin" };
    const root = (html: string) => /^<\w+ class="([^"]*)"/.exec(html)?.[1]?.split(" ") ?? [];
    for (const html of [tags(look), tags({ ...look, tagColors: "turns", icon: "check" })]) {
      expect(root(html)).toEqual(
        expect.arrayContaining(["site-list", "text-center!", "font-bold!", "border!"]),
      );
    }
  });

  it("are outlined in the text's colour where a faint Brand can't be told or read", () => {
    const on = (section: Record<string, unknown>, tagColors = "same") =>
      render("Section", {
        ...section,
        content: [{ type: "List", props: { id: "list", items, style: "tags", tagColors } }],
      });
    for (const surface of ["base-100", "base-200", "base-300"]) {
      expect(on({ lookBackground: surface }), surface).toContain("bg-primary/20");
      expect(on({ lookBackground: surface }, "turns"), surface).not.toContain("border-current");
    }
    for (const section of [
      { lookBackground: "primary" },
      { lookBackground: "[#1f2937]" },
      { backgroundImage: { mediaId: "shop" } },
    ]) {
      const html = on(section);
      expect(html, JSON.stringify(section)).toContain("border-current");
      expect(html, JSON.stringify(section)).not.toContain("bg-primary/20");
      // One in its turn's colour has a faint edge, as that colour may be the Background's own.
      const turned = on(section, "turns");
      expect(turned, JSON.stringify(section)).toContain("border-current/30 wf-turned-card");
      expect(turned, JSON.stringify(section)).not.toContain("border-transparent");
    }
  });
});

describe("a tag's text on its pale Brand, as it's drawn and as it's measured (#1574)", () => {
  const studio = themePreset("studio");
  if (studio === undefined) throw new Error("No Studio theme");
  /** A theme of someone's own whose text can be read on its surfaces, and not on a pale Brand. */
  const theme: ThemeTokens = {
    ...studio,
    colors: {
      ...studio.colors,
      primary: hexToOklch("#1d4ed8"),
      "base-100": hexToOklch("#ffffff"),
      "base-200": hexToOklch("#f8f8f8"),
      "base-300": hexToOklch("#f0f0f0"),
      "base-content": hexToOklch("#666666"),
    },
  };
  const item = { type: "ListItem", props: { id: "tag", text: "Vegan" } } as NodeDoc;
  const nodes = (section: Record<string, unknown>): NodeDoc[] => {
    const list = { type: "List", props: { id: "list", style: "tags", items: [item] } } as NodeDoc;
    return [
      { type: "Section", props: { id: "it", ...section, content: [list] } } as NodeDoc,
      list,
      item,
    ];
  };
  const facts = {
    componentOf: (type: string) => siteLibrary.components[type],
    valuesOf: (node: NodeDoc) => node.props,
  };
  /** The text colour's name in the tag's classes, none where it takes the text's round it. */
  const drawnName = (section: Record<string, unknown>) => {
    const classes = /class="(site-list-item[^"]*)"/.exec(
      renderNodesToHtml(nodes(section).slice(0, 1), siteLibrary, context),
    )?.[1];
    return classes?.split(" ").flatMap((each) => textNameIn(each) ?? [])[0]?.name;
  };

  it("is the colour the theme gives a Background of it, which can be read on any theme", () => {
    for (const lookBackground of [undefined, "base-100", "base-200", "base-300"]) {
      const there = textDownTo(nodes({ lookBackground }), facts);
      const name = drawnName({ lookBackground });
      expect(name, lookBackground).toBe(there.rest.text);
      const seen = seenBehind(theme, there.rest, "colors");
      if (seen === undefined) throw new Error("Nothing known behind the tag");
      const ratio = (text: string) => {
        const shown = resolveTextColour(theme, { ...there.rest, text }, "colors");
        return shown === undefined ? 0 : contrastOn(seen, shown.color, shown.opacity);
      };
      expect(ratio("base-content"), lookBackground).toBeLessThan(AA_TEXT);
      expect(ratio(name ?? ""), lookBackground).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("is a Text colour chosen round it, as that is measured", () => {
    for (const section of [
      { lookColor: "accent" },
      { lookBackground: "base-200", lookColor: "primary" },
    ]) {
      expect(drawnName(section)).toBeUndefined();
      expect(textDownTo(nodes(section), facts).rest.text).toBe(section.lookColor);
    }
  });
});

describe("icons (2.9b, F-ED-22)", () => {
  it("draws an Icon as inline SVG, with no icon font or request (C8)", () => {
    const html = render("Icon", { icon: "phone", size: "large", color: "primary" });

    expect(html).toMatch(
      /^<div class="site-icon flex justify-start"><svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 24 24"/,
    );
    expect(html).toContain('class="size-12 text-primary" aria-hidden="true"><path d="');
    expect(html).not.toMatch(/<link|<img|@font-face|<use /);
  });

  it("names an Icon for screen readers only when it has a label", () => {
    expect(render("Icon", { icon: "phone", label: " Phone " })).toContain(
      'role="img" aria-label="Phone"',
    );
    expect(render("Icon", { icon: "phone" })).toContain('aria-hidden="true"');
  });

  it("draws an Icon's own icon for a name Lucide doesn't have, and no icon on a Button", () => {
    // As any field reads what it can't use: the Icon's default, a star.
    expect(render("Icon", { icon: "not-an-icon" })).toBe(render("Icon", { icon: "star" }));
    expect(render("Button", { link: "about", label: "Call", icon: "not-an-icon" })).not.toContain(
      "<svg",
    );
  });

  it("puts a Button's icon before its text", () => {
    const html = render("Button", { link: "about", label: "Call us", icon: "phone" });

    expect(html).toContain('<a class="btn btn-primary"');
    expect(html).toContain('class="size-[1em]" aria-hidden="true">');
    expect(html).toMatch(/<\/svg>Call us<\/a><\/div>$/);
  });

  it("shows a List's icon before each item instead of its markers", () => {
    const items = ["Bread", "Cakes"].map((text, index) => ({
      type: "ListItem",
      props: { id: `i${index}`, text },
    }));
    const html = render("List", { items, style: "numbers", icon: "check" });

    expect(html).toMatch(/^<ul class="site-list [^"]*list-none space-y-2" role="list">/);
    expect(html.match(/<li class="site-list-item flex items-start gap-2"><svg/g)).toHaveLength(2);
    expect(html).toContain("<span>Bread</span>");
  });
});

describe("a List's style while it has an icon (2.9b)", () => {
  const offered = (values: Record<string, unknown>) => {
    const style = siteLibrary.components.List?.fields.style;
    return style?.kind === "select" ? style.offered?.(values) : undefined;
  };

  it("is none or tags while an icon takes the place of its markers (#1574)", () => {
    expect(offered({ icon: "check" })).toEqual(["plain", "tags"]);
    expect(offered({})).toBeUndefined();
    // A name Lucide doesn't have draws no icon, so the markers, and their style, stay.
    expect(offered({ icon: "not-an-icon" })).toBeUndefined();
  });
});

describe("Social links (2.9b, PH2-4)", () => {
  const profiles: RenderContext["socialProfiles"] = [
    { network: "facebook", url: "https://www.facebook.com/ourbakery" },
    { network: "linkedin", url: "https://www.linkedin.com/company/ourbakery" },
    { network: "custom", url: "https://www.mastodon.social/@ourbakery" },
  ];

  it("links to each Site Settings profile by its logo, named for screen readers", () => {
    const html = render(
      "SocialLinks",
      { color: "primary" },
      { ...context, socialProfiles: profiles },
    );

    expect(html).toMatch(
      /^<ul class="site-social flex flex-wrap gap-3 justify-start [^"]*" role="list">/,
    );
    expect(html).toContain(
      '<a class="block wf-ring" href="https://www.facebook.com/ourbakery" rel="me" aria-label="Facebook" title="Facebook"><svg',
    );
    expect(html).toContain(
      'fill="currentColor" class="size-6 text-primary" aria-hidden="true"><path d="M9.101',
    );
    // LinkedIn and other sites have no logo here: a globe, named by the network or host (PH2-12).
    expect(html).toContain('aria-label="LinkedIn"');
    expect(html).toContain('aria-label="mastodon.social"');
    expect(html.match(/<li>/g)).toHaveLength(3);
    expect(html).not.toMatch(/<link|<img|@font-face|<use /);
  });

  it("shows nothing in the export without profiles, and the canvas's hint there", () => {
    expect(render("SocialLinks", {}, { ...context, socialProfiles: [] })).toBe("");
    expect(render("SocialLinks", {})).toBe("");
    expect(
      render("SocialLinks", {}, { ...context, socialHint: () => "Add your social profiles" }),
    ).toBe(
      '<div class="site-social flex flex-wrap gap-3 justify-start">Add your social profiles</div>',
    );
  });
});

describe("a Heading's sizes (#2586)", () => {
  it("offers Large, Medium and Small, in that order", () => {
    const size = siteLibrary.components.Heading?.fields.size;
    expect(
      size?.kind === "select" ? size.options.map((option) => [option.value, option.label]) : [],
    ).toEqual([
      ["large", "Large"],
      ["medium", "Medium"],
      ["small", "Small"],
    ]);
  });
});
