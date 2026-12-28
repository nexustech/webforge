import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import { useState } from "react";
import { expect, fireEvent, userEvent, within } from "storybook/test";
import { inAdvancedMode } from "../../simple-mode.js";
import { EditPanel } from "./edit-panel.js";
import type { EditPanelField } from "./edit-panel-types.js";
import type { ListChange } from "./field-spec.js";

const meta = {
  title: "Edit/EditPanel",
  component: EditPanel,
  args: { kind: "item", fields: [], onChange: () => undefined, onCommit: () => undefined },
  decorators: [
    (Story) => (
      <div className="h-96 w-72 bg-panel">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EditPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

const heroFields: EditPanelField[] = [
  { name: "title", kind: "text", label: "Title", group: "content", value: "Fresh ideas" },
  { name: "buttonLabel", kind: "text", label: "Button text", group: "content", value: "Contact" },
  {
    name: "alignment",
    kind: "select",
    label: "Alignment",
    group: "style",
    value: "centre",
    options: [
      { label: "Centre", value: "centre" },
      { label: "Left", value: "left" },
    ],
  },
];

/** Nothing selected on the canvas. */
export const Empty: Story = {};

/** A Hero selected: its text on Content, its alignment on Style. Changes are kept in the story. */
export const Hero: Story = {
  render: () => {
    const [fields, setFields] = useState(heroFields);
    return (
      <EditPanel
        kind="Hero"
        heading="Hero"
        fields={fields}
        onChange={(name, value) =>
          setFields((current) =>
            current.map((field) => (field.name === name ? { ...field, value } : field)),
          )
        }
        onCommit={() => undefined}
      />
    );
  },
};

/**
 * A section's overlay too weak for its text over some images: the warning sits under the slider,
 * above its help, and never blocks the change (2.26).
 */
export const OverlayWarning: Story = {
  args: {
    heading: "Text",
    fields: [
      {
        name: "overlay",
        kind: "slider",
        label: "Overlay",
        group: "style",
        value: "20",
        steps: [
          { label: "None", value: "0" },
          { label: "Light", value: "20" },
          { label: "Medium", value: "40" },
          { label: "Strong", value: "60" },
          { label: "Very strong", value: "80" },
        ],
        help: "A layer of colour over the image, so the text stays easy to read.",
        warning:
          "The text may be hard to read on some images: its contrast can fall to 2.1:1, below the 4.5:1 most people need. Choose a stronger overlay.",
      },
    ],
  },
};

/** A select in the Appearance group, with where its value comes from (CT-3). */
const appearance = (
  name: string,
  label: string,
  value: string,
  source: EditPanelField["source"],
): EditPanelField => ({
  name,
  kind: "select",
  label,
  group: "style",
  value,
  options: [
    { label: "Same as theme", value: "default" },
    { label: "None", value: "none" },
    { label: "Large", value: "large" },
    { label: "Full", value: "full" },
  ],
  optionGroup: { id: "appearance", label: "Appearance" },
  ...(source === undefined ? {} : { source }),
});

/**
 * Where each Appearance value comes from (3.12, CT-3): the element's own, here or on the device
 * shown; a class of its own; its kind's look and the theme's token, each a link that shows it.
 */
export const Provenance: Story = {
  args: {
    heading: "Button",
    fields: [
      appearance("lookCorners", "Corners", "default", {
        text: "Same as theme (Corners: Medium)",
        onReveal: () => undefined,
      }),
      appearance("lookShadow", "Shadow", "large", {
        text: "Same as the theme's look for Button",
        onReveal: () => undefined,
      }),
      appearance("lookBorder", "Border", "none", { text: "Set here" }),
      appearance("lookOpacity", "Opacity", "full", { text: "Set on Mobile" }),
      appearance("lookBackground", "Background", "default", { text: "Class (Advanced)" }),
    ],
  },
};

/** An element with only style fields starts on the Style tab. */
export const StyleOnly: Story = {
  args: { heading: "Section", fields: heroFields.filter((field) => field.group === "style") },
};

/**
 * A List's item selected: it has no style of its own, as it's styled through its List, so there's
 * no Style tab, only Content (#1824).
 */
export const NoStyleOfItsOwn: Story = {
  args: {
    heading: "List item",
    fields: [{ name: "text", kind: "text", label: "Text", group: "content", value: "Fresh bread" }],
  },
};

/**
 * The Header's options on a site whose menu links to a section: *Highlight the section in view*,
 * with its help read as the switch's description (5.10b, GA10-1).
 */
export const HeaderSectionHighlight: Story = {
  args: {
    heading: "Header",
    fields: [
      {
        name: "sticky",
        kind: "toggle",
        label: "Stay at the top when scrolling",
        group: "style",
        value: true,
      },
      {
        name: "scrollStyle",
        kind: "select",
        label: "Change style when scrolling",
        group: "style",
        value: "shadow",
        options: [
          { label: "Shadow", value: "shadow" },
          { label: "Shrink", value: "shrink" },
        ],
      },
      {
        name: "sectionHighlight",
        kind: "toggle",
        label: "Highlight the section in view",
        group: "style",
        value: true,
        help: "As visitors scroll, the menu lights up the section they're looking at.",
      },
    ],
  },
};

/** Every line {@link HelpOnTheValue}'s fields may say. */
const THEME_LINES = [
  "Bold and editorial, for boutiques, jewellers, bookshops and magazines",
  "Plain and clear, for any business",
];

/** Options whose help is on the value chosen, and one without. */
const HELPED: readonly EditPanelField[] = [
  {
    name: "theme",
    kind: "select",
    label: "Theme",
    group: "style",
    value: "gazette",
    options: [{ label: "Gazette", value: "gazette" }],
    help: "Bold and editorial, for boutiques, jewellers, bookshops and magazines",
    helpAmong: THEME_LINES,
  },
  {
    name: "pairing",
    kind: "select",
    label: "Font pairing",
    group: "style",
    value: "simple",
    options: [{ label: "Simple", value: "simple" }],
    help: "Plain and clear, for any business",
    helpAmong: THEME_LINES,
  },
  {
    name: "size",
    kind: "select",
    label: "Text size",
    group: "style",
    value: "standard",
    options: [{ label: "Standard", value: "standard" }],
  },
];

/**
 * Help that says what the value chosen is like (#2109), as under the Theme tab's lists: across the
 * row, with room for the tallest line it may be, so the field below stays put as it changes.
 */
export const HelpOnTheValue: Story = {
  args: {
    kind: "Section",
    heading: "Section",
    fields: HELPED,
  },
};

/** Why a story's options, or its group's Apply Look, are off: a reason the app gives. */
const LOCKED = reason("shell.disabled.layoutLocked");

/**
 * Options off, whose help is on the value chosen (#2109, #2272), in the app's smallest window: why,
 * in the help's place, under the control as any other field's, without the room for the other lines.
 */
export const HelpOnTheValueOff: Story = {
  tags: ["short-window"],
  args: {
    kind: "Section",
    heading: "Section",
    // Its availability goes with a field whole, which a spread of the union can't show TS.
    fields: HELPED.map(
      (field) => ({ ...field, disabled: true, disabledReason: LOCKED }) as EditPanelField,
    ),
  },
};

/** The same at 125% interface text, which is the window's zoom: the same here. */
export const HelpOnTheValueOffAt125: Story = {
  ...HelpOnTheValueOff,
  // Named again: Storybook reads the tags without running the file, so it misses a spread one.
  tags: ["short-window"],
  decorators: [
    (Story) => (
      <div style={{ zoom: 1.25 }}>
        <Story />
      </div>
    ),
  ],
};

const sizes = [
  { label: "Small", value: "small" },
  { label: "Medium", value: "medium" },
  { label: "Large", value: "large" },
];

/**
 * A Section seen on Mobile: a padding set for Mobile only (its dot in the accent colour, its group
 * changed), a slider using Desktop's value (a grey dot), a switch the same on every device.
 */
export const StyleFields: Story = {
  render: () => {
    const [fields, setFields] = useState<EditPanelField[]>([
      {
        name: "padding",
        kind: "spacing",
        label: "Padding",
        group: "style",
        value: "small",
        options: sizes,
        responsive: true,
        overridden: true,
        changed: true,
      },
      {
        name: "gap",
        kind: "slider",
        label: "Space between elements",
        group: "style",
        value: "medium",
        steps: sizes,
        responsive: true,
      },
      { name: "fullWidth", kind: "toggle", label: "Full width", group: "style", value: false },
    ]);
    const set = (
      name: string,
      change: Partial<Pick<EditPanelField, "value" | "changed" | "responsive" | "overridden">>,
    ) =>
      setFields((current) =>
        current.map((field) => (field.name === name ? { ...field, ...change } : field)),
      );
    return (
      <EditPanel
        kind="Section"
        heading="Section"
        device="Mobile"
        fields={fields}
        onChange={(name, value) => set(name, { value, overridden: true, changed: true })}
        onCommit={() => undefined}
        onReset={(name) => set(name, { value: "medium", overridden: false, changed: false })}
        onResetToDefault={(names) => {
          for (const name of names)
            set(name, { value: "medium", overridden: false, changed: false });
        }}
      />
    );
  },
};

/**
 * The Style tab in a 240 px column (#278): every row keeps its label and control side by side, a
 * long label wrapped between its words rather than cut (#1719), and every control reachable by Tab.
 */
export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div className="w-60">
        <Story />
      </div>
    ),
  ],
  args: {
    heading: "Section",
    device: "Mobile",
    fields: [
      {
        name: "padding",
        kind: "spacing",
        label: "Padding",
        group: "style",
        value: "small",
        options: sizes,
        responsive: true,
      },
      {
        name: "gap",
        kind: "slider",
        label: "Space between elements",
        group: "style",
        value: "medium",
        steps: sizes,
      },
      { name: "fullWidth", kind: "toggle", label: "Full width", group: "style", value: false },
      {
        name: "alignment",
        kind: "select",
        label: "Alignment",
        group: "style",
        value: "centre",
        options: [
          { label: "Centre", value: "centre" },
          { label: "Left", value: "left" },
        ],
      },
    ],
  },
};

