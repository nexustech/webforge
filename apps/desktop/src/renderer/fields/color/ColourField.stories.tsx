import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { atLevel } from "@webforge/editor-ui/simple-mode";
import { siteLibrary } from "@webforge/site-components";
import { within } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import { sessionWith, siteWideForTest } from "../../testing/fixtures.js";
import { colourFieldRenderer, type HardText } from "./ColourField.js";

// The Edit panel's colour field (1.37, UX-25, 2.20 B5), as the app draws it: the theme's colours as
// swatches, a shade and an opacity of the one chosen, and another colour of its own, in either mode
// (TC-2, #1219).

const session = sessionWith();
// A site with colours of its own in its theme (TC-1b), one of them chosen in a shade.
const withOwn = starterSite();
withOwn.theme.ownColors = [
  { id: "csky", name: "Harbour blue", color: { l: 0.62, c: 0.14, h: 240 } },
  { id: "cfern", name: "Fern", color: { l: 0.58, c: 0.13, h: 145 } },
];
const OwnColours = colourFieldRenderer({ session: sessionWith(withOwn) });
// A one-off used twice: offered as one of the person's colours (TC-3, #1221).
const Offering = colourFieldRenderer({
  session,
  toOwn: {
    uses: () => 2,
    add: async () => true,
    declined: createStore<readonly string[]>(() => []),
    saving: siteWideForTest(),
  },
});
// Its add failing (#3138).
const AddFailing = colourFieldRenderer({
  session,
  toOwn: {
    uses: () => 2,
    add: () => Promise.reject(new Error("It can't be added")),
    declined: createStore<readonly string[]>(() => []),
    saving: siteWideForTest(),
  },
});
// Its add waiting while a version is saved first (#1949): it never ends here.
const savingListeners = new Set<() => void>();
let savingNow = false;
const SavingFirst = colourFieldRenderer({
  session,
  toOwn: {
    uses: () => 2,
    add: () => {
      savingNow = true;
      for (const listener of savingListeners) listener();
      return new Promise<boolean>(() => undefined);
    },
    declined: createStore<readonly string[]>(() => []),
    saving: {
      savingFirst: () => savingNow,
      subscribe: (listener) => {
        savingListeners.add(listener);
        return () => savingListeners.delete(listener);
      },
    },
  },
});
const Simple = colourFieldRenderer({ session });

const meta = {
  title: "Edit/Fields/Colour",
  component: Simple,
  args: {
    id: "field-colour",
    labelId: "field-colour-label",
    name: "color",
    field: {
      kind: "color",
      label: "Text colour",
      options: [
        { label: "Text colour", value: "default" },
        { label: "Primary", value: "primary" },
        { label: "Secondary", value: "secondary" },
        { label: "Accent", value: "accent" },
      ],
    },
    value: "primary",
    onChange: () => undefined,
    onCommit: () => undefined,
  },
  // As in the Edit panel: its label above, in the right column's width.
  render: (args) => (
    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">
      <span id="field-colour-label" className="text-xs text-muted-foreground">
        Text colour
      </span>
      <Simple {...args} />
    </div>
  ),
} satisfies Meta<typeof Simple>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One of the theme's colours, in Simple mode. */
export const ThemeColour: Story = {};

/** Nothing chosen: the element's own colour. */
export const NoneChosen: Story = { args: { value: undefined } };

/**
 * Another colour, in Simple mode (TC-2): a pale one-off, marked off the theme, hard to read on the
 * page, with the nearest shade of it that reads one click away.
 */
export const AnotherColour: Story = { args: { value: "[#f5d0c5]" } };

/** The person's own colours under *Your colours*, one chosen in a shade at an opacity (TC-1b). */
export const YourColours: Story = {
  args: { value: "own-csky-700/80" },
  render: (args) => (
    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">
      <span id="field-colour-label" className="text-xs text-muted-foreground">
        Text colour
      </span>
      <OwnColours {...args} />
    </div>
  ),
};

/**
 * A one-off used twice on the site, offered as one of the person's colours (TC-3, #1221): named
 * there and then, or *Not Now*.
 */
export const AddToYourColours: Story = {
  args: { value: "[#1f6feb]/50" },
  render: (args) => (
    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">
      <span id="field-colour-label" className="text-xs text-muted-foreground">
        Text colour
      </span>
      <Offering {...args} />
    </div>
  ),
};

/**
 * Add to Your Colours pressed while a version of the site is saved first (#1949): off, saying why,
 * with the spinner and its words beside it once a second has passed (UI rules §3, §8.1).
 */
export const AddToYourColoursSavingFirst: Story = {
  args: { value: "[#1f6feb]/50" },
  render: (args) => (
    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">
      <span id="field-colour-label" className="text-xs text-muted-foreground">
        Text colour
      </span>
      <SavingFirst {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS + 200));
  },
};

