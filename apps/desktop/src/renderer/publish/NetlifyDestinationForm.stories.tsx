import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { Dialog, DialogContent, LOADING_DELAY_MS } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type ComponentProps, useState } from "react";
import { screen, userEvent, waitFor } from "storybook/test";
import { type NetlifyDestinationApi, NetlifyDestinationForm } from "./NetlifyDestinationForm.js";

/** A Netlify account with two sites, the second with visitor access on. */
const netlify: NetlifyDestinationApi = {
  canSignIn: true,
  signIn: async () => ({ status: "signed-in", handle: "8d2c1f0e-1111-4222-8333-444455556666" }),
  cancelSignIn: async () => undefined,
  forgetSignIn: () => undefined,
  signInWithToken: async () => ({
    status: "signed-in",
    handle: "8d2c1f0e-1111-4222-8333-444455556666",
  }),
  // The second site's visitors must log in to Netlify.
  checkAccess: async (_account, siteId) => ({
    status: "checked",
    protected: siteId === "7a1b2c3d-1111-4222-8333-444455556666",
  }),
  sites: async () => ({
    status: "listed",
    sites: [
      {
        id: "3d3f0a5e-1111-4222-8333-444455556666",
        name: "rosas-bakery",
        url: "https://rosas-bakery.netlify.app",
      },
      {
        id: "7a1b2c3d-1111-4222-8333-444455556666",
        name: "rosas-staging",
        url: "https://rosas-staging.netlify.app",
      },
    ],
  }),
};

/** Drawn as Publish draws it (#1456): a step of its dialog, as wide. */
const inPublish: Decorator = (Story) => (
  <Dialog open>
    <DialogContent className="flex flex-col sm:max-w-2xl">
      <Story />
    </DialogContent>
  </Dialog>
);

const meta = {
  title: "Dialogs/Netlify destination",
  component: NetlifyDestinationForm,
  tags: ["full-window"],
  decorators: [inPublish],
  args: { netlify, onSave: () => undefined, onBack: () => undefined },
} satisfies Meta<typeof NetlifyDestinationForm>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A new destination: sign in, or paste a token and connect. */
export const New: Story = {};

/** Before the app has its Netlify client ID: a pasted token is the only sign-in (4.4b). */
export const TokenOnly: Story = { args: { netlify: { ...netlify, canSignIn: false } } };

/** Editing one this computer has the sign-in for: its sites listed, its own chosen. */
export const Editing: Story = {
  args: {
    editing: {
      id: "c0ffee00-1111-4222-8333-444455556666",
      name: "Rosa's Bakery on Netlify",
      siteId: "3d3f0a5e-1111-4222-8333-444455556666",
      signedIn: true,
    },
  },
};

/** A site with visitor access on, chosen: the warning that visitors must log in (ADR 0006). */
export const VisitorAccess: Story = {
  args: {
    editing: {
      id: "c0ffee00-1111-4222-8333-444455556666",
      name: "Staging",
      siteId: "7a1b2c3d-1111-4222-8333-444455556666",
      signedIn: true,
    },
  },
};

/** The account's sites still being read, past the one delay: the shared loading line (#2009). */
export const ReadingSites: Story = {
  args: {
    netlify: { ...netlify, sites: () => new Promise(() => undefined) },
    editing: {
      id: "c0ffee00-1111-4222-8333-444455556666",
      name: "Rosa's Bakery on Netlify",
      siteId: "3d3f0a5e-1111-4222-8333-444455556666",
      signedIn: true,
    },
  },
  play: async () => {
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS));
    await waitFor(() => screen.getByText(t("publish.netlify.loadingSites")));
  },
};

/** Cancel Sign-In failed (#3138): still waiting for the browser, with what to do. */
export const SignInNotCancelled: Story = {
  args: {
    netlify: {
      ...netlify,
      signIn: () => new Promise(() => undefined),
      cancelSignIn: async () => Promise.reject(new Error("Not reached")),
    },
  },
  play: async () => {
    const press = async (name: string) =>
      userEvent.click(await screen.findByRole("button", { name }));
    await press(t("publish.netlify.signIn"));
    await press(t("publish.netlify.cancelSignIn"));
    await screen.findByText(/couldn't cancel the sign-in/);
  },
};

/** A new site Netlify didn't answer for (#3138): it may be in the list. */
export const NewSiteTimedOut: Story = {
  args: {
    ...Editing.args,
    refused: { message: t("publish.netlify.createTimedOut") },
  },
};

/**
 * A new site saved, which Netlify doesn't answer for, so the sites are read again: `second` is that
 * read's answer.
 */
function TimingOut({
  second,
  ...props
}: ComponentProps<typeof NetlifyDestinationForm> & {
  readonly second: NetlifyDestinationApi["sites"];
}) {
  const [refused, setRefused] = useState<{ readonly message: string }>();
  const [timing] = useState<NetlifyDestinationApi>(() => {
    let reads = 0;
    return {
      ...netlify,
      sites: (account) => {
        reads += 1;
        return reads === 1 ? netlify.sites(account) : second(account);
      },
    };
  });
  return (
    <NetlifyDestinationForm
      {...props}
      netlify={timing}
      refused={refused}
      unsureSites={refused === undefined ? 0 : 1}
      onSave={() => setRefused({ message: t("publish.netlify.createTimedOut") })}
    />
  );
}

/** Chooses a new site and saves it. */
const saveNewSite = async () => {
  await userEvent.selectOptions(
    await screen.findByLabelText(t("publish.netlify.site")),
    t("publish.netlify.site.new"),
  );
  await userEvent.click(screen.getByRole("button", { name: t("publish.netlify.confirm") }));
};

/** The sites being read again after that (#3138): the picker stays, and Save waits for them. */
export const NewSiteReadingAgain: Story = {
  tags: ["short-window"],
  args: { ...Editing.args },
  render: (args) => <TimingOut {...args} second={() => new Promise(() => undefined)} />,
  play: async () => {
    await saveNewSite();
    await waitFor(() => screen.getByText(t("publish.netlify.loadingSites")));
    screen.getByText(t("publish.netlify.loadingSites")).scrollIntoView();
  },
};

/** They can't be read (#3138): the picker stays, and Try Again reads them again. */
export const NewSiteSitesUnread: Story = {
  tags: ["short-window"],
  args: { ...Editing.args },
  render: (args) => (
    <TimingOut {...args} second={async () => ({ status: "failed", reason: "timeout" })} />
  ),
  play: async () => {
    await saveNewSite();
    // The form brings it into view itself.
    await screen.findByRole("button", { name: t("publish.netlify.sites.tryAgain") });
  },
};