/**
 * A group's name too long for its line, in a column at its narrowest (200 px): it takes a second
 * line and its row grows with it, as another language's or a wider font's would.
 */
export const LongGroupName: Story = {
  args: {
    kind: "Text",
    heading: "Text",
    single: true,
    fields: ["Size of each kind of text and its headings", "Fonts"].map((label) => ({
      name: label,
      kind: "select",
      label: "Size",
      group: "content",
      value: "medium",
      options: sizes,
      optionGroup: { id: label, label },
    })),
    onResetToDefault: () => undefined,
  },
  decorators: [
    (Story) => (
      <div className="h-full" style={{ width: 200 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const heading = within(canvasElement).getByRole("button", { name: /^Size of each kind/ });
    // The words, measured apart from their button: a row of a fixed height lets them spill out.
    const words = document.createRange();
    words.selectNodeContents(heading);
    const row = heading.getBoundingClientRect();
    const text = [...words.getClientRects()].filter(({ height }) => height > 0);
    await expect(row.height).toBeGreaterThan(30);
    await expect(Math.min(...text.map(({ top }) => top))).toBeGreaterThanOrEqual(row.top - 1);
    await expect(Math.max(...text.map(({ bottom }) => bottom))).toBeLessThanOrEqual(row.bottom + 1);
  },
};

/**
 * The space between elements on each device (SP-5), the Section seen on Mobile: Desktop's value,
 * Tablet's own (its name in the accent), and Mobile taking Tablet's (the dot on Tablet).
 */
export const PerDevice: Story = {
  args: {
    heading: "Section",
    device: "Mobile",
    onChangeOn: () => undefined,
    fields: [
      {
        name: "gap",
        kind: "slider",
        label: "Space between elements",
        group: "style",
        value: "small",
        steps: sizes,
        responsive: true,
        devices: [
          { id: "desktop", label: "Desktop", value: "large", own: true, inEffect: false },
          { id: "tablet", label: "Tablet", value: "small", own: true, inEffect: true },
          { id: "mobile", label: "Mobile", value: "small", own: false, inEffect: false },
        ],
      },
    ],
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Space between elements on each device" }),
    );
  },
};

/**
 * The same in the right column at its narrowest, 200 px (#1719): "Space between elements" wraps
 * between its words, its device dot after its last, and the arrow goes under it when it has no
 * room beside it.
 */
export const PerDeviceNarrow: Story = {
  ...PerDevice,
  decorators: [
    (Story) => (
      <div className="w-50">
        <Story />
      </div>
    ),
  ],
};

/**
 * Searching for "pad" (SP-6): the matching part of each label is marked, and a group's header
 * shows its copy, paste and reset buttons while hovered or focused (SP-7).
 */
export const SearchAndGroupActions: Story = {
  args: {
    heading: "Section",
    onPaste: () => undefined,
    onResetToDefault: () => undefined,
    fields: [
      {
        name: "padding",
        kind: "spacing",
        label: "Padding",
        group: "style",
        value: "small",
        options: sizes,
        changed: true,
      },
      { name: "fullWidth", kind: "toggle", label: "Full width", group: "style", value: false },
    ],
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    await userEvent.type(panel.getByRole("searchbox", { name: "Search options" }), "pad");
    // As Tab reaching it: a key, then the focus, so its tooltip opens (#2836).
    const copy = panel.getByRole("button", { name: "Copy Spacing" });
    fireEvent.keyDown(copy, { key: "Tab" });
    copy.focus();
  },
};

/** Opens Padding's right-click menu and arrows onto Reset, so its tooltip opens (UR-15). */
async function openPaddingMenu(canvasElement: HTMLElement): Promise<void> {
  const panel = within(canvasElement);
  const style = panel.queryByRole("tab", { name: "Style" });
  if (style !== null) await userEvent.click(style);
  fireEvent.contextMenu(await panel.findByText("Padding", { selector: "label" }), {
    clientX: 40,
    clientY: 120,
  });
  // The menu is drawn outside the story's root; once it's open, the arrow keys move into it.
  await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: /^Reset/ });
  await userEvent.keyboard("{ArrowDown}");
}