/** Add to Your Colours failed (#3138): said under the name, which stays to try again. */
export const AddToYourColoursFailed: Story = {
  args: { value: "[#1f6feb]/50" },
  render: (args) => (
    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">
      <span id="field-colour-label" className="text-xs text-muted-foreground">
        Text colour
      </span>
      <AddFailing {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await within(canvasElement).findByRole("alert");
  },
};

const iconColour = siteLibrary.components.Icon?.fields.color;

/** An Icon's Colour (#3009): a new one's, which goes by what it's on, and one in the text's colour. */
export const OnAnIcon: Story = {
  render: () => (
    <div className="flex gap-4">
      {["theme", "default"].map((value) => (
        <div
          key={value}
          className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2"
        >
          <span id={`${value}-label`} className="text-xs text-muted-foreground">
            Colour
          </span>
          {iconColour?.kind === "color" && (
            <Simple
              id={value}
              labelId={`${value}-label`}
              name="color"
              field={{ ...iconColour, options: [...iconColour.options] }}
              value={value}
              onChange={() => undefined}
              onCommit={() => undefined}
            />
          )}
        </div>
      ))}
    </div>
  ),
};

const LEVELS = [
  { level: "Simple", At: atLevel("simple") },
  { level: "Advanced", At: atLevel("advanced") },
] as const;
const BACKGROUNDS = [
  { label: "Theme's", value: "theme" },
  { label: "Surface", value: "base-100" },
  { label: "Darkest surface", value: "base-300" },
  { label: "Neutral", value: "neutral" },
];
const OF_A_SECTION = [
  { name: "lookBackground", label: "Background", value: "base-300", options: BACKGROUNDS },
  { name: "lookBorderColor", label: "Border colour", value: "base-300", options: BACKGROUNDS },
  { name: "lookTitleColor", label: "Title colour", value: "base-300", options: BACKGROUNDS },
];

/**
 * One pale colour as a section's background, its border and its title, in Simple and Advanced mode
 * (#2945): only the title is text, so only it warns.
 */
export const OnlyTextWarns: Story = {
  render: () => (
    <div className="flex gap-4">
      {LEVELS.map(({ level, At }) => (
        <At key={level}>
          <div className="flex w-60 flex-col gap-3 border border-border-strong bg-panel p-2">
            <span className="text-xs">{level}</span>
            {OF_A_SECTION.map(({ name, label, value, options }) => (
              <div key={name} className="flex flex-col gap-1">
                <span id={`${level}-${name}-label`} className="text-xs text-muted-foreground">
                  {label}
                </span>
                <Simple
                  id={`${level}-${name}`}
                  labelId={`${level}-${name}-label`}
                  name={name}
                  field={{ kind: "color", label, options }}
                  value={value}
                  onChange={() => undefined}
                  onCommit={() => undefined}
                />
              </div>
            ))}
          </div>
        </At>
      ))}
    </div>
  ),
};

const HOVERED = {
  how: "hovered",
  ratio: 2.3,
  needed: 4.5,
  graphic: false,
  gradient: false,
} as const;
/** What the text on each colour falls short by, as the Edit panel finds it for the selected section. */
const HARD_TEXTS: Readonly<Record<string, HardText>> = {
  lookGradientTo: { how: "behind", ratio: 1.9, needed: 4.5, graphic: false, gradient: true },
  lookHoverColor: { how: "hovered", ratio: 2.3, needed: 4.5, graphic: false, gradient: false },
  lookColor: { how: "inBox", ratio: 1.2, needed: 4.5, graphic: false, gradient: false },
  lookBackground: { how: "behind", ratio: 1.9, needed: 3, graphic: true, gradient: false },
  iconHovered: { how: "hovered", ratio: 1.9, needed: 3, graphic: true, gradient: false },
  iconInBox: { how: "inBox", ratio: 1.2, needed: 3, graphic: true, gradient: false },
  titleHovered: { ...HOVERED, part: "title" },
  subtitleHovered: { ...HOVERED, part: "subtitle", only: "phones" },
  tabletsOnly: { ...HOVERED, how: "behind", only: "phonesAndTablets" },
  computersOnly: { ...HOVERED, how: "own", only: "computers" },
};
const TextOnColours = colourFieldRenderer({
  session,
  use: () => undefined,
  hardText: (name) => HARD_TEXTS[name],
});
const WITH_TEXT = [
  { name: "lookGradientTo", label: "To", value: "base-300" },
  { name: "lookHoverColor", label: "Background when hovered", value: "neutral" },
  { name: "lookColor", label: "Text colour", value: "base-100" },
  { name: "lookBackground", label: "An Icon's Background", value: "base-300" },
  { name: "iconHovered", label: "An Icon's, when hovered", value: "neutral" },
  { name: "iconInBox", label: "Text colour, over an Icon in a box", value: "base-100" },
];

/** Each of `rows` as its field shows it, with its warning, in Simple and Advanced mode. */
const warned = (rows: typeof WITH_TEXT) => (
  <div className="flex gap-4">
    {LEVELS.map(({ level, At }) => (
      <At key={level}>
        <div className="flex w-60 flex-col gap-3 border border-border-strong bg-panel p-2">
          <span className="text-xs">{level}</span>
          {rows.map(({ name, label, value }) => (
            <div key={name} className="flex flex-col gap-1">
              <span id={`${level}-${name}-label`} className="text-xs text-muted-foreground">
                {label}
              </span>
              <TextOnColours
                id={`${level}-${name}`}
                labelId={`${level}-${name}-label`}
                name={name}
                field={{ kind: "color", label, options: BACKGROUNDS }}
                value={value}
                onChange={() => undefined}
                onCommit={() => undefined}
              />
            </div>
          ))}
        </div>
      </At>
    ))}
  </div>
);

/**
 * A section's gradient, its colour when hovered and its Text colour, whose text can't be read on one
 * end, with the pointer on it and in the boxes inside it (#2980), and an Icon that can't be seen on
 * its Background (#3009), with the pointer on it and in a box (#3091), in Simple and Advanced mode.
 */
export const TextOnIt: Story = { render: () => warned(WITH_TEXT) };

const BY_DEVICE = [
  { name: "titleHovered", label: "Background when hovered", value: "neutral" },
  { name: "subtitleHovered", label: "Background when hovered", value: "neutral" },
  { name: "tabletsOnly", label: "Background", value: "neutral" },
  { name: "computersOnly", label: "Text colour", value: "base-100" },
];

/**
 * A section's title and its subtitle, in colours of their own, that can't be read on its colour when
 * hovered (#3065), and faults on some devices only, seen on another (#3031), in both modes.
 */
export const ByDevice: Story = { render: () => warned(BY_DEVICE) };
