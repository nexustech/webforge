import type { Meta, StoryObj } from "@storybook/react-vite";
import { Swatch } from "./swatch.js";

/** Colours that test an edge: near the panel's own in each appearance, and none at all. */
const COLOURS = [
  { name: "White", colour: "oklch(100% 0 0)" },
  { name: "Near white", colour: "oklch(97% 0.01 250)" },
  { name: "Mid", colour: "oklch(55% 0.2 260)" },
  { name: "Near black", colour: "oklch(22% 0.01 250)" },
  { name: "None", colour: undefined },
] as const;

/** Each colour as a round and a square swatch, on the surface given. */
function Swatches({ surface }: { readonly surface: string }) {
  return (
    <ul className={`m-0 flex list-none flex-col gap-1.5 p-2 ${surface}`}>
      {COLOURS.map(({ name, colour }) => (
        <li key={name} className="flex items-center gap-2 text-xs">
          <Swatch colour={colour} shape="round" className="size-4" />
          <Swatch colour={colour} className="size-4" />
          <Swatch colour={colour} className="h-6 w-16" />
          {name}
        </li>
      ))}
    </ul>
  );
}

const meta = {
  title: "Base/Swatch",
  component: Swatches,
  args: { surface: "bg-panel" },
} satisfies Meta<typeof Swatches>;

export default meta;
type Story = StoryObj<typeof meta>;

/** On a panel: White and Near white keep their edge in Light, Near black in Dark; None is marked. */
export const OnAPanel: Story = {};

/** On a field's fill, as in a button's suggestion: the edge is at 3:1 here too, in Dark. */
export const OnAField: Story = { args: { surface: "bg-input" } };

/** On a toolbar, the lightest surface in Dark. */
export const OnAToolbar: Story = { args: { surface: "bg-toolbar" } };

/** With text on it, as an image palette's chips: the text is read out, the swatch isn't. */
export const WithText: Story = {
  render: () => (
    <div className="flex gap-2 bg-panel p-2">
      <Swatch colour="oklch(45% 0.24 277.023)" className="px-2 py-1.5 text-xs text-white">
        Brand
      </Swatch>
      <Swatch colour="oklch(97% 0.01 250)" className="px-2 py-1.5 text-xs text-black">
        Surface
      </Swatch>
    </div>
  ),
};
