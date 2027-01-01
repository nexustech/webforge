import type { NodeDoc, ThemeAnimations } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import {
  CARD_HOVER_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  followsThemeAnimations,
  HOVER_FIELDS,
  hoverClasses,
  PICTURE_HOVER_FIELDS,
  sectionEntrance,
  themeMoves,
} from "./motion.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml, renderPage } from "./render-static.js";

const html = (type: string, props: Record<string, unknown>) =>
  renderNodesToHtml([{ type, props: { id: "n", ...props } }], siteLibrary, EDITOR_RENDER_CONTEXT);

describe("entrance animations (2.12, F-DS-5)", () => {
  it("draws each entrance hidden only under motion-safe, once the page is marked", () => {
    const classes = entranceClasses({ entrance: "slideUp", entranceDelay: "medium" });

    expect(classes.startsWith(" ")).toBe(true);
    expect(classes.split(" ")).toEqual(
      expect.arrayContaining([
        "motion-safe:wf-waiting:opacity-0",
        "motion-safe:wf-waiting:translate-y-8",
        // No fading out when the page is marked: it moves only on the way in.
        "motion-safe:wf-waiting:transition-none",
        // Only while it moves in.
        "motion-safe:wf-entering:delay-(--wf-entrance-delay)",
        "motion-safe:wf-entering:[--wf-entrance-delay:300ms]",
      ]),
    );
    // Every class that hides or moves it waits for motion-safe.
    for (const name of classes.trim().split(" "))
      expect(name.startsWith("motion-safe:")).toBe(true);
    expect(entranceAttributes({ entrance: "slideUp" })).toEqual({ "data-wf-entrance": "slideUp" });
    expect(entranceBehaviours({ entrance: "zoom" })).toEqual(["animate"]);
  });

  it("adds nothing for None, no value or an unknown one", () => {
    for (const entrance of ["none", undefined, "spin"]) {
      expect(entranceClasses({ entrance, entranceDelay: "long" })).toBe("");
      expect(entranceAttributes({ entrance })).toEqual({});
      expect(entranceBehaviours({ entrance })).toEqual([]);
    }
  });

  it("is on every section and on each element that stands alone, the same way", () => {
    for (const type of ["Section", "Hero", "Heading", "Text", "Image", "Button", "Icon", "List"]) {
      const fields = siteLibrary.components[type]?.fields ?? {};
      expect(Object.keys(fields), type).toEqual(
        expect.arrayContaining(["entrance", "entranceDelay"]),
      );
    }
    for (const type of ["Column", "ListItem", "Columns"]) {
      const has = "entrance" in (siteLibrary.components[type]?.fields ?? {});
      expect(has, type).toBe(type === "Columns");
    }

    const section = html("Section", { entrance: "fade", content: [] });
    const heading = html("Heading", { text: "Hi", entrance: "fade" });
    for (const drawn of [section, heading]) {
      expect(drawn).toContain('data-wf-entrance="fade"');
      expect(drawn).toContain("motion-safe:wf-waiting:opacity-0");
    }
  });

  it("needs the animate behaviour only with an entrance, besides a section's own", () => {
    const behavioursOf = (type: string, values: Record<string, unknown>) => {
      const behaviours = siteLibrary.components[type]?.behaviours;
      return typeof behaviours === "function" ? behaviours(values) : (behaviours ?? []);
    };

    expect(behavioursOf("Heading", {})).toEqual([]);
    expect(behavioursOf("Heading", { entrance: "fade" })).toEqual(["animate"]);
    expect(behavioursOf("Gallery", {})).toEqual(["lightbox"]);
    expect(behavioursOf("Gallery", { entrance: "zoom" })).toEqual(["lightbox", "animate"]);
  });
});

