import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { TooltipProvider } from "../ui/tooltip.js";
import { PasswordInput } from "./password-input.js";

// A password, a token or a key, shown on request (#1735). The value is made up, never a real one.
const MADE_UP = "not-a-real-password";

function Field({ what }: { readonly what?: "password" | "token" | "key" }) {
  const [value, setValue] = useState(MADE_UP);
  return (
    <TooltipProvider>
      <div className="flex w-72 flex-col gap-1 text-xs">
        <label htmlFor="secret">Password</label>
        <PasswordInput
          id="secret"
          {...(what === undefined ? {} : { what })}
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

/** As it starts: hidden, with its Show password button. */
export const Hidden: Story = {};

/** Shown, its button now Hide password. */
export const Shown: Story = {
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')?.click();
    for (let tries = 0; tries < 50; tries++) {
      if (canvasElement.querySelector('button[aria-label="Hide password"]') !== null) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("It never showed");
  },
};
