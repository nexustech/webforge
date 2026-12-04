import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { TooltipProvider } from "../ui/tooltip.js";
import { PasswordInput, type SecretKind } from "./password-input.js";

// A password, a token, a key or a passphrase, shown on request (#1735, #1794). The value is made
// up, never a real one.
const MADE_UP = "not-a-real-password";

function Field({
  what,
  invalid = false,
}: {
  readonly what?: SecretKind;
  readonly invalid?: boolean;
}) {
  const [value, setValue] = useState(MADE_UP);
  return (
    <TooltipProvider>
      <div className="flex w-72 flex-col gap-1 text-xs">
        <label htmlFor="secret">Password</label>
        <PasswordInput
          id="secret"
          {...(what === undefined ? {} : { what })}
          aria-invalid={invalid}
          value={value}
          onChange={(event) => setValue(event.currentTarget.value)}
        />
      </div>
    </TooltipProvider>
  );
}

const meta = {
  title: "Edit/Fields/Password",
  component: Field,
  parameters: { layout: "centered" },
} satisfies Meta<typeof Field>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The field's toggle. */
const toggleIn = (canvas: HTMLElement) =>
  canvas.querySelector<HTMLButtonElement>('button[aria-label="Show password"]');

/** As it starts: hidden, its Show password toggle not pressed. */
export const Hidden: Story = {};

/** Shown: the same toggle, pressed (#1794). */
export const Shown: Story = {
  play: async ({ canvasElement }) => {
    toggleIn(canvasElement)?.click();
    for (let tries = 0; tries < 50; tries++) {
      if (toggleIn(canvasElement)?.getAttribute("aria-pressed") === "true") return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("It never showed");
  },
};

/** The pointer on the toggle (#1794): its fill stays inside the field's edge and corners. */
export const ToggleHovered: Story = {
  tags: ["hovered"],
  play: ({ canvasElement }) => {
    toggleIn(canvasElement)?.setAttribute("data-story-hover", "");
  },
};

/** The same with an error: the field's red edge stays whole around the hovered toggle (#1794). */
export const ToggleHoveredWithError: Story = {
  tags: ["hovered"],
  args: { invalid: true },
  play: ({ canvasElement }) => {
    toggleIn(canvasElement)?.setAttribute("data-story-hover", "");
  },
};

/** A passphrase's toggle says so (#1794, UI rules §8.3). */
export const Passphrase: Story = { args: { what: "passphrase" } };
