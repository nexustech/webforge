import type { Meta, StoryObj } from "@storybook/react-vite";
import { RING_CLASS, RING_INSIDE_CLASS } from "@webforge/model";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pageOf } from "./component-test-kit.test-helper.js";
import type { SiteNodes } from "./stories/site-nodes.js";

// What the keyboard is on is seen whatever is behind it (#3087): by the theme's ring, or, for a link
// of words alone, by a line in their colour. Here, that nothing in any story is left with neither;
// each story's keyboard check reads the line as it's drawn, and seen-parts.test.ts and
// e2e/export/box-text.spec.ts hold that it can be seen.

type Story = StoryObj<Meta<typeof SiteNodes>>;

/** Every story but the theme gallery's, whose pages are themes, not components. */
const FILES = import.meta.glob(["./**/*.stories.tsx", "!./themes.stories.tsx"], { eager: true });

/** What a visitor's keyboard can reach. */
const REACHED = "a[href], button, input, select, textarea, summary, [tabindex='0']";

/** What the theme draws its ring round (`RING_RULES` in @webforge/themes). */
const RINGED = [
  `.${RING_CLASS}`,
  `.${RING_INSIDE_CLASS}`,
  ".btn",
  ".checkbox",
  ".collapse > summary",
  ".input",
  ".textarea",
  ".select",
].join(", ");

/** Hidden from everyone, or a lightbox's backdrop, which fills the window behind its picture. */
const UNSEEN = "[hidden] *, .modal-backdrop > *";

describe("the focus rings of the site components (#3087)", () => {
  it("are on every control of every story that isn't words alone", () => {
    const [bare, words, ringed] = [new Set<string>(), new Set<string>(), new Set<string>()];
    for (const [file, stories] of Object.entries(FILES)) {
      const { default: meta, ...rest } = stories as { default: Meta } & Record<string, Story>;
      for (const [name, story] of Object.entries(rest)) {
        const args = { ...meta.args, ...story.args } as ComponentProps<typeof SiteNodes>;
        const render = (story.render ?? meta.render) as
          | ((args: unknown, context: unknown) => React.ReactNode)
          | undefined;
        const component = meta.component as typeof SiteNodes;
        const Drawn = () => render?.(args, { args, globals: {} }) ?? createElement(component, args);
        const page = pageOf(renderToStaticMarkup(<Drawn />));
        for (const control of page.querySelectorAll(REACHED)) {
          if (control.matches(UNSEEN)) continue;
          const kind = `${file} ${name}: <${control.tagName.toLowerCase()} class="${control.className}">`;
          if (control.matches(RINGED)) ringed.add(kind);
          else if (hasWords(control) && control.querySelector("img, svg") === null) words.add(kind);
          else bare.add(kind);
        }
      }
    }
    expect([...bare]).toEqual([]);
    // Found, not passed over: a story of each kind of control there is.
    expect(ringed.size).toBeGreaterThan(200);
    expect(words.size).toBeGreaterThan(50);
  });
});

const hasWords = ({ textContent }: { readonly textContent: string | null }) =>
  (textContent ?? "").trim() !== "";
