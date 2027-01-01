import type { Meta, StoryObj } from "@storybook/react-vite";
import { pressKeepsSizes, takingClicks } from "@webforge/editor-ui/stories";
import { expect, screen, userEvent, waitFor } from "storybook/test";
import type { AssistantApi } from "../../shared/ipc/assistant.js";
import {
  createFakeAssistant,
  FAKE_MODEL,
  FAKE_STATUS,
  type FakeAssistantOptions,
  NEWER_VERSION_STATUS,
  serverStatus,
} from "../testing/fake-assistant.js";
import { scrollToTop } from "../testing/stories.js";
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

/** The dialog once it has finished opening, as it zooms in, and where its top edge is. */
async function openedDialog() {
  const dialog = await screen.findByRole("dialog", { name: "Assistant" });
  await waitFor(() => expect(dialog.getAnimations()).toHaveLength(0));
  return { dialog, top: dialog.getBoundingClientRect().top };
}

/**
 * Turned off before, but a key couldn't be deleted (#2696): said each time Settings opens until
 * it's gone (#2755), with Delete Key to try again, in the app's smallest window. Tried here, and
 * failed again: the line goes and comes back.
 */
export const KeyNotDeleted: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        // Still signed in, as the key is still here.
        status: { ...FAKE_STATUS, enabled: false, consentVersion: null, keyNotDeleted: true },
        settingsFail: true,
      })}
    />
  ),
  play: async () => {
    const { dialog, top } = await openedDialog();
    const said = await screen.findByRole("alert");
    expect(said.textContent).toMatch(/couldn't delete one of the assistant's keys/);
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Delete Key" })));
    // Another line: the first went as it was tried.
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(said));
    expect(screen.getByRole("button", { name: "Delete Key" })).toBeVisible();
    // The line comes in below: the dialog's top edge stays where it was (UI rules §1).
    expect(dialog.getBoundingClientRect().top).toBe(top);
  },
};

/** Turned off, but whether a key is left can't be told, as the keys can't be read (#2755). */
export const KeyNotKnown: Story = {
  tags: ["short-window"],
  render: () => {
    const api = createFakeAssistant();
    return (
      <AssistantSettingsDialog
        opened={OPENING}
        onOpenChange={() => undefined}
        api={{
          ...api,
          setEnabled: async () => {
            api.emit({ type: "status", status: { ...FAKE_STATUS, enabled: false } });
            throw new Error("The keys can't be read.");
          },
        }}
      />
    );
  },
  play: async () => {
    const { dialog, top } = await openedDialog();
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Turn Off" })));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't check/);
    expect(screen.getByText("The assistant is off")).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete Key" })).toBeVisible();
    expect(dialog.getBoundingClientRect().top).toBe(top);
  },
};

/** Turn On couldn't be done (#2754): still off, said beside the button. */
export const TurnOnFailed: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        status: { ...FAKE_STATUS, enabled: false, consentVersion: null },
        settingsFail: true,
      })}
    />
  ),
  play: async () => {
    const { dialog, top } = await openedDialog();
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Turn On…" })));
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Turn On" })));
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /couldn't turn the assistant on/,
    );
    expect(dialog.getBoundingClientRect().top).toBe(top);
  },
};

/** The limit couldn't be set (#2754): said under the field, which keeps what was typed. */
export const LimitNotSet: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({ settingsFail: true })}
    />
  ),
  play: async () => {
    const { dialog, top } = await openedDialog();
    const field = await takingClicks(
      screen.findByRole("spinbutton", { name: "Limit in US dollars" }),
    );
    await userEvent.type(field, "12");
    await userEvent.click(screen.getByRole("button", { name: "Set Limit" }));
    const said = await screen.findByRole("alert");
    expect(said.textContent).toMatch(/couldn't set the limit/);
    expect(field).toHaveValue(12);
    expect(dialog.getBoundingClientRect().top).toBe(top);
    await scrollToTop(field);
  },
};

