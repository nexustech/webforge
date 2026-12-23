// @vitest-environment happy-dom

import { t, template } from "@webforge/i18n";
import { DEFAULT_THEME } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { PUCK_MESSAGES, puckDictionary } from "./dictionary.js";
import { ACTION_BAR, ACTION_BAR_LABEL, CANVAS } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";

const library: ComponentLibrary = {
  components: {
    Heading: {
      label: "Heading",
      fields: { text: { kind: "text", label: "Text" } },
      defaults: { text: "Heading" },
      render: () => <p>Heading</p>,
    },
  },
};

describe("puckDictionary", () => {
  it("resolves every Puck string through t()", () => {
    const dictionary = puckDictionary();
    for (const [puckKey, key] of Object.entries(PUCK_MESSAGES)) {
      expect(dictionary[puckKey], puckKey).toBe(template(key));
      expect(dictionary[puckKey]?.trim(), puckKey).not.toBe("");
    }
    expect(Object.keys(dictionary)).toEqual(Object.keys(PUCK_MESSAGES));
  });

  it("keeps the placeholders Puck fills in", () => {
    const dictionary = puckDictionary();
    expect(dictionary["drawer-category-collapse"]).toContain("{title}");
    expect(dictionary["field-arrayitem-summary"]).toContain("{index}");
    expect(dictionary["viewport-zoom-auto"]).toContain("{zoom}");
    expect(dictionary["viewport-switch"]).toContain("{label}");
    // A component the list lacks is named in words, never by its type (#2158).
    expect(dictionary["canvas-noconfig"]).not.toContain("{type}");
  });

  it("is what the mounted editor shows instead of Puck's own text", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage({ root: { props: {} }, content: [] }, { header: [], footer: [] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    try {
      const text = element.textContent;
      // Puck's own words would be "Blocks", "Outline" and "Fields".
      expect(text).toContain(t("puck.panel.add"));
      expect(text).toContain(t("puck.panel.layers"));
      expect(text).toContain(t("puck.panel.edit"));
    } finally {
      engine.destroy();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      element.remove();
    }
    // Mounting Puck (its first import and render) can take seconds on a busy machine.
  }, 20_000);

  it("shows an element of a component the list lacks in words, never its type (#2158)", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(
        { root: { props: {} }, content: [{ type: "LeakedTypeName", props: { id: "gone" } }] },
        { header: [], footer: [] },
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    try {
      // The canvas: Puck's own sidebars, which name it by its type, are hidden in the app (#274).
      const canvas = () => element.querySelector(CANVAS)?.textContent ?? "";
      expect(canvas()).toContain(t("puck.canvas.unknownElement"));
      expect(canvas()).not.toContain("LeakedTypeName");
      // Selected, its bar names it in words too.
      await act(async () => {
        engine.select("gone");
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(element.querySelector(`${ACTION_BAR} ${ACTION_BAR_LABEL}`)?.textContent).toBe(
        t("canvas.cantShow.name"),
      );
      expect(canvas()).not.toContain("LeakedTypeName");
    } finally {
      engine.destroy();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      element.remove();
    }
  }, 20_000);
});
