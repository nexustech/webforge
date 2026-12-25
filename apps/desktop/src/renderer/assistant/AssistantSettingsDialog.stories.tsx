import type { Meta, StoryObj } from "@storybook/react-vite";
import { takingClicks } from "@webforge/editor-ui/stories";
import { expect, screen, userEvent, waitFor } from "storybook/test";
import {
  createFakeAssistant,
  FAKE_MODEL,
  FAKE_STATUS,
  NEWER_VERSION_STATUS,
} from "../testing/fake-assistant.js";
import { AssistantSettingsDialog } from "./AssistantSettingsDialog.js";

// The assistant's settings (6.9c, AIA-6, AIA-8), opened from Settings › Assistant, on 6.9a's
// stand-in for main.
const meta = { title: "Dialogs/Assistant Settings", tags: ["full-window"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** One opening of the dialog, the same for each draw of the story. */
const OPENING = {};

/** Off: Turn On… shows the consent first. */
export const Off: Story = {
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        status: { ...FAKE_STATUS, enabled: false, consentVersion: null },
      })}
    />
  ),
};

/**
 * Turned off, but a key couldn't be deleted (#2696): it stays on this computer, said with Delete
 * Key to try again, in the app's smallest window.
 */
export const KeyNotDeleted: Story = {
  tags: ["short-window"],
  render: () => {
    const fake = createFakeAssistant();
    return (
      <AssistantSettingsDialog
        opened={OPENING}
        onOpenChange={() => undefined}
        api={{
          ...fake,
          // Turned off and said so, as main does, then the key's delete fails (`changedAfter`):
          // still signed in, as the key is still here.
          setEnabled: async () => {
            fake.emit({ type: "status", status: { ...FAKE_STATUS, enabled: false } });
            throw new Error("The key couldn't be deleted.");
          },
        }}
      />
    );
  },
  play: async () => {
    const dialog = await screen.findByRole("dialog", { name: "Assistant" });
    // Measured once it has finished opening, as it zooms in, and turned off.
    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0));
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Turn Off" })));
    await screen.findByText("The assistant is off");
    const top = dialog.getBoundingClientRect().top;
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't delete its key/);
    expect(screen.getByRole("button", { name: "Delete Key" })).toBeVisible();
    // The line comes in below: the dialog's top edge stays where it was (UI rules §1).
    expect(dialog.getBoundingClientRect().top).toBe(top);
  },
};

/**
 * A change of where requests go that main couldn't make (#2696): the choice goes back to where
 * they still go, and says so.
 */
export const ProviderNotChanged: Story = {
  tags: ["short-window"],
  render: () => {
    const fake = createFakeAssistant();
    return (
      <AssistantSettingsDialog
        opened={OPENING}
        onOpenChange={() => undefined}
        api={{
          ...fake,
          update: async () => {
            throw new Error("The old key couldn't be deleted.");
          },
        }}
      />
    );
  },
  play: async () => {
    const dialog = await screen.findByRole("dialog", { name: "Assistant" });
    // Measured once it has finished opening, as it zooms in.
    await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0));
    const top = dialog.getBoundingClientRect().top;
    await userEvent.click(
      await takingClicks(screen.findByRole("radio", { name: /Ollama on this computer/ })),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't change where/);
    expect(screen.getByRole("radio", { name: /OpenRouter/ })).toBeChecked();
    // The line comes in below: the dialog's top edge stays where it was (UI rules §1).
    expect(dialog.getBoundingClientRect().top).toBe(top);
  },
};

/** A provider only a newer version knows was chosen (6.37a): off until another is. */
export const NewerVersionProvider: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({ status: NEWER_VERSION_STATUS })}
    />
  ),
};

/** On, past 80% of this month's limit. */
export const On: Story = {
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        status: {
          ...FAKE_STATUS,
          month: { spentUsd: 4.2, limitUsd: 5, warned: true, reached: false },
        },
      })}
    />
  ),
};

/** On, not signed in to OpenRouter yet: by the browser, or with a code. */
export const SignedOut: Story = {
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        status: { ...FAKE_STATUS, provider: { kind: "openrouter", signedIn: false } },
      })}
    />
  ),
};

/** On, with Advanced open: review before applying, and models that may keep requests (#2140). */
export const Advanced: Story = {
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({ status: { ...FAKE_STATUS, reviewBeforeApplying: true } })}
    />
  ),
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByText("Advanced")));
    await screen.findByRole("checkbox", { name: /Review/ });
  },
};

/** Choosing a costlier model asks first, saying about what a reply costs (AIA-8). */
export const CostlierModel: Story = {
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        models: [
          FAKE_MODEL,
          {
            ...FAKE_MODEL,
            id: "example/model-large",
            name: "Example Large",
            tested: false,
            perReplyUsd: 2.5,
            pricey: true,
          },
        ],
      })}
    />
  ),
  play: async () => {
    await userEvent.selectOptions(
      await takingClicks(screen.findByRole("combobox", { name: "The model that answers" })),
      "example/model-large",
    );
    await screen.findByRole("alertdialog", { name: "Use a Costlier Model?" });
  },
};

/** Allowing models that may keep requests asks first, with the warning (AIA-7). */
export const ModelsThatKeepRequests: Story = {
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant()}
    />
  ),
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByText("Advanced")));
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /Allow models that may keep requests/ }),
    );
    await screen.findByRole("alertdialog", { name: "Allow Models That May Keep Requests?" });
  },
};

/**
 * LM Studio on another computer of the network didn't answer for the model list: its message names
 * it, with Try Again under it (#2666). Pressed, the list is read again; the dialog's top edge stays
 * where it was as the message gives way to the loading line and comes back.
 */
export const ModelListDidNotAnswer: Story = {
  // In the app's smallest window, 960 × 600 (#1172).
  tags: ["short-window"],
  render: () => {
    const fake = createFakeAssistant({
      status: {
        ...FAKE_STATUS,
        provider: {
          kind: "lmstudio",
          baseUrl: "http://192.168.1.101:1234/v1",
          onLocalNetwork: true,
        },
      },
    });
    return (
      <AssistantSettingsDialog
        opened={OPENING}
        onOpenChange={() => undefined}
        api={{ ...fake, models: async () => ({ status: "offline" }) }}
      />
    );
  },
  play: async () => {
    const dialog = await screen.findByRole("dialog", { name: "Assistant" });
    const first = await screen.findByRole("button", { name: "Try Again" });
    const top = dialog.getBoundingClientRect().top;

    await userEvent.click(await takingClicks(first));
    expect(dialog.getBoundingClientRect().top).toBe(top);
    // A new Try Again once the list has failed again, with the focus on it.
    await waitFor(() => {
      const again = screen.getByRole("button", { name: "Try Again" });
      expect(again).not.toBe(first);
      expect(again).toHaveFocus();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/didn't answer/);
    expect(dialog.getBoundingClientRect().top).toBe(top);
  },
};
