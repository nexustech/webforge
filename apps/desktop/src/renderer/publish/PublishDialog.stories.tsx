import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { takingClicks } from "@webforge/editor-ui/stories";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";
import type { ListedDestination } from "../../shared/ipc/publish.js";
import { HelpProvider } from "../help/index.js";
import { type NetlifyPublishApi, PublishDialog, type PublishDialogApi } from "./PublishDialog.js";

const HOST_KEY = "SHA256:nThbg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8";

/** A site's destinations: one ready, one whose host changed since its password was saved. */
const SOME: ListedDestination[] = [
  {
    destination: {
      id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
      name: "Rosa's Bakery",
      kind: "file-transfer",
      settings: {
        protocol: "sftp",
        host: "sftp.rosasbakery.co.uk",
        user: "rosa",
        folder: "/home/rosa/public_html",
        url: "https://www.rosasbakery.co.uk",
        signIn: "password",
      },
    },
    signIn: "saved",
    trust: { hostKey: HOST_KEY },
  },
  {
    destination: {
      id: "0b9a8f6e-3c2d-4e1f-8a7b-6c5d4e3f2a10",
      name: "Old host",
      kind: "file-transfer",
      settings: {
        protocol: "ftps",
        host: "ftp.oldhost.example",
        user: "rosa",
        folder: "/httpdocs",
      },
    },
    signIn: "changed",
    trust: {},
  },
];

/** The main process's side, listing `listed`; every test connects. */
const publishWith = (listed: ListedDestination[]): PublishDialogApi => ({
  destinations: async () => ({ status: "listed", destinations: listed }),
  saveDestination: async () => ({ status: "failed", reason: "unknown" }),
  removeDestination: async () => ({ status: "removed" }),
  testSavedDestination: async () => ({ ok: true }),
  testConnection: async () => ({ ok: true }),
  readHostKey: async () => ({ status: "read", hostKey: HOST_KEY }),
  chooseKeyFile: async () => ({ status: "cancelled" }),
});

/** Netlify (4.4b), with no sign-in through its page; nothing it's asked for works. */
const NETLIFY: NetlifyPublishApi = {
  canSignIn: false,
  signIn: async () => ({ status: "failed", reason: "not-set-up" }),
  cancelSignIn: async () => undefined,
  forgetSignIn: () => undefined,
  signInWithToken: async () => ({ status: "failed", reason: "unauthorized" }),
  sites: async () => ({ status: "listed", sites: [] }),
  checkAccess: async () => ({ status: "checked", protected: false }),
  createSite: async () => ({ status: "failed", reason: "failed" }),
  testSaved: async () => ({ ok: true }),
  save: async () => ({ status: "failed", reason: "unknown" }),
};

const meta = {
  title: "Dialogs/Publish",
  component: PublishDialog,
  tags: ["full-window"],
  args: {
    open: true,
    publish: publishWith(SOME),
    netlify: NETLIFY,
    sessionId: () => "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
    notify: () => undefined,
    notifyClosed: () => undefined,
    onSaved: () => undefined,
    onListed: () => undefined,
    onPublish: () => undefined,
    onClose: () => undefined,
  },
} satisfies Meta<typeof PublishDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two destinations: one ready to publish to, one whose password must be typed again. */
export const Destinations: Story = {};

/**
 * Two destinations ready, the site last published to the second (#1744): its Publish is the
 * dialog's one primary, the first's secondary.
 */
export const LastPublishedToTheSecond: Story = {
  args: {
    publish: publishWith(
      SOME.map((each, index) =>
        index === 1 ? { ...each, signIn: "saved", lastPublished: true } : each,
      ),
    ),
  },
};

/** Elements set to Don't Publish (#1512): how many, and Show, which selects the first. */
export const WithUnpublished: Story = {
  args: { unpublished: { count: 3, show: () => undefined } },
};

/** Items the website is published without (#2937): how many, and Site Check, which says why. */
export const WithLeftOut: Story = {
  args: { leftOut: { count: 2, checking: false, unchecked: false, show: () => undefined } },
};

/** Both: elements set to Don't Publish over the destinations, and items left out under them. */
export const WithUnpublishedAndLeftOut: Story = {
  args: {
    unpublished: { count: 3, show: () => undefined },
    leftOut: { count: 1, checking: false, unchecked: false, show: () => undefined },
  },
};

