import type { Meta, StoryObj } from "@storybook/react-vite";
import { createTextEditor } from "@webforge/engine";
import { reason } from "@webforge/i18n";
import { MAX_TEXT_LENGTH } from "@webforge/site-components";
import { useState } from "react";
import { userEvent, within } from "storybook/test";
import { sessionWith } from "../../testing/fixtures.js";
import { richTextField } from "./field.js";

// The Edit panel's rich text field (#2853): a format bar over a box that grows with its text, for
// text the canvas can't always edit, as a site's own component's.

const RichText = richTextField({ session: sessionWith(), createTextEditor });

const BREAD =
  "<p>Baked here every morning, with flour from <strong>the mill</strong> down the road.</p>" +
  "<ul><li><p>Sourdough</p></li><li><p>Rye, with <em>caraway</em></p></li></ul>" +
  '<p>Ask for <span class="bg-primary/20">today’s loaf</span>, or ' +
  '<a href="mailto:rosa@example.com">order <span class="bg-primary/20"><span class="text-primary">ahead</span></span></a>.</p>' +
  '<ol><li><p>Choose a loaf</p></li></ol><p style="text-align: center;"><u>Closed on Mondays</u></p>';

/** One field as the Edit panel draws it, its label above it, `width` wide, that can be typed in. */
function Shown({
  name = "one",
  label = "Description",
  text,
  width = "w-60",
  off = false,
}: {
  readonly name?: string;
  readonly label?: string;
  readonly text: string | undefined;
  readonly width?: string;
  readonly off?: boolean;
}) {
  const [value, setValue] = useState<unknown>(text);
  const id = `field-${name}`;
  return (
    <div className={`flex flex-col gap-1 bg-panel p-2 text-foreground ${width}`}>
      <span id={`${id}-label`} className="text-xs text-muted-foreground">
        {label}
      </span>
      <RichText
        id={id}
        labelId={`${id}-label`}
        field={{ kind: "richtext", label, maxLength: MAX_TEXT_LENGTH }}
        value={value}
        onChange={setValue}
        onCommit={() => undefined}
        {...(off
          ? { disabled: true as const, disabledReason: reason("editPanel.resetField.same") }
          : {})}
      />
    </div>
  );
}

const meta = {
  title: "Edit/Fields/Rich text",
  component: Shown,
  args: { text: BREAD },
} satisfies Meta<typeof Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every kind of formatting it takes. */
export const Filled: Story = {};

/** No text yet: a box three lines tall. */
export const Empty: Story = { args: { text: undefined } };

/** The caret in the coloured link: both menus say Brand, each with its icon; its link is shown. */
export const InALink: Story = {
  play: async ({ canvasElement }) => {
    const target = await within(canvasElement).findByText("ahead");
    await userEvent.pointer({ keys: "[MouseLeft]", target, offset: 2 });
  },
};

/** Past twelve lines it scrolls inside itself; most of its room used, it says so. */
export const Long: Story = {
  args: { text: `<p>${"Bread, cakes and coffee. ".repeat(680)}</p>` },
};

/** A paste that would make it longer than it may be, refused whole, with the reason. */
export const TooLong: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByText("Sourdough"));
    await userEvent.paste("Bread, cakes and coffee. ".repeat(900));
  },
};

/** A quotation, a list in one, and one in another, each with a line at its side (#3143). */
export const Quotations: Story = {
  args: {
    text:
      "<p>Sam came by.</p><blockquote><p>Best bread in town, and the best cakes too.</p></blockquote>" +
      "<blockquote><p>To bring:</p><ul><li><p>Flour</p></li></ul><blockquote><p>And a bowl.</p></blockquote></blockquote>",
  },
};

/** Off: greyed out, bar and all. */
export const Off: Story = { args: { off: true } };

/** As wide as a list item's open row at the panel's narrowest (#2942), two rows open. */
export const Narrowest: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <Shown
        name="ana"
        label="About Ana"
        text="<p>Bakes the <strong>bread</strong>.</p>"
        width="w-[186px]"
      />
      <Shown name="ben" label="About Ben" text={BREAD} width="w-[186px]" />
    </div>
  ),
};