/** The model couldn't be changed (#2754): the list shows the one that still answers. */
export const ModelNotChanged: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({
        models: [FAKE_MODEL, { ...FAKE_MODEL, id: "example/model-small", name: "Example Small" }],
        settingsFail: true,
      })}
    />
  ),
  play: async () => {
    const { dialog, top } = await openedDialog();
    const list = await takingClicks(
      screen.findByRole("combobox", { name: "The model that answers" }),
    );
    await userEvent.selectOptions(list, "example/model-small");
    const said = await screen.findByRole("alert");
    expect(said.textContent).toMatch(/couldn't change the model/);
    expect(list).toHaveValue(FAKE_MODEL.id);
    expect(dialog.getBoundingClientRect().top).toBe(top);
    await scrollToTop(list);
  },
};

/** A setting under Advanced couldn't be changed (#2754): said under it, and it stays as it was. */
export const SettingNotChanged: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({ settingsFail: true })}
    />
  ),
  play: async () => {
    const { dialog, top } = await openedDialog();
    await userEvent.click(await takingClicks(screen.findByText("Advanced")));
    const review = await screen.findByRole("checkbox", { name: /Review changes/ });
    await userEvent.click(review);
    const said = await screen.findByRole("alert");
    expect(said.textContent).toMatch(/couldn't change this setting/);
    expect(review).not.toBeChecked();
    expect(dialog.getBoundingClientRect().top).toBe(top);
    await scrollToTop(review);
  },
};

/**
 * A change of where requests go that main couldn't make (#2696): the choice goes back to where
 * they still go, and says so.
 */