describe("the theme's Animations (5.44, MO-1)", () => {
  it("says which components follow them: a section, never an element, the Header or the Footer (5.46)", () => {
    const follows = (type: string) => {
      const def = siteLibrary.components[type];
      if (def === undefined) throw new Error(`no ${type}`);
      return followsThemeAnimations(def.fields);
    };
    expect(follows("Section")).toBe(true);
    expect(follows("ContactDetails")).toBe(true);
    expect(follows("Heading")).toBe(false);
    expect(follows("Header")).toBe(false);
    expect(follows("Footer")).toBe(false);
  });

  it("draws a section's own entrance, none for None, and the theme's otherwise", () => {
    // Its own wins, delay and all, whatever the theme says.
    const own = { entrance: "zoom", entranceDelay: "long" };
    expect(sectionEntrance(own, "lively")).toBe(own);
    // None stays still even when the theme moves (before 5.44, None and unset were the same).
    expect(sectionEntrance({ entrance: "none" }, "lively").entrance).toBe("none");
    // Unset, Same as theme or a value this build doesn't know: the theme's, its delay its own.
    for (const entrance of [undefined, "theme", "spin"]) {
      expect(sectionEntrance({ entrance }, "subtle").entrance).toBe("fade");
      expect(sectionEntrance({ entrance }, "lively").entrance).toBe("slideUp");
      expect(sectionEntrance({ entrance }, "off").entrance).toBe("none");
      expect(sectionEntrance({ entrance }, undefined).entrance).toBe("none");
    }
    // What the export adds `animate` for: the same rule.
    const settings: readonly (ThemeAnimations | undefined)[] = [
      undefined,
      "off",
      "subtle",
      "lively",
    ];
    expect(settings.map(themeMoves)).toEqual([false, false, true, true]);
    expect(sectionEntrance({ entranceDelay: "short" }, "subtle")).toEqual({
      entranceDelay: "short",
      entrance: "fade",
    });
  });

  it("moves a section that follows the theme in, and no element, Footer column or section set to None", () => {
    const moving = { ...EDITOR_RENDER_CONTEXT, animations: "lively" as const };
    const drawn = (node: NodeDoc) => renderNodesToHtml([node], siteLibrary, moving);
    const lively = 'data-wf-entrance="slideUp"';

    expect(drawn({ type: "TextSection", props: { id: "s", title: "Hi" } })).toContain(lively);
    expect(
      drawn({ type: "TextSection", props: { id: "s", title: "Hi", entrance: "theme" } }),
    ).toContain(lively);
    expect(
      drawn({ type: "TextSection", props: { id: "s", title: "Hi", entrance: "none" } }),
    ).not.toContain("data-wf-entrance");
    // Elements don't follow the theme (an element's field has no Same as theme).
    expect(drawn({ type: "Heading", props: { id: "h", text: "Hi" } })).not.toContain(
      "data-wf-entrance",
    );
    expect(
      siteLibrary.components.Heading?.fields.entrance?.kind === "select" &&
        siteLibrary.components.Heading.fields.entrance.options.map(({ value }) => value),
    ).not.toContain("theme");
    // A section in a Footer column draws its column form, without an entrance.
    const contact: NodeDoc = { type: "ContactDetails", props: { id: "c" } };
    const footer: NodeDoc = {
      type: "Footer",
      props: {
        id: "footer",
        text: "Thanks.",
        columns: [{ type: "FooterColumn", props: { id: "a", content: [contact] } }],
      },
    };
    expect(drawn(footer)).not.toContain("data-wf-entrance");
    // Without the theme's Animations, a section without its own draws as it did.
    expect(
      renderNodesToHtml(
        [{ type: "TextSection", props: { id: "s", title: "Hi" } }],
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      ),
    ).not.toContain("data-wf-entrance");
  });

  it("moves only a page's own sections with the theme: one inside a Section moves with its own entrance alone", () => {
    const moving = { ...EDITOR_RENDER_CONTEXT, animations: "lively" as const };
    const inner = (props: Record<string, unknown> = {}) => ({
      type: "TextSection",
      props: { id: "inner", title: "Inside", ...props },
    });
    const outer = (content: NodeDoc[]) =>
      renderNodesToHtml(
        [{ type: "Section", props: { id: "outer", content } }],
        siteLibrary,
        moving,
      );
    const entrances = (html: string) => html.match(/data-wf-entrance="[a-zA-Z]+"/g) ?? [];

    // The Section around it moves; the one inside doesn't move as well.
    expect(entrances(outer([inner()]))).toEqual(['data-wf-entrance="slideUp"']);
    // Its own entrance still plays, inside the Section's.
    expect(entrances(outer([inner({ entrance: "zoom" })]))).toEqual([
      'data-wf-entrance="slideUp"',
      'data-wf-entrance="zoom"',
    ]);
  });

  it("never moves the Header's or Footer's sections with the theme, only with their own entrance (#2183)", () => {
    const moving = { ...EDITOR_RENDER_CONTEXT, animations: "lively" as const };
    const section = (type: string, id: string, props: Record<string, unknown> = {}): NodeDoc => ({
      type,
      props: { ...siteLibrary.components[type]?.defaults, id, ...props },
    });
    const entrances = (html: string) => html.match(/data-wf-entrance="[a-zA-Z]+"/g) ?? [];
    const page = (header: NodeDoc, footer: NodeDoc) =>
      renderPage(
        {
          header: [header],
          content: [section("TextSection", "own", { title: "Hi" })],
          footer: [footer],
        },
        siteLibrary,
        moving,
      );

    // Same as theme: the page's own section moves; the Announcement bar and Contact buttons don't.
    const following = page(
      section("AnnouncementBar", "bar", { entrance: "theme" }),
      section("ContactButtons", "buttons", { entrance: "theme" }),
    );
    expect(entrances(following.main)).toEqual(['data-wf-entrance="slideUp"']);
    expect(entrances(following.header)).toEqual([]);
    expect(entrances(following.footer)).toEqual([]);
    // Their own entrance still plays.
    const own = page(
      section("AnnouncementBar", "bar", { entrance: "fade" }),
      section("ContactButtons", "buttons", { entrance: "zoom" }),
    );
    expect(entrances(own.header)).toEqual(['data-wf-entrance="fade"']);
    expect(entrances(own.footer)).toEqual(['data-wf-entrance="zoom"']);
  });

  it("offers a section Same as theme first, which an unset one shows", () => {
    const field = siteLibrary.components.TextSection?.fields.entrance;
    const options = field?.kind === "select" ? field.options.map(({ value }) => value) : [];

    expect(options).toEqual([
      "theme",
      "none",
      "fade",
      "slideUp",
      "slideLeft",
      "slideRight",
      "zoom",
    ]);
  });
});