/**
 * An option's right-click menu with nothing to put back (#2251): Reset to Default is greyed out,
 * and the arrow keys reach it and open its tooltip saying why (UR-15).
 */
export const ResetSaysWhy: Story = {
  args: {
    heading: "Section",
    onResetToDefault: () => undefined,
    fields: [
      {
        name: "padding",
        kind: "spacing",
        label: "Padding",
        group: "style",
        value: "small",
        options: sizes,
      },
    ],
  },
  play: ({ canvasElement }) => openPaddingMenu(canvasElement),
};

/**
 * A changed option that's off by its own reason (#2251, UR-15): its Reset is greyed out, its tooltip
 * the option's reason.
 */
export const ResetOfAnOptionThatsOff: Story = {
  args: {
    heading: "Section",
    onResetToDefault: () => undefined,
    fields: [
      {
        name: "padding",
        kind: "spacing",
        label: "Padding",
        group: "style",
        value: "large",
        options: sizes,
        changed: true,
        disabled: true,
        disabledReason: LOCKED,
      },
    ],
  },
  play: ({ canvasElement }) => openPaddingMenu(canvasElement),
};

/**
 * A group's right-click menu with nothing to reset and its app actions off (#2251): Reset Group's
 * reason in its tooltip as the arrow keys reach it (UR-15), and the two Apply Look items' shared
 * reason once, under the last (UR-13).
 */
