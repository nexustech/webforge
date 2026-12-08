// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelRegistry } from "../shell/panels.js";
import { panelStory, scrollToTop } from "./stories.js";

afterEach(cleanup);

function Hello() {
  return <p>Hello, panel</p>;
}

describe("panelStory (2.20, B6)", () => {
  it("says it is drawing until its panels are on the page, then that it is ready (#365)", async () => {
    const register = (panels: PanelRegistry) =>
      panels.register({ id: "hello", slot: "left.top", title: "Hello", component: Hello });

    const { container } = render(panelStory(register).render());

    await screen.findByText("Hello, panel");
    expect(container.querySelector("[data-story-state]")?.getAttribute("data-story-state")).toBe(
      "ready",
    );
  });

  it("says it is drawing while no panel is registered", () => {
    const { container } = render(panelStory(() => () => undefined).render());

    expect(container.querySelector("[data-story-state]")?.getAttribute("data-story-state")).toBe(
      "drawing",
    );
  });
});

describe("scrollToTop (#2175)", () => {
  /** A list scrolled by `scrollIntoView` to `to`, in a document whose fonts load on `loaded`. */
  function list(to: number) {
    let loaded = () => {};
    const ready = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    Object.defineProperty(document, "fonts", { value: { ready }, configurable: true });
    const outer = document.createElement("div");
    const heading = document.createElement("h3");
    outer.append(heading);
    document.body.append(outer);
    let top = 0;
    Object.defineProperty(outer, "scrollTop", {
      get: () => top,
      set: (value: number) => {
        top = value;
      },
      configurable: true,
    });
    const scrolled = vi.fn(() => {
      top = to;
    });
    heading.scrollIntoView = scrolled;
    return { outer, heading, scrolled, loaded };
  }

  afterEach(() => {
    Reflect.deleteProperty(document, "fonts");
    document.body.replaceChildren();
  });

  it("scrolls only once the fonts have loaded", async () => {
    const { heading, scrolled, loaded } = list(120);

    const done = scrollToTop(heading);
    // Long enough for a frame to pass, so only the wait for the fonts can hold the scroll back.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(scrolled).not.toHaveBeenCalled();

    loaded();
    await done;
    expect(scrolled).toHaveBeenCalledWith({ block: "start" });
  });

  it("lays the page out before it waits for the fonts, as a load starts only at layout", async () => {
    const { heading, loaded } = list(120);
    const order: string[] = [];
    const { ready } = document.fonts;
    Object.defineProperty(document, "fonts", {
      get: () => {
        order.push("fonts");
        return { ready };
      },
      configurable: true,
    });
    heading.getBoundingClientRect = () => {
      order.push("layout");
      return new DOMRect();
    };

    loaded();
    await scrollToTop(heading);

    expect(order).toEqual(["layout", "fonts"]);
  });

  it("puts the list it's in on a whole pixel", async () => {
    const { outer, heading, loaded } = list(120.6);

    loaded();
    await scrollToTop(heading);

    expect(outer.scrollTop).toBe(121);
  });
});