describe("hover effects (2.12, F-DS-5)", () => {
  it("moves a button only under motion-safe; a shadow needs no motion", () => {
    expect(HOVER_FIELDS.hover.options.map((option) => option.value)).toEqual([
      "none",
      "lift",
      "grow",
      "tilt",
      "liftShadow",
      "shadow",
      "darken",
      "underline",
    ]);
    expect(hoverClasses({ hover: "lift" }, "card")).toContain("motion-safe:hover:-translate-y-1");
    expect(hoverClasses({ hover: "grow" }, "card")).toContain("motion-safe:hover:scale-105");
    expect(hoverClasses({ hover: "shadow" }, "card")).toContain("hover:shadow-(--wf-hover-shadow)");
    expect(hoverClasses({ hover: "none" }, "card")).toBe("");
    expect(hoverClasses({}, "card")).toBe("");
    expect(hoverClasses({ hover: "spin" }, "card")).toBe("");

    expect(html("Button", { link: "about", label: "Book", hover: "lift" })).toContain(
      "motion-safe:hover:-translate-y-1",
    );
  });

  it("darkens or underlines, without moving, in the Appearance group's hover row (2.22, ST-2)", () => {
    expect(hoverClasses({ hover: "darken" }, "card")).toBe(
      " motion-safe:transition-[filter] motion-reduce:transition-none hover:brightness-90",
    );
    expect(hoverClasses({ hover: "underline" }, "card")).toBe(" hover:underline");
    expect(HOVER_FIELDS.hover.optionGroup.id).toBe("appearance");
    expect(HOVER_FIELDS.hover.label).toBe("When hovered");
    expect(html("Icon", { icon: "star", hover: "darken" })).toContain("hover:brightness-90");
    const photo = {
      sources: [],
      src: "assets/img/photo-640.jpg",
      fallback: { type: "image/jpeg" as const, srcset: "assets/img/photo-640.jpg 640w" },
      width: 640,
      height: 480,
      alt: "A photo",
    };
    const image = renderNodesToHtml(
      [{ type: "Image", props: { id: "n", image: { mediaId: "photo" }, hover: "grow" } }],
      siteLibrary,
      { ...EDITOR_RENDER_CONTEXT, image: () => photo },
    );
    expect(image).toMatch(/<figure class="[^"]*motion-safe:hover:scale-105/);
  });
});