export const ProviderNotChanged: Story = {
  tags: ["short-window"],
  render: () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={createFakeAssistant({ settingsFail: true })}
    />
  ),
  play: async () => {
    const { dialog, top } = await openedDialog();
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

/** The dialog on the stand-in with `options`, with `more`'s calls in place of its own. */
const settings =
  (options: FakeAssistantOptions, more: Partial<AssistantApi> = {}) =>
  () => (
    <AssistantSettingsDialog
      opened={OPENING}
      onOpenChange={() => undefined}
      api={{ ...createFakeAssistant(options), ...more }}
    />
  );

/** Signing in waits, for the browser or a code. */
const SIGNING_IN: FakeAssistantOptions = {
  status: { provider: { kind: "openrouter", signedIn: false } },
  signInWaits: true,
};

/** On another server, which takes a key. */
const ON_SERVER: FakeAssistantOptions = { status: serverStatus("ai.example.org") };

/** A call whose answer never comes. */
const never = () => new Promise<never>(() => undefined);

/** Signing in couldn't be cancelled (#3085): said under Cancel, which stays to press again. */
export const CancelSignInFailed: Story = {
  tags: ["short-window"],
  render: settings({ ...SIGNING_IN, fails: ["cancelSignIn"] }),
  play: async () => {
    const { dialog, top } = await openedDialog();
    await userEvent.click(
      await takingClicks(screen.findByRole("button", { name: "Sign In with OpenRouter…" })),
    );
    const cancel = await screen.findByRole("button", { name: "Cancel" });
    await userEvent.click(cancel);
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't cancel signing in/);
    expect(cancel).toBeVisible();
    expect(dialog.getBoundingClientRect().top).toBe(top);
    await scrollToTop(cancel);
  },
};

/** A code sent (#3085): Sign In says Signing In… in the width it had, so nothing moves. */
export const SigningInWithCode: Story = {
  tags: ["short-window"],
  render: settings(SIGNING_IN, { finishSignIn: never }),
  play: async () => {
    await openedDialog();
    await userEvent.click(
      await takingClicks(screen.findByRole("button", { name: "Sign In with a Code…" })),
    );
    await userEvent.type(
      await screen.findByRole("textbox", { name: "The code OpenRouter shows" }),
      "sample-code",
    );
    await pressKeepsSizes(screen.getByRole("button", { name: "Sign In" }), "Signing In…", "form");
  },
};

/** Types a key in the open dialog; its Save Key button. */
async function keyTyped() {
  await openedDialog();
  await userEvent.type(await takingClicks(screen.findByLabelText(KEY)), "sample-key");
  return screen.getByRole("button", { name: "Save Key" });
}
const KEY = /key for this server/i;

/** A key that couldn't be saved (#3085) stays in its field, hidden, to try again. */
export const KeyNotSaved: Story = {
  tags: ["short-window"],
  render: settings({ ...ON_SERVER, fails: ["setKey"] }),
  play: async () => {
    const save = await keyTyped();
    await userEvent.click(save);
    const said = await screen.findByText(/couldn't save the key/);
    expect(said).toBeVisible();
    expect(screen.getByLabelText(KEY)).toHaveValue("sample-key");
    await scrollToTop(save);
  },
};

/** A server whose long name doesn't fit a line, so what's said of it wraps. */
const LONG_NAME = "a-server-with-a-very-long-name-that-runs-on-and-on-and-on.models.example.org";

/** The key's server didn't answer (#3135): it's named, and the key stays in its field. */
export const KeyServerOffline: Story = {
  tags: ["short-window"],
  render: settings(
    { status: serverStatus(LONG_NAME) },
    { setKey: async () => ({ status: "offline" }) },
  ),
  play: async () => {
    const save = await keyTyped();
    await userEvent.click(save);
    const said = await screen.findByText(/didn't answer/);
    await expect(said).toBeVisible();
    await expect(said.scrollWidth).toBeLessThanOrEqual(said.clientWidth);
    await expect(screen.getByLabelText(KEY)).toHaveValue("sample-key");
    await scrollToTop(save);
  },
};

/** Another provider was chosen as the key was saved (#3135): it wasn't kept, and that's said. */
export const KeyProviderChanged: Story = {
  tags: ["short-window"],
  render: settings(ON_SERVER, { setKey: async () => ({ status: "provider-changed" }) }),
  play: async () => {
    const save = await keyTyped();
    await userEvent.click(save);
    await expect(await screen.findByText(/^The provider changed before/)).toBeVisible();
    await scrollToTop(save);
  },
};

/**
 * The same for an OpenRouter key, pasted at the foot of the settings, as another server is chosen:
 * its form goes, and what's said comes into view at the top (#3135).
 */
export const OpenRouterKeyProviderChanged: Story = {
  tags: ["large-text-window"],
  render: () => {
    const api = createFakeAssistant(SIGNING_IN);
    return (
      <AssistantSettingsDialog
        opened={OPENING}
        onOpenChange={() => undefined}
        api={{
          ...api,
          setKey: async () => {
            api.emit({ type: "status", status: serverStatus("ai.example.org") });
            return { status: "provider-changed" };
          },
        }}
      />
    );
  },
  play: async () => {
    const { dialog } = await openedDialog();
    await userEvent.click(await takingClicks(screen.findByText("Advanced")));
    const field = screen.getByLabelText("An OpenRouter key, instead of signing in");
    await userEvent.type(field, "sample-key");
    const save = screen.getByRole("button", { name: "Save Key" });
    // Scrolled as far down as it goes.
    save.scrollIntoView({ block: "start" });
    await userEvent.click(save);
    const said = await screen.findByText(/^The provider changed before/);
    await waitFor(() => {
      const { top, bottom } = said.getBoundingClientRect();
      const around = dialog.getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(around.top);
      expect(bottom).toBeLessThanOrEqual(around.bottom);
    });
    await scrollToTop(said);
  },
};

/** Save Key pressed (#3085): it says Saving… in the width it had, so the field keeps its own. */
export const SavingKey: Story = {
  tags: ["short-window"],
  render: settings(ON_SERVER, { setKey: never }),
  play: async () => {
    const save = await keyTyped();
    await pressKeepsSizes(save, "Saving…", "form");
    await scrollToTop(save);
  },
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
