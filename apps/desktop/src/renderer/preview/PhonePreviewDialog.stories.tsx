import type { Meta, StoryObj } from "@storybook/react-vite";
import { toast } from "@webforge/editor-ui";
import { StoryToaster } from "@webforge/editor-ui/stories";
import { t } from "@webforge/i18n";
import { useState } from "react";
import { screen, userEvent } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { takingClicks } from "../testing/stories.js";
import { PhonePreviewDialog, type PhoneState } from "./PhonePreviewDialog.js";

/** The dialog showing `state`, as Preview on Phone… opens it; `onStop` runs on Stop Phone Preview. */
function Showing({
  state,
  onStop = () => undefined,
}: {
  readonly state: PhoneState;
  readonly onStop?: () => void;
}) {
  const [store] = useState(() => createStore<PhoneState>(() => state));
  return <PhonePreviewDialog state={store} onStop={onStop} />;
}

const READY: PhoneState = {
  status: "ready",
  url: "http://192.168.1.23:52114/4f9c2a7e1b6d3f08a5c7e9b2d4f6a8c0/index.html",
};

// File → Preview on Phone… (3.2, F-PV-1): the preview's address on the Wi-Fi as a QR code.
const meta = {
  title: "Preview/PhonePreviewDialog",
  component: Showing,
} satisfies Meta<typeof Showing>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The address as a code for the phone's camera, written out too, and who else can open it. */
export const Ready: Story = { args: { state: READY } };

/**
 * Stop Phone Preview pressed, and main couldn't stop it (#2611): the dialog stays, and the notice
 * says so over it. `StoryToaster` mounts the `Toaster` as `App.tsx` mounts it, beside the dialog's
 * portal at the window's root, with the same props, so the notice stacks as the app's does. The
 * message is the one the command gives (`preview-commands.test.ts` holds that it does, once).
 */
export const StopFailed: Story = {
  // In the app's smallest window (960 × 600), where the notice and the dialog meet.
  tags: ["short-window"],
  args: { state: READY },
  render: ({ state }, { globals }) => (
    <>
      <Showing state={state} onStop={() => toast.error(t("preview.phone.stopFailed"))} />
      <StoryToaster globals={globals} />
    </>
  ),
  play: async () => {
    await userEvent.click(
      await takingClicks(screen.findByRole("button", { name: "Stop Phone Preview" })),
    );
    await screen.findByText(
      "Webforge couldn't stop the phone preview. Try again, or choose File › Close Site, which stops it.",
    );
  },
};

/** While the preview starts. */
export const Starting: Story = { args: { state: { status: "starting" } } };

/** The computer isn't on a network: what to do about it. */
export const Offline: Story = { args: { state: { status: "offline" } } };