export const GroupMenuWithItemsOff: Story = {
  args: {
    heading: "Section",
    onResetToDefault: () => undefined,
    groupActions: (id: string) =>
      id === "spacing"
        ? [
            {
              label: "Apply Look to Every Section on This Page",
              unavailable: LOCKED,
              onSelect: () => undefined,
            },
            {
              label: "Apply Look to Every Section on the Site",
              unavailable: LOCKED,
              onSelect: () => undefined,
            },
          ]
        : [],
    fields: [
      {
        name: "padding",
        kind: "spacing",
        label: "Padding",
        group: "style",
        value: "small",
        options: sizes,
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement);
    const style = panel.queryByRole("tab", { name: "Style" });
    if (style !== null) await userEvent.click(style);
    fireEvent.contextMenu(await panel.findByRole("button", { name: "Spacing" }), {
      clientX: 40,
      clientY: 110,
    });
    await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: /^Reset Group/ });
    await userEvent.keyboard("{ArrowDown}");
  },
};

const tokens = ["None", "S", "M", "L", "XL"].map((label) => ({
  label,
  value: label.toLowerCase(),
}));
const sides = ["Top", "Right", "Bottom", "Left"].map((label) => ({
  label,
  value: label.toLowerCase(),
}));

/**
 * A Section's padding and margin per side (1.32): padding set on two sides, so a row per side;
 * the margin above and below the same, so one row for both.
 */
