import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect } from "react";
import { QUIET_ACTION_TOAST, Toaster, toast } from "./sonner.js";

const meta = {
  title: "Base/Toaster",
  component: Toaster,
  parameters: { layout: "fullscreen" },
  // Each story passes the appearance it's drawn in, from the theme global.
  args: { theme: "dark" },
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

function UndoToast() {
  useEffect(() => {
    // An Undo toast as 1.11 shows it after a delete; it stays until dismissed.
    toast("Deleted Heading", {
      action: { label: "Undo", onClick: () => undefined },
      duration: Number.POSITIVE_INFINITY,
    });
  }, []);
  return null;
}

export const Undo: Story = {
  render: (_args, { globals }) => (
    <div className="h-40">
      <Toaster theme={globals.theme === "light" ? "light" : "dark"} />
      <UndoToast />
    </div>
  ),
};

function StoppedToast() {
  useEffect(() => {
    // A Media import stopped partway (#1745): what came in, as every step's Undo notice says it.
    toast("Added 3 of 20 to Media", {
      action: { label: "Undo", onClick: () => undefined },
      duration: Number.POSITIVE_INFINITY,
    });
  }, []);
  return null;
}

/** A Media import stopped partway: what came in, with Undo, drawn as every Undo notice is. */
export const Stopped: Story = {
  render: (_args, { globals }) => (
    <div className="h-40">
      <Toaster theme={globals.theme === "light" ? "light" : "dark"} />
      <StoppedToast />
    </div>
  ),
};

function WorkingToast() {
  useEffect(() => {
    // A progress notice, as an export or a Media import shows it: the editor's one spinner (#1745),
    // with a quiet Cancel.
    toast.loading("Adding to Media…", {
      description: "3 of 20 added",
      action: { label: "Cancel", onClick: () => undefined },
      className: QUIET_ACTION_TOAST,
      duration: Number.POSITIVE_INFINITY,
    });
  }, []);
  return null;
}

export const Working: Story = {
  render: (_args, { globals }) => (
    <div className="h-40">
      <Toaster theme={globals.theme === "light" ? "light" : "dark"} />
      <WorkingToast />
    </div>
  ),
};
