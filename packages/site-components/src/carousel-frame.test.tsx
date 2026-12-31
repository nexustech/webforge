import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CAROUSEL_SLIDE_CLASSES, carouselFrame } from "./carousel-frame.js";
import { openWindow, runBehaviour } from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";

// The carousel's frame around another component's children (#1646), as the export writes it.

/** A page with the frame around three quotes, each in a slide of its own. */
function frame(props: Partial<Parameters<typeof carouselFrame>[0]> = {}) {
  const window = openWindow({ width: 1024, height: 768 });
  window.document.body.innerHTML = renderToStaticMarkup(
    carouselFrame({
      label: "Our customers",
      siteText: EDITOR_RENDER_CONTEXT.siteText,
      children: ["One", "Two", "Three"].map((quote) => (
        <div key={quote} className={CAROUSEL_SLIDE_CLASSES}>
          <figure>{quote}</figure>
        </div>
      )),
      ...props,
    }),
  );
  return window;
}

describe("the carousel's frame (#1646)", () => {
  it("draws only what it's given: no layout, no space outside, no pause button", () => {
    const { document } = frame();
    const root = document.querySelector("[data-wf-carousel]");

    expect(root?.getAttribute("aria-label")).toBe("Our customers");
    expect(root?.className).toBe("site-carousel group/carousel space-y-3");
    expect(root?.hasAttribute("data-layout")).toBe(false);
    expect(root?.hasAttribute("data-interval")).toBe(false);
    expect(root?.hasAttribute("data-wf-carousel-step")).toBe(false);
    expect(document.querySelector("[data-wf-carousel-play]")).toBeNull();
  });

  it("has the pause button first when it moves by itself, and what the script reads", () => {
    const { document } = frame({
      autoplayMs: 5_000,
      className: "mt-6",
      layout: "quotes",
      step: "item",
    });
    const root = document.querySelector("[data-wf-carousel]");

    expect(root?.getAttribute("data-interval")).toBe("5000");
    expect(root?.getAttribute("data-layout")).toBe("quotes");
    expect(root?.getAttribute("data-wf-carousel-step")).toBe("item");
    expect(root?.className).toBe("site-carousel group/carousel space-y-3 mt-6");
    expect(document.querySelector("button")?.hasAttribute("data-wf-carousel-play")).toBe(true);
  });

  it("takes the strip's space and corners from the classes it's given (#1667)", () => {
    const own = frame().document.querySelector("[data-wf-carousel-track]")?.className ?? "";
    const given =
      frame({ strip: "wf-picture-strip gap-8" }).document.querySelector("[data-wf-carousel-track]")
        ?.className ?? "";
    expect(own.split(" ")).toEqual(expect.arrayContaining(["gap-4", "rounded-box"]));
    expect(given.split(" ")).toEqual(expect.arrayContaining(["wf-picture-strip", "gap-8"]));
    expect(given.split(" ")).not.toContain("gap-4");
    expect(given.split(" ")).not.toContain("rounded-box");
    // It scrolls and settles as any other.
    expect(given).toContain("snap-x snap-mandatory");
  });

  it.each([
    ["above", "data-wf-carousel-previous"],
    ["under", "data-wf-carousel-track"],
  ] as const)("draws one hidden dot for its script, %s the strip", (dots, after) => {
    const { document } = frame({ dots });
    const group = document.querySelector("[data-wf-carousel-dots]");

    // Straight after the previous button, or after the strip.
    expect(group?.previousElementSibling?.hasAttribute(after)).toBe(true);
    expect(group?.hasAttribute("hidden")).toBe(true);
    expect(group?.querySelectorAll("button")).toHaveLength(1);
    expect(group?.getAttribute("aria-label")).toBe("Choose a slide");
  });

  // A ring 4 px out from a dot's button, which the next one's mark comes to within 2 px of the edge of
  // when it's the slide shown (20 px in 24).
  it("has each dot's ring stop short of the next dot (#3087)", () => {
    const { document } = frame({ dots: "under" });
    const classes = document.querySelector("[data-wf-carousel-dots]")?.classList;
    expect(classes).toContain("[--wf-ring-reach:4px]");
    expect(classes).toContain("gap-0.5");
  });

  it("draws no dots unless asked", () => {
    expect(frame().document.querySelector("[data-wf-carousel-dots]")).toBeNull();
  });

  it("has a fading strip's classes only when it fades", () => {
    const strip = (change: "slide" | "fade") =>
      frame({ change }).document.querySelector("[data-wf-carousel-track]")?.className;

    expect(strip("slide")).not.toContain("data-fading");
    expect(strip("fade")).toContain("data-fading:grid");
    // The strip's own stay, for a visitor without scripts.
    expect(strip("fade")?.startsWith(strip("slide") ?? "none")).toBe(true);
  });

  it("moves any children with the carousel's script, each named as a slide", () => {
    const window = frame();
    const { document } = window;
    runBehaviour("carousel", window);
    const names = () =>
      [...document.querySelectorAll("[role=group][aria-roledescription=slide]")].map((slide) =>
        slide.getAttribute("aria-label"),
      );

    expect(names()).toEqual(["1 of 3", "2 of 3", "3 of 3"]);
    document
      .querySelector("[data-wf-carousel-next]")
      ?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect(document.querySelector("[data-wf-carousel-status]")?.textContent).toBe("2 of 3");
  });
});
