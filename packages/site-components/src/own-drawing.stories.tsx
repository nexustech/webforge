import type { Meta, StoryObj } from "@storybook/react-vite";
import { filledDrawing, ownDrawingElement } from "./own-drawing.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";

/** What a component of the site's own drew, on the canvas, with no picture chosen for it yet. */
function Drawn({ html }: { readonly html: string }) {
  const shown = filledDrawing(
    { place: "section", fields: { photo: { kind: "media", label: "Picture" } }, defaults: {} },
    {
      id: "own",
      values: {},
      context: {
        ...EDITOR_RENDER_CONTEXT,
        emptyImage: () => "Choose an image",
        // As the canvas has them, which is what shows a button that does nothing at all.
        elementHint: () => "Add a link",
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