/** Waits for the checking line, which comes only once the check takes a while. */
const saysItIsChecking = async () => {
  await screen.findByText("Checking what can be shown…", undefined, {
    timeout: LOADING_DELAY_MS + 2_000,
  });
};

/** What the site's own components draw still being found out, once that takes a while (#2937). */
export const CheckingWhatIsLeftOut: Story = {
  args: { leftOut: { count: 0, checking: true, unchecked: false, show: () => undefined } },
  play: saysItIsChecking,
};

/** One known already, while the pages not opened yet are still being checked. */
export const CheckingWithLeftOut: Story = {
  args: { leftOut: { count: 1, checking: true, unchecked: false, show: () => undefined } },
  play: saysItIsChecking,
};

/** What's left out couldn't be checked (#3138): said, as no line would read as nothing left out. */
export const LeftOutUnchecked: Story = {
  args: { leftOut: { count: 0, checking: false, unchecked: true, show: () => undefined } },
};

/** That under every other line, in the smallest window: the dialog fits it, and doesn't scroll. */
export const LeftOutUncheckedWithEveryLine: Story = {
  tags: ["short-window"],
  args: {
    unpublished: { count: 3, show: () => undefined },
    leftOut: { count: 1, checking: false, unchecked: true, show: () => undefined },
  },
  play: async () => {
    const dialog = await screen.findByRole("dialog");
    await screen.findByRole("alert");
    await expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight);
  },
};

/** Republishing a saved version (4.6b) with elements set to Don't Publish: no Show (#1512). */
export const RepublishWithUnpublished: Story = {
  args: { republishing: "Before the menu", unpublished: { count: 1 } },
};

/**
 * A site with none yet (#1014): "Where is your website hosted?", a card for each answer, the usual
 * one (a web host) chosen with no label saying so (#1750, UR-10), Netlify offered and Help able to
 * open, and Close and Next.
 */
export const None: Story = {
  args: { publish: publishWith([]) },
  decorators: [
    (Story) => (
      <HelpProvider open={() => undefined}>
        <Story />
      </HelpProvider>
    ),
  ],
};

/** A Netlify destination (4.4b), listed by its site's address. */
export const WithNetlify: Story = {
  args: {
    publish: publishWith([
      ...SOME.slice(0, 1),
      {
        destination: {
          id: "c0ffee00-1111-4222-8333-444455556666",
          name: "Rosa's Bakery on Netlify",
          kind: "netlify",
          siteId: "3d3f0a5e-1111-4222-8333-444455556666",
          url: "https://rosas-bakery.netlify.app",
        },
        signIn: "saved",
        trust: {},
      },
    ]),
  },
};

/**
 * A destination's Test Connection answered (#2581): its result shows under its row while Publish
 * stays open, and is gone the next time it opens (`Destinations`).
 */
export const Tested: Story = {
  play: async () => {
    await userEvent.click(
      await takingClicks(
        screen.findByRole("button", { name: "Test the connection to “Rosa's Bakery”" }),
      ),
    );
    await screen.findByText(/Connected\. .* can publish your site here\./);
  },
};

/** Remove… asked about first: the saved password goes with it, outside Undo, so red (#1445). */
export const RemoveDestination: Story = {
  play: async () => {
    await userEvent.click(
      await takingClicks(screen.findByRole("button", { name: "Remove “Old host”…" })),
    );
    await screen.findByRole("alertdialog", { name: "Remove “Old host”?" });
  },
};

/**
 * A web host's Save that main hasn't answered after the one delay (#2522): Save shows it's busy,
 * the spinner over its words, Back beside it as it was; another press saves nothing more.
 */
export const SavingAWebHost: Story = {
  args: {
    publish: { ...publishWith([]), saveDestination: () => new Promise(() => undefined) },
  },
  play: async () => {
    await userEvent.click(await takingClicks(screen.findByRole("button", { name: "Next" })));
    const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await userEvent.type(form.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await userEvent.type(form.getByLabelText("User name", { exact: true }), "rosa");
    await userEvent.type(form.getByLabelText("Password", { exact: true }), "test-only-password");
    await userEvent.click(form.getByRole("button", { name: "Save" }));
    await waitFor(
      () => {
        if (form.getByRole("button", { name: "Save" }).getAttribute("aria-busy") !== "true") {
          throw new Error("Save isn't busy yet");
        }
      },
      { timeout: LOADING_DELAY_MS * 3 },
    );
  },
};
