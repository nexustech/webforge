import { t } from "@webforge/i18n/components";
import { INVERSE_THEME } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { definitionOf, pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext } from "../schema.js";

const canvas: RenderContext = { ...EDITOR_RENDER_CONTEXT, emptyImage: () => "" };

const render = (props: Record<string, unknown> = {}, context?: RenderContext) =>
  pageOf(renderComponent("ScrollingText", props, context));

const phrases = (...texts: string[]) => texts.map((text, index) => ({ id: `${index}`, text }));

describe("Scrolling text (#1573)", () => {
  it("starts as a thin reversed band of three phrases, each once, in a list", () => {
    const page = render();
    const section = page.querySelector(".site-scrolling-text");
    expect(section?.getAttribute("data-theme")).toBe(INVERSE_THEME);
    expect(section?.className).not.toMatch(/\bp[xytb]-[1-9]/);
    const items = [...page.querySelectorAll("ul[role=list] > li")];
    expect(items.map((item) => item.textContent)).toEqual([
      t("starter.phraseOne"),
      t("starter.phraseTwo"),
      t("starter.phraseThree"),
    ]);
  });

  it("leaves out an empty phrase, and with none draws a band on the canvas and no strip on the site", () => {
    expect(render({ phrases: phrases("One", " ", "Two") }).querySelectorAll("li")).toHaveLength(2);
    for (const none of [[], phrases("", " ")]) {
      const site = render({ phrases: none });
      expect(site.querySelector(".site-scrolling-text")?.innerHTML).toBe("");
      expect(render({ phrases: none }, canvas).querySelector(".h-14")).not.toBeNull();
    }
  });

  it("draws the symbol chosen between them, for the eye alone", () => {
    const drawn = (symbol: string) =>
      render({ symbol }).querySelector("li [data-wf-strip-symbol] svg");
    const shapes = ["dot", "star", "sparkle"].map((symbol) => drawn(symbol)?.innerHTML);
    expect(new Set(shapes).size).toBe(3);
    expect(drawn("star")?.getAttribute("aria-hidden")).toBe("true");
    expect(drawn("star")?.getAttribute("class")).toContain("fill-current");
  });

  it("is laid out the way its own words are read, and brings the script that moves it", () => {
    expect(render().querySelector("[data-wf-strip-window]")?.getAttribute("dir")).toBe("auto");
    expect(render().querySelector("[data-wf-strip]")?.getAttribute("data-least")).toBe("1");
    const { behaviours } = definitionOf("ScrollingText");
    expect(typeof behaviours === "function" ? behaviours({}) : behaviours).toContain("strip");
  });
});