describe("Tilt at rest (#1572)", () => {
  const photo = {
    sources: [],
    src: "a.jpg",
    fallback: { type: "image/jpeg" as const, srcset: "a.jpg 8w" },
    width: 8,
    height: 6,
    alt: "",
  };
  const on = { ...EDITOR_RENDER_CONTEXT, image: () => photo };
  const drawn = (type: string, props: Record<string, unknown>) =>
    renderNodesToHtml([{ type, props: { id: "it", ...props } } as NodeDoc], siteLibrary, on);

  it("turns the Image's figure, the Button and the Icon themselves, each way, on each device", () => {
    const at = {
      Image: [{ image: { mediaId: "shop", alt: "" } }, "figure"],
      Button: [{ label: "Book", link: "about" }, "a"],
      Icon: [{ icon: "star" }, "svg"],
    } as const;
    for (const [type, [props, tag]] of Object.entries(at)) {
      const classOf = (lookTilt: unknown) =>
        new RegExp(`<${tag} [^>]*class="([^"]*)"`).exec(drawn(type, { ...props, lookTilt }))?.[1];
      expect(classOf("left")?.split(" "), type).toEqual(
        expect.arrayContaining(["wf-tilted", "-rotate-2"]),
      );
      expect(classOf("right")?.split(" "), type).toContain("rotate-2");
      expect(classOf({ $responsive: { desktop: "left", mobile: "none" } }), type).toContain(
        "md:-rotate-2",
      );
      expect(drawn(type, { ...props, lookTilt: "none" }), type).toBe(drawn(type, props));
    }
  });

  it("is on those three alone, per device, with a hover whose help says what its Tilt does", () => {
    const having = Object.entries(siteLibrary.components).filter(
      ([, def]) => def.fields.lookTilt !== undefined,
    );
    expect(having.map(([type]) => type).sort()).toEqual(["Button", "Icon", "Image"]);
    for (const [type, { fields }] of having) {
      expect(fields.lookTilt, type).toMatchObject({ label: "Tilt", responsive: true });
      expect(fields.hover?.help, type).toMatch(/straightens it if it's already tilted/);
    }
  });
});

describe("hover transitions and transforms (2.28, ST-7)", () => {
  it("tilts, or lifts with a shadow, in one transition only where motion is welcome", () => {
    expect(hoverClasses({ hover: "tilt" }, "card")).toBe(
      " motion-safe:transition-[rotate] motion-reduce:transition-none motion-safe:hover:rotate-2",
    );
    expect(hoverClasses({ hover: "liftShadow" }, "card")).toBe(
      " motion-safe:transition-[translate,box-shadow] motion-reduce:transition-none motion-safe:hover:-translate-y-1 hover:shadow-(--wf-hover-shadow)!",
    );
    // Whatever the effect, the transition and every move wait for motion-safe; with less motion,
    // no transition at all, a component's own neither.
    for (const hover of HOVER_FIELDS.hover.options.map((option) => option.value)) {
      for (const kind of ["button", "picture", "card"] as const) {
        const classes = hoverClasses({ hover, hoverSpeed: "slow", hoverEasing: "springy" }, kind);
        for (const name of classes.trim().split(" ").filter(Boolean)) {
          if (name === "motion-reduce:transition-none") continue;
          if (/transition|duration|ease|easing|speed|translate|scale|rotate/.test(name)) {
            expect(name.startsWith("motion-safe:"), `${hover}: ${name}`).toBe(true);
          }
        }
        expect(
          classes.match(/motion-safe:\[?transition[-:]/g)?.length ?? 0,
          `${hover} on a ${kind}`,
        ).toBeLessThanOrEqual(1);
      }
    }
  });

  it("straightens what's already tilted, on the devices where it is (#1572)", () => {
    expect(hoverClasses({ hover: "tilt", lookTilt: "left" }, "picture")).toBe(
      " motion-safe:transition-[transform] motion-reduce:transition-none motion-safe:hover:transform-[rotate(2deg)]",
    );
    const classes = hoverClasses(
      { hover: "tilt", lookTilt: { $responsive: { desktop: "none", mobile: "right" } } },
      "button",
    );
    expect(classes).toContain("max-md:motion-safe:hover:transform-[rotate(-2deg)]");
    expect(classes).toContain("md:motion-safe:hover:rotate-2");
    // A tilt at rest is in no transition, or a late stylesheet would turn it into place.
    const changing = { hover: "tilt", lookTilt: "right", lookHoverColor: "accent" };
    for (const kind of ["button", "picture"] as const) {
      const all = hoverClasses(changing, kind);
      expect(all, kind).toMatch(/motion-safe:\[?transition[-:]\S*transform/);
      expect(all, kind).not.toMatch(/transition[-:]\S*rotate/);
    }
    // Any other effect keeps the tilt.
    for (const hover of ["lift", "grow", "liftShadow", "shadow", "darken"]) {
      expect(hoverClasses({ hover, lookTilt: "left" }, "picture"), hover).toBe(
        hoverClasses({ hover }, "picture"),
      );
    }
  });

  it("times the hover with its speed and movement, as theme tokens; the first of each adds none", () => {
    expect(
      hoverClasses({ hover: "lift", hoverSpeed: "slow", hoverEasing: "springy" }, "card"),
    ).toBe(
      " motion-safe:transition-[translate] motion-safe:duration-500 motion-safe:ease-spring motion-reduce:transition-none motion-safe:hover:-translate-y-1",
    );
    expect(
      hoverClasses({ hover: "grow", hoverSpeed: "medium", hoverEasing: "gentle" }, "card"),
    ).toContain("motion-safe:duration-300 motion-safe:ease-out");
    expect(hoverClasses({ hover: "lift", hoverSpeed: "fast", hoverEasing: "smooth" }, "card")).toBe(
      hoverClasses({ hover: "lift" }, "card"),
    );
    // Underline is at once: no transition to time.
    expect(hoverClasses({ hover: "underline", hoverSpeed: "slow" }, "card")).toBe(
      " hover:underline",
    );
  });

  it("is set per device, each device's classes across its own widths (F-ED-4)", () => {
    const classes = hoverClasses(
      {
        hover: { $responsive: { desktop: "lift", mobile: "none" } },
        hoverSpeed: { $responsive: { desktop: "slow", tablet: "fast" } },
      },
      "card",
    );
    expect(classes.trim().split(" ")).toEqual([
      "md:max-lg:motion-safe:transition-[translate]",
      "md:max-lg:motion-reduce:transition-none",
      "md:max-lg:motion-safe:hover:-translate-y-1",
      "lg:motion-safe:transition-[translate]",
      "lg:motion-safe:duration-500",
      "lg:motion-reduce:transition-none",
      "lg:motion-safe:hover:-translate-y-1",
    ]);
    expect(HOVER_FIELDS.hover.responsive).toBe(true);
    expect(HOVER_FIELDS.hoverSpeed.responsive).toBe(true);
    expect(HOVER_FIELDS.hoverEasing.responsive).toBe(true);
  });

  it("offers the speed and movement only for an effect that takes time, on some device", () => {
    const why = HOVER_FIELDS.hoverSpeed.unavailable;
    expect(why({ hover: "none" })).toBe(
      "Nothing to time yet: choose an effect when hovered, other than Underline, first.",
    );
    expect(why({ hover: "underline" })).toBeDefined();
    expect(why({})).toBeDefined();
    expect(why({ hover: "lift" })).toBeUndefined();
    expect(why({ hover: { $responsive: { desktop: "none", mobile: "grow" } } })).toBeUndefined();
    expect(HOVER_FIELDS.hoverEasing.unavailable({ hover: "none" })).toBeDefined();
  });

  it("is the same row on the Button, the Image, the Icon and the card sections", () => {
    for (const type of ["Button", "Image", "Icon", "Features", "Testimonials", "Team", "Pricing"]) {
      const fields = siteLibrary.components[type]?.fields ?? {};
      expect(Object.keys(fields), type).toEqual(
        expect.arrayContaining(["hover", "hoverSpeed", "hoverEasing"]),
      );
    }
    expect(PICTURE_HOVER_FIELDS.hover.options.map((option) => option.value)).not.toContain(
      "underline",
    );
    expect(CARD_HOVER_FIELDS.hover.label).toBe("Cards when hovered");
    const cards = html("Features", {
      hover: "tilt",
      hoverSpeed: "medium",
      items: [
        { type: "Feature", props: { id: "a", icon: "star", title: "Fast", text: "<p>Quick</p>" } },
      ],
    });
    expect(cards).toContain(
      "motion-safe:duration-300 motion-reduce:transition-none motion-safe:hover:rotate-2",
    );
  });

  it("darkens a Button of its own colour where its row has no effect, timed by that row", () => {
    const button = html("Button", {
      label: "Book",
      link: "about",
      lookBackground: "primary",
      hover: { $responsive: { desktop: "lift", mobile: "none" } },
      hoverSpeed: "slow",
    });
    // Mobile: no effect, so it darkens, with its speed; Desktop and Tablet lift.
    expect(button).toContain("max-md:motion-safe:[transition:var(--wf-button-fade),filter_");
    expect(button).toContain("max-md:motion-safe:[--wf-hover-speed:500ms]");
    expect(button).toContain("max-md:hover:brightness-90");
    expect(button).not.toMatch(/[ "]md:hover:brightness-90/);
    expect(button).toContain("md:motion-safe:hover:-translate-y-1");
  });

  it("transitions only what the effect changes, never everything (#2572)", () => {
    const changes = {
      lift: ["translate"],
      grow: ["scale"],
      tilt: ["rotate"],
      liftShadow: ["translate", "box-shadow"],
      shadow: ["box-shadow"],
      darken: ["filter"],
    };
    for (const [hover, properties] of Object.entries(changes)) {
      for (const kind of ["picture", "card"] as const) {
        expect(hoverClasses({ hover }, kind), `${hover} on a ${kind}`).toContain(
          ` motion-safe:transition-[${properties.join(",")}] `,
        );
      }
      // A button keeps daisyUI's fade of its colours, at that fade's own speed.
      const timed = properties.map(
        (property) => `${property}_var(--wf-hover-speed)_var(--wf-hover-easing)`,
      );
      expect(hoverClasses({ hover }, "button"), hover).toContain(
        ` motion-safe:[transition:${["var(--wf-button-fade)", ...timed].join(",")}] `,
      );
    }
  });

  it("times a button's hover apart from its fade, in properties of its own (#2572)", () => {
    expect(hoverClasses({ hover: "lift" }, "button")).not.toMatch(/--wf-hover-(speed|easing):/);
    const slow = hoverClasses(
      { hover: "lift", hoverSpeed: "slow", hoverEasing: "springy" },
      "button",
    );
    expect(slow).toContain(
      " motion-safe:[--wf-hover-speed:500ms] motion-safe:[--wf-hover-easing:var(--ease-spring)] ",
    );
    // Tailwind's own would time the fade too.
    expect(slow).not.toMatch(/duration-|ease-spring /);
    for (const type of ["Button", "BuyButton"]) {
      const drawn = html(type, {
        label: "Book",
        link: type === "Button" ? "about" : "https://example.com/pay",
        hover: "lift",
      });
      expect(drawn, type).toContain("[transition:var(--wf-button-fade),translate_");
    }
  });

  it("fades a picture's colour when hovered with its effect, never a card's (#2572)", () => {
    const both = { hover: "lift", lookHoverColor: "primary" };
    expect(html("Icon", { icon: "star", ...both })).toContain(
      "motion-safe:transition-[translate,background-color,color]",
    );
    // An effect alone changes no colour.
    expect(html("Icon", { icon: "star", hover: "lift" })).not.toContain("background-color");
    // On the devices where it has both only.
    expect(
      hoverClasses(
        {
          hover: "lift",
          lookHoverColor: { $responsive: { desktop: "primary", mobile: "default" } },
        },
        "picture",
      ),
    ).toMatch(
      /max-md:motion-safe:transition-\[translate\].* md:motion-safe:transition-\[translate,background-color,color\]/,
    );
    // The section's own colour, not its cards'.
    const cards = html("Features", {
      ...both,
      items: [
        { type: "Feature", props: { id: "a", icon: "star", title: "Fast", text: "<p>Quick</p>" } },
      ],
    });
    expect(cards).toContain("motion-safe:transition-[translate]");
    expect(cards).not.toContain("background-color");
  });

  it("moves an entrance in with its own transition, then leaves only the hover's", () => {
    const classes = entranceClasses({ entrance: "fade" });
    expect(classes).toContain("motion-safe:wf-entering:transition-[opacity,translate,scale]");
    expect(classes).toContain("motion-safe:wf-entering:duration-700");
    expect(classes).not.toMatch(/(^| )motion-safe:(transition|duration|ease)/);
  });
});
