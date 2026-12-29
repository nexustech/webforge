import type { Meta, StoryObj } from "@storybook/react-vite";
import { filledDrawing, ownDrawingElement } from "./own-drawing.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { runBehaviours } from "./stories/run-behaviours.js";

/**
 * What a component of the site's own drew, with no picture chosen for it yet: on the canvas, or as
 * a website has it for `site`.
 */
function Drawn({ html, site = false }: { readonly html: string; readonly site?: boolean }) {
  const shown = filledDrawing(
    { place: "section", fields: { photo: { kind: "media", label: "Picture" } }, defaults: {} },
    {
      id: "own",
      values: {},
      context: {
        ...EDITOR_RENDER_CONTEXT,
        emptyImage: () => "Choose an image",
        // As the canvas has them, which is what shows a button that does nothing at all.
        ...(!site && { elementHint: () => "Add a link" }),
        drawing: () => ({ html }),
      },
    },
  );
  return ownDrawingElement(shown, true);
}

const meta = {
  title: "Site components/A site's own component",
  component: Drawn,
} satisfies Meta<typeof Drawn>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An empty picture says so in the shape its component gave it: words, or an icon in a small one. */
export const EmptyPictures: Story = {
  args: {
    html: `<div class="flex flex-wrap items-center gap-6 p-8">
      <img data-wf-field="photo" class="h-40 w-64 rounded-box object-cover">
      <img data-wf-field="photo" class="h-12 w-12 rounded-full object-cover">
      <img data-wf-field="photo" class="size-16 rounded-box object-cover">
      <p class="text-lg">Hand made in Hightown</p>
    </div>`,
  },
};

/** A component's own `<button>` does nothing, so the canvas shows it greyed (#2164). */
export const ButtonsThatDoNothing: Story = {
  args: {
    html: `<div class="flex flex-wrap items-center gap-6 p-8">
      <button class="btn btn-primary">Book a table</button>
      <button class="rounded-box border border-current px-4 py-2">See the menu</button>
      <p class="text-lg">Hand made in Hightown</p>
    </div>`,
  },
};

/**
 * One in a link does what the link does (#2164): here a link that works, one with no page chosen for
 * it yet, and a card, whose words stay.
 */
export const ButtonsInALink: Story = {
  args: {
    html: `<div class="flex flex-wrap items-start gap-6 p-8">
      <div><a href="mailto:rosa@example.com"><button class="btn btn-primary">Write to us</button></a></div>
      <div><a data-wf-field="-"><button class="btn btn-primary">See the menu</button></a></div>
      <a data-wf-field="-" class="card border border-current p-4"><p>Our bread</p><button class="font-bold">Read more</button></a>
    </div>`,
  },
};

const slide = (words: string, more = "") =>
  `<div data-wf-behaviour="slide" class="${more}"><blockquote class="rounded-box border border-current p-6 text-lg">${words}</blockquote></div>`;
const SLIDES = ["The best bread in town.", "Worth the walk.", "Ask for the rye."];
/** A carousel of its own on `ground`, with `inside` before its slides. */
const carousel = (ground: string, asked: string, inside = "", more = "") =>
  `<div class="${ground} p-8"><div data-wf-behaviour="carousel ${asked}" aria-label="What people say">${inside}${SLIDES.map((words) => slide(words, more)).join("")}</div></div>`;

const DARK = "bg-neutral text-neutral-content";

/** Slides with Webforge's arrows, dots and button to stop them, on a light and a dark ground. */
export const Carousels: Story = {
  args: {
    site: true,
    html: `${carousel("bg-base-100", "dots-above autoplay-10")}${carousel(DARK, "dots-under autoplay-10", "", "basis-1/2")}`,
  },
  play: () => runBehaviours("carousel"),
};

const ARROWS = `<div data-wf-behaviour="carousel-controls"><div class="absolute inset-x-2 top-1/2 flex -translate-y-1/2 justify-between">
  <button data-wf-behaviour="previous" class="btn btn-circle btn-primary">←</button>
  <button data-wf-behaviour="next" class="btn btn-circle btn-primary">→</button>
</div></div>`;

/** Arrows of its own, which it puts over the slides. */
export const CarouselWithItsOwnArrows: Story = {
  args: { site: true, html: carousel("bg-base-100", "dots-under", ARROWS, "px-16") },
  play: () => runBehaviours("carousel"),
};

/** On the canvas every slide shows, one under another, as no script moves them. */
export const CarouselOnTheCanvas: Story = {
  args: { html: carousel("bg-base-100", "dots-under", ARROWS) },
};

const TABS = (ground: string) =>
  `<div class="${ground} p-8"><div data-wf-behaviour="tabs">${[
    ["Opening times", "Seven to three, but not on Monday."],
    ["Prices", "Loaves from £4."],
  ]
    .map(
      ([label, words]) =>
        `<div data-wf-behaviour="tab"><p data-wf-behaviour="tab-label">${label}</p><p>${words}</p></div>`,
    )
    .join("")}</div></div>`;

/** Panels a visitor chooses from. */
export const OwnTabs: Story = {
  args: { site: true, html: TABS("bg-base-100") },
  play: () => runBehaviours("tabs"),
};

/** The same on a dark ground, whose text the row takes the colour of. */
export const OwnTabsOnADarkGround: Story = {
  args: { site: true, html: TABS(DARK) },
  play: () => runBehaviours("tabs"),
};

/** On the canvas every panel shows under its label. */
export const TabsOnTheCanvas: Story = { args: { html: TABS("bg-base-100") } };