export const BoxSpacing: Story = {
  render: () => {
    const [fields, setFields] = useState<EditPanelField[]>([
      {
        name: "padding",
        kind: "box",
        label: "Padding",
        group: "style",
        value: { top: "l", bottom: "l" },
        options: tokens,
        sides,
      },
      {
        name: "margin",
        kind: "box",
        label: "Margin",
        group: "style",
        value: {},
        options: tokens,
        sides: sides.filter((side) => side.value === "top" || side.value === "bottom"),
      },
    ]);
    return (
      <EditPanel
        kind="Section"
        heading="Section"
        fields={fields}
        onChange={(name, value) =>
          setFields((current) =>
            current.map((field) => (field.name === name ? { ...field, value } : field)),
          )
        }
        onCommit={() => undefined}
      />
    );
  },
};

/** A repeating list: a row per testimonial, the open one's fields below it (F-ED-6). */
export const RepeatingList: Story = {
  render: () => {
    const [items, setItems] = useState([
      { id: "a", quote: "The best bread in town", author: "Sam" },
      { id: "b", quote: "Friendly and fast", author: "Alex" },
      { id: "c", quote: "", author: "" },
    ]);
    return (
      <EditPanel
        kind="Testimonials"
        heading="Testimonials"
        fields={[
          {
            name: "testimonials",
            kind: "list",
            label: "Testimonials",
            group: "content",
            itemLabel: "Testimonial",
            itemFields: [
              { name: "quote", kind: "text", label: "Quote" },
              { name: "author", kind: "text", label: "Name" },
            ],
            value: items,
          },
        ]}
        onChange={(_name, change) => {
          const listChange = change as ListChange;
          setItems((current) => {
            switch (listChange.type) {
              case "add":
                return [...current, { id: String(current.length + 1), quote: "", author: "" }];
              case "remove":
                return current.filter((item) => item.id !== listChange.id);
              case "move": {
                const moved = current.find((item) => item.id === listChange.id);
                const rest = current.filter((item) => item.id !== listChange.id);
                return moved === undefined
                  ? current
                  : [...rest.slice(0, listChange.to), moved, ...rest.slice(listChange.to)];
              }
              case "edit":
                return current.map((item) =>
                  item.id === listChange.id
                    ? { ...item, [listChange.name]: listChange.value }
                    : item,
                );
            }
          });
        }}
        onCommit={() => undefined}
      />
    );
  },
};

/** The Advanced tab (Advanced mode): CSS classes, the anchor and attributes, checked as typed. */
export const AdvancedTab: Story = {
  decorators: [inAdvancedMode],
  args: {
    heading: "Heading",
    fields: [
      {
        name: "className",
        kind: "text",
        label: "CSS classes",
        group: "advanced",
        placeholder: "e.g. shadow-lg rounded-box",
        value: "italic",
      },
      {
        name: "anchorId",
        kind: "text",
        label: "Anchor ID",
        group: "advanced",
        placeholder: "e.g. opening-times",
        value: "",
        validate: (value) =>
          /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)
            ? undefined
            : "Use lowercase letters, digits and single hyphens, starting with a letter",
      },
      {
        name: "attributes",
        kind: "list",
        label: "Attributes",
        group: "advanced",
        itemLabel: "Attribute",
        orderless: true,
        itemFields: [
          { name: "name", kind: "text", label: "Name" },
          { name: "value", kind: "text", label: "Value" },
        ],
        value: [{ id: "0", name: "data-track", value: "hero" }],
      },
    ],
  },
};
