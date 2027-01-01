import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { componentProblem } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { useState } from "react";
import { expect, screen, userEvent, waitFor } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import { DEFAULT_ITEM_CONTEXT } from "../add/index.js";
import { HelpProvider } from "../help/index.js";
import { LONGEST_COMPONENT_NAME, preferencesForTest } from "../testing/fixtures.js";
import type { DraftPicture, ReviewState } from "./component-review.js";
import type { DraftPreviewSource } from "./draft-previews.js";
import { ReviewComponentDialog } from "./ReviewComponentDialog.js";
import type { WhoseCode } from "./whose-code.js";

type Open = Extract<ReviewState, { readonly step: "open" }>;

/** The site's look, which Storybook can't compile: what these drawings' own classes come to. */
const CSS = `
  body { font-family: sans-serif; color: #2b2622; background: #fdf8f1; }
  .prices { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 1rem; padding: 2rem; }
  .price { border: 1px solid #c9b79c; border-radius: 0.75rem; padding: 1rem; background: #fff; }
  .times { padding: 2rem; white-space: nowrap; }
  .times td { padding: 0.5rem 1.5rem; }
`;

const previews: DraftPreviewSource = {
  theme: () => starterSite().theme,
  compileCss: async () => ({ status: "compiled", css: CSS, bodyClass: "" }),
  context: () => DEFAULT_ITEM_CONTEXT,
};

const card = testComponent("card000000000000", { label: "Price card", place: "section" });

const PRICES = ["Small tin £4", "Large tin £7", "Gift box £18"]
  .map((each) => `<div class="price"><h3>${each}</h3><p>Baked every morning.</p></div>`)
  .join("");

/** A timetable with no room on a phone, as an AI wrote one. */
const TIMES = `<div class="times"><h2>Opening times</h2><table><tbody><tr>${[
  "Monday to Thursday",
  "Friday and Saturday",
  "Sundays and bank holidays",
]
  .map((day) => `<td>${day}</td>`)
  .join("")}</tr></tbody></table></div>`;

const drawn = (html: string, more: Partial<DraftPicture> = {}): DraftPicture =>
  ({ status: "shown", drawing: { html }, node: undefined, warnings: [], ...more }) as DraftPicture;

const made: WhoseCode = {
  from: "made",
  authors: ["The assistant"],
  losing: [],
  besideTheirs: false,
  isKept: false,
};

/** The dialog with `shown`, whose buttons do nothing. */
function Shown({ shown }: { readonly shown: Partial<Open> }) {
  const [preferences] = useState(() => preferencesForTest());
  const [controller] = useState(() => ({
    state: createStore<ReviewState>(() => ({
      step: "open",
      component: card,
      changed: false,
      whose: made,
      picture: drawn(`<div class="prices">${PRICES}</div>`),
      ...shown,
    })),
    keep: async () => undefined,
    discard: async () => undefined,
    drawAgain: () => undefined,
    pictured: () => undefined,
    close: () => undefined,
    dispose: () => undefined,
  }));
  return (
    <HelpProvider open={() => undefined}>
      <ReviewComponentDialog
        controller={controller}
        previews={previews}
        preferences={preferences}
      />
    </HelpProvider>
  );
}

const meta = {
  title: "Dialogs/Review an AI's Section",
  component: Shown,
  // In the app's smallest window, 960 × 600.
  tags: ["short-window"],
} satisfies Meta<typeof Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Once the preview has its page in it. */
const previewed = async () => {
  await waitFor(() => {
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(preview.querySelector("iframe")?.contentDocument?.body.textContent).toBeTruthy();
  });
};

/** One the assistant made, with nothing to look at first. */
export const Made: Story = { args: { shown: {} }, play: previewed };

/** Being drawn, once that has taken long enough to say so. */
export const Drawing: Story = {
  args: { shown: { picture: { status: "drawing" } } },
  play: async () => {
    const timeout = LOADING_DELAY_MS + 2_000;
    await screen.findByText("Drawing “Price card”…", {}, { timeout });
  },
};

/** With the most to look at first, under the longest name, which scrolls. */
export const ToLookAt: Story = {
  args: {
    shown: {
      component: testComponent(card.id, { label: LONGEST_COMPONENT_NAME, place: "section" }),
      whose: { ...made, authors: ["The assistant", "Claude"], besideTheirs: true },
      picture: drawn(`<div class="prices">${PRICES}</div>`, {
        warnings: [
          componentProblem("effect", { line: 21, name: "useEffect" }),
          componentProblem("form", { line: 48 }),
          componentProblem("handler", { line: 12, name: "onClick" }),
          componentProblem("dead-button"),
        ],
      }),
    },
  },
  play: previewed,
};

/** One that doesn't fit a phone, as a phone shows it: its last day is past the edge. */
export const PastAPhonesEdge: Story = {
  args: { shown: { picture: drawn(TIMES) } },
  play: async () => {
    await previewed();
    expect(await screen.findByText(/past the edge of the screen/)).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: "Mobile" }));
    await previewed();
  },
};

/** One it couldn't draw, which can't be kept. */
export const NotDrawn: Story = {
  args: { shown: { picture: { status: "failed", again: "no" } } },
};

/** One it couldn't draw just then. */
export const NotDrawnJustNow: Story = {
  args: { shown: { picture: { status: "failed", again: "now" } } },
};

/** One whose code was kept before an AI changed it, which an AI then changed again. */
export const ChangedWhileOpen: Story = {
  args: { shown: { changed: true, whose: { ...made, from: "kept", earlier: card } } },
  play: previewed,
};

/** One that came with the site, whose own code is still most of it. */
export const CameWithTheSite: Story = {
  args: { shown: { whose: { ...made, from: "theirs", earlier: card } } },
  play: previewed,
};

/** It couldn't be kept, which the dialog says over its buttons. */
export const NotKept: Story = { args: { shown: { failed: "keep" } }, play: previewed };
