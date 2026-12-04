import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { ChoiceCard } from "./choice-card.js";

const ANSWERS = [
  {
    value: "host",
    title: "A web host with a control panel",
    description:
      "cPanel, Plesk or another. You'll need its address, your user name and your password.",
  },
  { value: "netlify", title: "Netlify", description: "Sign in with your Netlify account." },
  {
    value: "none",
    title: "I don't have a host yet",
    description: "What kind of host works, and other ways to put your website online.",
  },
] as const;

/** A choice of three, the first chosen from the start (UR-10), as Publish's first screen asks it. */
function Choice() {
  const [chosen, setChosen] = useState<string>(ANSWERS[0].value);
  return (
    <fieldset className="m-0 flex w-[32rem] flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-medium">Where is your website hosted?</legend>
      {ANSWERS.map((answer) => (
        <ChoiceCard
          key={answer.value}
          name="host"
          value={answer.value}
          title={answer.title}
          description={answer.description}
          checked={chosen === answer.value}
          onChoose={() => setChosen(answer.value)}
        />
      ))}
    </fieldset>
  );
}

const meta = {
  title: "Base/ChoiceCard",
  component: Choice,
  parameters: { layout: "centered" },
} satisfies Meta<typeof Choice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** As it opens: the usual answer already chosen, with no "Recommended" label. */
export const Chosen: Story = {};

/** From the keyboard: the focus on the chosen card, and an arrow choosing the next one. */
export const Keyboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(
      canvas.getByRole("radio", { name: "A web host with a control panel" }),
    ).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("radio", { name: "Netlify" })).toBeChecked();
  },
};
