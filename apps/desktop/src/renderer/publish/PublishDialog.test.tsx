// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LOADING_DELAY_MS, TooltipProvider } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { PUBLISH_DESTINATIONS_MAX, type PublishDestination } from "@webforge/model";
import { describedText } from "@webforge/test-utils";
import { type ComponentProps, type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ListedDestination, SaveDestinationResult } from "../../shared/ipc/publish.js";
import { HelpProvider } from "../help/index.js";
import {
  fakeNetlifySaves,
  fakePublish,
  HOST_KEY,
  MADE,
  SESSION,
} from "./destinations.test-helper.js";
import { type NetlifyPublishApi, PublishDialog, type PublishDialogApi } from "./PublishDialog.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const live: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "file-transfer",
  settings: {
    protocol: "sftp",
    host: "sftp.rosasbakery.co.uk",
    user: "rosa",
    folder: "/public_html",
    url: "https://www.rosasbakery.co.uk/",
    signIn: "password",
  },
};
const old: PublishDestination = {
  id: "0b9a8f6e-3c2d-4e1f-8a7b-6c5d4e3f2a10",
  name: "Old host",
  kind: "file-transfer",
  settings: { protocol: "ftps", host: "ftp.old.example", user: "rosa", folder: "/" },
};

const SITE = {
  id: "3d3f0a5e-1111-4222-8333-444455556666",
  name: "rosas-bakery",
  url: "https://rosas-bakery.netlify.app",
};

/** Netlify's side: one site, and signing in, with the shared saves; each call a spy. */
function fakeNetlify() {
  return {
    ...fakeNetlifySaves(),
    canSignIn: false,
    signIn: vi.fn<NetlifyPublishApi["signIn"]>(async () => ({
      status: "failed",
      reason: "not-set-up",
    })),
    cancelSignIn: vi.fn(async () => undefined),
    forgetSignIn: vi.fn(),
    signInWithToken: vi.fn<NetlifyPublishApi["signInWithToken"]>(async () => ({
      status: "signed-in",
      handle: "8d2c1f0e-1111-4222-8333-444455556666",
    })),
    sites: vi.fn<NetlifyPublishApi["sites"]>(async () => ({ status: "listed", sites: [SITE] })),
    checkAccess: vi.fn<NetlifyPublishApi["checkAccess"]>(async () => ({
      status: "checked",
      protected: false,
    })),
  };
}

/** A web host's form, from Add Destination's menu. */
async function addWebHost(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Add Destination" }));
  await user.click(await screen.findByRole("menuitem", { name: "Web Host with a Control Panel…" }));
}

/** The dialog, with Help where `help` opens it. */
function setUp(
  listed: ListedDestination[] = [],
  publish: PublishDialogApi = fakePublish(listed),
  webAddress?: string,
  help?: ComponentProps<typeof HelpProvider>["open"],
  unpublished?: ComponentProps<typeof PublishDialog>["unpublished"],
  leftOut?: ComponentProps<typeof PublishDialog>["leftOut"],
) {
  const notify = vi.fn();
  const onSaved = vi.fn();
  const onPublish = vi.fn();
  const dialog = (
    <PublishDialog
      open
      unpublished={unpublished}
      leftOut={leftOut}
      publish={publish}
      sessionId={() => SESSION}
      notify={notify}
      notifyClosed={vi.fn()}
      webAddress={() => webAddress}
      netlify={fakeNetlify()}
      onSaved={onSaved}
      onListed={vi.fn()}
      onPublish={onPublish}
      onClose={vi.fn()}
    />
  );
  const withHelp = (children: ReactNode) =>
    help === undefined ? (
      children
    ) : (
      <HelpProvider open={help}>
        <TooltipProvider>{children}</TooltipProvider>
      </HelpProvider>
    );
  render(withHelp(dialog));
  const user = userEvent.setup({ delay: null });
  return { publish, notify, onSaved, onPublish, user };
}

describe("the Publish dialog's destinations (4.4a, F-PB-1)", () => {
  it("starts its focus past the line of what isn't published, so Enter doesn't press Show (#1512)", async () => {
    const show = vi.fn();
    setUp(
      [live].map((destination) => ({ destination, signIn: "saved", trust: {} })),
      undefined,
      undefined,
      undefined,
      {
        count: 2,
        show,
      },
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "2 sections and elements aren't published, so they won't be on your website.",
      ),
    ).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Show" })).toBeTruthy();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.textContent).not.toBe("Show");
  });

  it("starts its focus past the line of what's left out too (#2937)", async () => {
    setUp([], undefined, undefined, undefined, undefined, {
      count: 2,
      checking: true,
      unchecked: false,
      show: vi.fn(),
    });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("2 items will be left out of your website.")).toBeTruthy();
    // What's known so far, and that there may be more.
    expect(await within(dialog).findByText("Checking what can be shown…")).toBeTruthy();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.textContent).not.toBe("Show in Site Check");
  });

  it("says what's left out couldn't be checked, over the count known so far (#3138)", async () => {
    setUp([], undefined, undefined, undefined, undefined, {
      count: 2,
      checking: false,
      unchecked: true,
      show: vi.fn(),
    });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("2 items will be left out of your website.")).toBeTruthy();
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "Webforge couldn't finish checking what will be left out of your website. Close Publish and open it again to check.",
    );
  });

  it("lists each destination by name, where it is, and whether its password is here", async () => {
    setUp([
      { destination: live, signIn: "saved", trust: { hostKey: HOST_KEY } },
      { destination: old, signIn: "changed", trust: {} },
    ]);

    const rows = await screen.findAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("sftp.rosasbakery.co.uk · /public_html"),
      expect.stringContaining("Its host changed since the password was saved here"),
    ]);
    // A destination whose password isn't saved for it can't be tested until it's typed again.
    const second = within(rows[1] as HTMLElement);
    expect(
      second
        .getByRole("button", { name: "Test the connection to “Old host”" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("publishes to a destination as its first action, once its password is here (4.5)", async () => {
    const { onPublish, user } = setUp([
      { destination: live, signIn: "saved", trust: { hostKey: HOST_KEY } },
      { destination: old, signIn: "changed", trust: {} },
    ]);

    const rows = await screen.findAllByRole("listitem");
    const first = within(rows[0] as HTMLElement);
    const second = within(rows[1] as HTMLElement);
    expect(first.getAllByRole("button")[0]?.getAttribute("aria-label")).toBe("Publish to “Live”");
    expect(
      second.getByRole("button", { name: "Publish to “Old host”" }).getAttribute("aria-disabled"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "Publish to “Live”" }));
    expect(onPublish).toHaveBeenCalledWith(live);
  });

  it("has one primary, the destination last published to, and Enter as it opens publishes there (#1744)", async () => {
    const { onPublish, user } = setUp([
      { destination: live, signIn: "saved", trust: { hostKey: HOST_KEY } },
      { destination: old, signIn: "saved", trust: {}, lastPublished: true },
    ]);
    const publishLive = await screen.findByRole("button", { name: "Publish to “Live”" });
    const publishOld = screen.getByRole("button", { name: "Publish to “Old host”" });

    expect(publishOld.hasAttribute("data-publish-primary")).toBe(true);
    expect(publishLive.hasAttribute("data-publish-primary")).toBe(false);
    expect(publishLive.className).toContain("bg-secondary");
    expect(publishOld.className).toContain("bg-primary");
    await waitFor(() => expect(document.activeElement).toBe(publishOld));
    await user.keyboard("{Enter}");
    expect(onPublish).toHaveBeenCalledWith(old);
  });

  it("gives the first destination the primary until one is published to (#1744)", async () => {
    setUp([
      { destination: live, signIn: "saved", trust: {} },
      { destination: old, signIn: "saved", trust: {} },
    ]);
    await screen.findAllByRole("listitem");
    const primaries = document.querySelectorAll("[data-publish-primary]");

    expect([...primaries].map((button) => button.getAttribute("aria-label"))).toEqual([
      "Publish to “Live”",
    ]);
  });

  it("gives the first destination that can be published to the primary, past one that needs its password (#1744)", async () => {
    const { onPublish, user } = setUp([
      { destination: live, signIn: "changed", trust: {} },
      { destination: old, signIn: "saved", trust: {} },
    ]);
    const publishOld = await screen.findByRole("button", { name: "Publish to “Old host”" });

    expect(
      [...document.querySelectorAll("[data-publish-primary]")].map((button) =>
        button.getAttribute("aria-label"),
      ),
    ).toEqual(["Publish to “Old host”"]);
    await waitFor(() => expect(document.activeElement).toBe(publishOld));
    await user.keyboard("{Enter}");
    expect(onPublish).toHaveBeenCalledWith(old);
  });

  it("keeps the primary on the destination last published to while it needs its password (#1744)", async () => {
    setUp([
      { destination: live, signIn: "saved", trust: { hostKey: HOST_KEY } },
      { destination: old, signIn: "changed", trust: {}, lastPublished: true },
    ]);
    const publishOld = await screen.findByRole("button", { name: "Publish to “Old host”" });
    const publishLive = screen.getByRole("button", { name: "Publish to “Live”" });

    expect(publishOld.hasAttribute("data-publish-primary")).toBe(true);
    expect(publishOld.getAttribute("aria-disabled")).toBe("true");
    expect(publishLive.hasAttribute("data-publish-primary")).toBe(false);
    expect(publishLive.className).toContain("bg-secondary");
  });

  it("says the destinations can't be read in a status already there, so it's read out (#2009)", async () => {
    const publish = fakePublish([]);
    const read = Promise.withResolvers<never>();
    publish.destinations.mockReturnValue(read.promise);
    setUp([], publish);
    const waiting = screen.getAllByRole("status");
    read.reject(new Error("No answer"));
    expect(waiting).toContain(await screen.findByText(t("publish.destinations.unreadable")));
  });

  it("says it's reading the destinations once that has taken a second (#2009)", async () => {
    const publish = fakePublish([]);
    publish.destinations.mockReturnValue(new Promise(() => undefined));
    vi.useFakeTimers();
    setUp([], publish);
    expect(screen.queryByText("Reading the destinations…")).toBeNull();
    await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByText("Reading the destinations…")).toBeTruthy();
  });

  it("asks where the website is hosted when there are none yet, the usual answer chosen, with Close and Next (#1014, #1750)", async () => {
    setUp();
    // After the list has been read.
    expect(
      await screen.findByRole("group", { name: "Where is your website hosted?" }),
    ).toBeTruthy();
    // Focused, the dialog having opened before the list was read. The card takes the focus in an
    // effect, a task after the heading is drawn: on a busy computer the heading can be found
    // before then (#1120).
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("radio", { name: "A web host with a control panel" }),
      ),
    );
    // The usual answer is chosen from the start, with no label saying so (#1750, UR-10).
    expect(screen.getByRole("radio", { name: "A web host with a control panel" })).toHaveProperty(
      "checked",
      true,
    );
    expect(screen.queryByText(/recommended/i)).toBeNull();
    // Netlify, and Help only where it can open.
    expect(screen.getByRole("radio", { name: "Netlify" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "I don't have a host yet" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Add Destination/ })).toBeNull();
    // Close, and the corner's ×.
    expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(2);
  });

  it("opens Help on choosing a host from its card, with Next (#1014, #1750)", async () => {
    const open = vi.fn();
    const { user } = setUp([], undefined, undefined, open);
    await user.click(await screen.findByRole("radio", { name: "I don't have a host yet" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(open).toHaveBeenCalledWith({ page: "publish", anchor: "choosing-a-web-host" });
  });

  it("goes on with the chosen card on Enter, and comes Back to it still chosen (#1750, #1456)", async () => {
    const { user } = setUp();
    const host = await screen.findByRole("radio", { name: "A web host with a control panel" });
    await waitFor(() => expect(document.activeElement).toBe(host));
    // Enter from the first focus, with no click.
    await user.keyboard("{Enter}");
    const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.click(form.getByRole("button", { name: "Back" }));

    const again = await screen.findByRole("radio", { name: "A web host with a control panel" });
    await waitFor(() => expect(document.activeElement).toBe(again));
    expect(again).toHaveProperty("checked", true);
  });

  it("says the destinations couldn't be read, with neither the cards nor Add (#1014)", async () => {
    for (const read of [
      async () => ({ status: "failed", reason: "no-keychain" }) as const,
      async () => {
        throw new Error("gone");
      },
    ]) {
      const publish = fakePublish([]);
      publish.destinations.mockImplementationOnce(read);
      const { notify } = setUp([], publish);
      expect(
        await screen.findByText(
          "The destinations couldn't be read. Close Publish and open it again.",
        ),
      ).toBeTruthy();
      expect(notify).toHaveBeenCalledOnce();
      // A site with destinations isn't asked for its first one behind the error.
      expect(screen.queryByRole("group", { name: "Where is your website hosted?" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Add Destination/ })).toBeNull();
      cleanup();
    }
  });

  it("adds a destination with 4.3's form, and tells the window it was saved", async () => {
    const { user, publish, onSaved } = setUp();
    await user.click(await screen.findByRole("button", { name: "Next" }));

    const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.type(form.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await user.type(form.getByLabelText("User name", { exact: true }), "rosa");
    await user.type(form.getByLabelText("Password", { exact: true }), "test-only-password");
    await user.click(form.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(publish.saveDestination).toHaveBeenCalledWith(
      SESSION,
      {
        name: "ftp.rosasbakery.co.uk",
        settings: expect.objectContaining({ protocol: "ftps", host: "ftp.rosasbakery.co.uk" }),
      },
      { password: "test-only-password" },
      {},
    );
    // The list is read again, with the new one in it.
    expect(await screen.findByText("ftp.rosasbakery.co.uk", { selector: "p" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Publish to Your Web Host" })).toBeNull();
  });

  it("starts each Add afresh: nothing typed or trusted in the last one stays", async () => {
    const { user } = setUp();
    await user.click(await screen.findByRole("button", { name: "Next" }));
    let form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.type(form.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await user.click(form.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Publish to Your Web Host" })).toBeNull(),
    );

    await user.click(screen.getByRole("button", { name: "Next" }));
    form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    expect((form.getByLabelText("Host", { exact: true }) as HTMLInputElement).value).toBe("");
  });

  it("starts a new destination at the site's web address, and an edited one at its own (#1014)", async () => {
    const { user } = setUp(
      [{ destination: old, signIn: "saved", trust: {} }],
      undefined,
      "https://www.rosasbakery.co.uk",
    );
    await addWebHost(user);
    const added = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    // Folded under More Options (#1172).
    await user.click(added.getByRole("button", { name: "More Options" }));
    expect(
      (added.getByLabelText("Web address (optional)", { exact: true }) as HTMLInputElement).value,
    ).toBe("https://www.rosasbakery.co.uk");
    // Nothing changed: Back goes at once.
    await user.click(added.getByRole("button", { name: "Back" }));

    await user.click(await screen.findByRole("button", { name: "Edit “Old host”…" }));
    const edited = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.click(edited.getByRole("button", { name: "More Options" }));
    // It has none of its own: the site's isn't put in its place.
    expect(
      (edited.getByLabelText("Web address (optional)", { exact: true }) as HTMLInputElement).value,
    ).toBe("");
  });

  it("edits a destination, keeping its saved password when none is typed", async () => {
    const { user, publish } = setUp([
      { destination: live, signIn: "saved", trust: { hostKey: HOST_KEY } },
    ]);
    await user.click(await screen.findByRole("button", { name: "Edit “Live”…" }));

    const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.click(form.getByRole("button", { name: "More Options" }));
    expect(
      (form.getByLabelText("Name (optional)", { exact: true }) as HTMLInputElement).value,
    ).toBe("Live");
    expect(
      (form.getByLabelText("Password (optional)", { exact: true }) as HTMLInputElement).value,
    ).toBe("");
    await user.click(form.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(publish.saveDestination).toHaveBeenCalledWith(
        SESSION,
        { id: live.id, name: "Live", settings: live.kind === "file-transfer" ? live.settings : {} },
        { keep: true },
        { hostKey: HOST_KEY },
      ),
    );
  });

  it("tests a saved destination with its saved password, in main", async () => {
    const { user, publish } = setUp([
      { destination: live, signIn: "saved", trust: { hostKey: HOST_KEY } },
    ]);
    await user.click(await screen.findByRole("button", { name: "Test the connection to “Live”" }));

    expect(await screen.findByText(/Connected/)).toBeTruthy();
    expect(publish.testSavedDestination).toHaveBeenCalledWith(
      SESSION,
      live.id,
      live.kind === "file-transfer" ? live.settings : undefined,
      { hostKey: HOST_KEY },
    );
  });

  it("removes a destination once the person confirms", async () => {
    const { user, publish } = setUp([{ destination: old, signIn: "saved", trust: {} }]);
    await user.click(await screen.findByRole("button", { name: "Remove “Old host”…" }));

    const question = within(await screen.findByRole("alertdialog", { name: "Remove “Old host”?" }));
    await user.click(question.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(publish.removeDestination).toHaveBeenCalledWith(SESSION, old.id));
    expect(
      await screen.findByRole("group", { name: "Where is your website hosted?" }),
    ).toBeTruthy();
  });

  it("adds one destination for a double-click on Save, or Enter pressed twice (#2522)", async () => {
    for (const press of ["double-click", "Enter twice"] as const) {
      const publish = fakePublish([]);
      const saving = Promise.withResolvers<SaveDestinationResult>();
      publish.saveDestination.mockReturnValueOnce(saving.promise);
      const { user } = setUp([], publish);
      await user.click(await screen.findByRole("button", { name: "Next" }));
      const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
      await user.type(form.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
      await user.type(form.getByLabelText("User name", { exact: true }), "rosa");
      await user.type(form.getByLabelText("Password", { exact: true }), "test-only-password");
      if (press === "double-click") await user.dblClick(form.getByRole("button", { name: "Save" }));
      else await user.type(form.getByLabelText("Host", { exact: true }), "{Enter}{Enter}");

      expect(publish.saveDestination).toHaveBeenCalledOnce();
      saving.resolve({ status: "failed", reason: "unknown" });
      // Answered, refused: Save sends again.
      await form.findByRole("alert");
      await user.click(form.getByRole("button", { name: "Save" }));
      expect(publish.saveDestination).toHaveBeenCalledTimes(2);
      cleanup();
    }
  });

  it("says why a Save was refused in the form, by its buttons, until a value changes (#1737)", async () => {
    const publish = fakePublish([]);
    publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
    const { user, notify } = setUp([], publish);
    await user.click(await screen.findByRole("button", { name: "Next" }));
    const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.type(form.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await user.type(form.getByLabelText("User name", { exact: true }), "rosa");
    await user.type(form.getByLabelText("Password", { exact: true }), "test-only-password");
    await user.click(form.getByRole("button", { name: "Save" }));

    // In the form, beside Back and Save, where the person is looking: no notice elsewhere.
    const refused = await form.findByRole("alert");
    expect(refused.textContent).toBe(
      "This computer can't keep passwords safely, so Webforge can't save one. Unlock your system's keyring (on Linux, GNOME Keyring or KWallet), then try again.",
    );
    expect(refused.parentElement?.contains(form.getByRole("button", { name: "Save" }))).toBe(true);
    expect(notify).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Publish to Your Web Host" })).toBeTruthy();
    // A change to a value takes it away: it was about those values.
    await user.type(form.getByLabelText("User name", { exact: true }), "s");
    expect(form.queryByRole("alert")).toBeNull();
  });
});

describe("a destination's form as a step of Publish (#1456)", () => {
  /** Publish, closed by its own onClose as the app closes it. */
  function Closable({
    listed,
    onClose,
  }: {
    readonly listed: ListedDestination[];
    readonly onClose: () => void;
  }) {
    const [open, setOpen] = useState(true);
    return (
      <PublishDialog
        open={open}
        publish={fakePublish(listed)}
        netlify={fakeNetlify()}
        sessionId={() => SESSION}
        notify={vi.fn()}
        notifyClosed={vi.fn()}
        onSaved={vi.fn()}
        onListed={vi.fn()}
        onPublish={vi.fn()}
        onClose={() => {
          setOpen(false);
          onClose();
        }}
      />
    );
  }
  const setUpClosable = (
    listed: ListedDestination[] = [{ destination: old, signIn: "saved", trust: {} }],
  ) => {
    const onClose = vi.fn();
    render(<Closable listed={listed} onClose={onClose} />);
    return { onClose, user: userEvent.setup({ delay: null }) };
  };
  const question = () => screen.queryByRole("alertdialog", { name: "Discard your changes?" });

  it("draws the form in Publish's place, one dialog named by the form, with Back and no Cancel", async () => {
    const { user } = setUpClosable();
    await addWebHost(user);

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const form = within(screen.getByRole("dialog", { name: "Publish to Your Web Host" }));
    expect(form.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(form.getByRole("button", { name: "Back" })).toBeTruthy();
    // Its first field has the focus, under its title.
    expect(document.activeElement).toBe(form.getByLabelText("Host", { exact: true }));
  });

  it("goes back to the list with Back, asking first with a change, Publish still open", async () => {
    const { user, onClose } = setUpClosable();
    await addWebHost(user);
    await user.type(screen.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(question()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));
    expect(screen.getByRole("dialog", { name: "Publish to Your Web Host" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(await screen.findByRole("dialog", { name: "Publish" })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    // The focus is back on what opened the form; Esc on the list closes Publish without asking.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add Destination" })),
    );
    await user.keyboard("{Escape}");
    expect(question()).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("puts the focus back on the row's Edit after Back", async () => {
    const { user } = setUpClosable();
    await user.click(await screen.findByRole("button", { name: "Edit “Old host”…" }));

    await user.click(screen.getByRole("button", { name: "Back" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit “Old host”…" })),
    );
  });

  it("asks before Esc closes Publish from the form, and opens on the list again", async () => {
    const { user, onClose } = setUpClosable();
    await addWebHost(user);
    await user.type(screen.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");

    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts the focus on the new destination's Edit after a Save, from the first-run card too", async () => {
    const { user } = setUpClosable([]);
    await user.click(await screen.findByRole("button", { name: "Next" }));
    await user.type(screen.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await user.type(screen.getByLabelText("User name", { exact: true }), "rosa");
    await user.type(screen.getByLabelText("Password", { exact: true }), "test-only-password");
    await user.click(screen.getByRole("button", { name: "Save" }));

    // The cards give way to the list read again, and the focus waits for its row.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Edit “ftp.rosasbakery.co.uk”…" }),
      ),
    );
  });

  it("opens on the list again after Esc closed it from the form", async () => {
    const onClose = vi.fn();
    const publish = fakePublish([{ destination: old, signIn: "saved", trust: {} }]);
    const props = {
      publish,
      sessionId: () => SESSION,
      netlify: fakeNetlify(),
      notify: vi.fn(),
      notifyClosed: vi.fn(),
      onSaved: vi.fn(),
      onListed: vi.fn(),
      onPublish: vi.fn(),
      onClose,
    };
    const { rerender } = render(<PublishDialog open {...props} />);
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Edit “Old host”…" }));
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<PublishDialog open={false} {...props} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    rerender(<PublishDialog open {...props} />);

    expect(await screen.findByRole("dialog", { name: "Publish" })).toBeTruthy();
    expect(screen.queryByLabelText("Host", { exact: true })).toBeNull();
  });

  it("gives up the focus's return when the list can't be read, a later read moving nothing (#2474)", async () => {
    const publish = fakePublish([{ destination: old, signIn: "saved", trust: {} }]);
    const late = Promise.withResolvers<Awaited<ReturnType<PublishDialogApi["saveDestination"]>>>();
    publish.saveDestination.mockReturnValueOnce(late.promise);
    const { user } = setUp([], publish);
    // A Save left under way: Back, then a new destination saved, the read after it failing.
    await user.click(await screen.findByRole("button", { name: "Edit “Old host”…" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await addWebHost(user);
    await user.type(screen.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await user.type(screen.getByLabelText("User name", { exact: true }), "rosa");
    await user.type(screen.getByLabelText("Password", { exact: true }), "test-only-password");
    publish.destinations.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByLabelText("Host", { exact: true })).toBeNull());

    // The left Save answers: the list is read again, and shows the new row.
    late.resolve({ status: "saved", destination: old });
    const row = await screen.findByRole("button", { name: "Edit “ftp.rosasbakery.co.uk”…" });
    await act(() => new Promise((done) => setTimeout(done, 10)));
    expect(document.activeElement).not.toBe(row);
  });

  it("keeps no refusal from the last time it was open in a new form (#2474)", async () => {
    const onClose = vi.fn();
    const publish = fakePublish([{ destination: old, signIn: "saved", trust: {} }]);
    publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
    const props = {
      publish,
      sessionId: () => SESSION,
      netlify: fakeNetlify(),
      notify: vi.fn(),
      notifyClosed: vi.fn(),
      onSaved: vi.fn(),
      onListed: vi.fn(),
      onPublish: vi.fn(),
      onClose,
    };
    const { rerender } = render(<PublishDialog open {...props} />);
    const user = userEvent.setup({ delay: null });
    await user.click(await screen.findByRole("button", { name: "Edit “Old host”…" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<PublishDialog open={false} {...props} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    rerender(<PublishDialog open {...props} />);
    await addWebHost(user);
    expect(await screen.findByLabelText("Host", { exact: true })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reads its destinations once as it opens, not again when drawn with new calls (#2010)", async () => {
    const publish = fakePublish([{ destination: old, signIn: "saved", trust: {} }]);
    const props = {
      publish,
      netlify: fakeNetlify(),
      sessionId: () => SESSION,
      onPublish: vi.fn(),
      onClose: vi.fn(),
    };
    const { rerender } = render(
      <PublishDialog
        open
        {...props}
        notify={vi.fn()}
        notifyClosed={vi.fn()}
        onSaved={vi.fn()}
        onListed={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "Edit “Old host”…" });
    expect(publish.destinations).toHaveBeenCalledOnce();

    // The window draws it again with new functions each time: the list isn't read again.
    rerender(
      <PublishDialog
        open
        {...props}
        notify={vi.fn()}
        notifyClosed={vi.fn()}
        onSaved={vi.fn()}
        onListed={vi.fn()}
      />,
    );
    rerender(
      <PublishDialog
        open
        {...props}
        notify={vi.fn()}
        notifyClosed={vi.fn()}
        onSaved={vi.fn()}
        onListed={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "Edit “Old host”…" });
    expect(publish.destinations).toHaveBeenCalledOnce();
  });
});

describe("the Publish dialog's Netlify destinations (4.4b)", () => {
  const netlifyDestination: PublishDestination = {
    id: "c0ffee00-1111-4222-8333-444455556666",
    name: "On Netlify",
    kind: "netlify",
    siteId: SITE.id,
    url: SITE.url,
  };

  function setUpNetlify(listed: ListedDestination[], netlify = fakeNetlify()) {
    const onSaved = vi.fn();
    const onPublish = vi.fn();
    render(
      <PublishDialog
        open
        publish={fakePublish(listed)}
        netlify={netlify}
        sessionId={() => SESSION}
        notify={vi.fn()}
        notifyClosed={vi.fn()}
        onSaved={onSaved}
        onListed={vi.fn()}
        onPublish={onPublish}
        onClose={vi.fn()}
      />,
    );
    return { netlify, onSaved, onPublish, user: userEvent.setup({ delay: null }) };
  }

  /** Adds the first destination, on Netlify, for a new site: signs in and presses Save. */
  async function addNetlify(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("radio", { name: "Netlify" }));
    await user.click(screen.getByRole("button", { name: "Next" }));

    const dialog = await screen.findByRole("dialog", { name: "Add a Netlify Destination" });
    await user.type(within(dialog).getByLabelText("Personal access token"), "nfp_token");
    await user.click(within(dialog).getByRole("button", { name: "Connect" }));
    await user.selectOptions(await within(dialog).findByLabelText("Netlify site"), "new");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    return dialog;
  }

  it("adds one from the Netlify card, making a new site Netlify names", async () => {
    const { netlify, onSaved, user } = setUpNetlify([]);
    await addNetlify(user);

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(netlify.createSite).toHaveBeenCalledWith(
      { handle: "8d2c1f0e-1111-4222-8333-444455556666" },
      undefined,
    );
    // Unnamed, as its site was: listed by the name Netlify gave the site.
    expect(netlify.save).toHaveBeenCalledWith(
      {
        name: "brave-otter-1a2b",
        site: {
          id: "9e8d7c6b-1111-4222-8333-444455556666",
          name: "brave-otter-1a2b",
          url: "https://brave-otter-1a2b.netlify.app",
        },
      },
      { handle: "8d2c1f0e-1111-4222-8333-444455556666" },
    );
  });

  it("makes no second site from a form opened while the first was being made (#3138)", async () => {
    const creating = Promise.withResolvers<Awaited<ReturnType<NetlifyPublishApi["createSite"]>>>();
    const netlify = fakeNetlify();
    netlify.createSite.mockReturnValueOnce(creating.promise);
    const { user } = setUpNetlify([], netlify);
    const dialog = await addNetlify(user);
    await user.click(within(dialog).getByRole("button", { name: "Back" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    // Opened again, its sites read, and only then does Netlify give up on the first.
    await user.click(await screen.findByRole("radio", { name: "Netlify" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.type(await screen.findByLabelText("Personal access token"), "nfp_token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await user.selectOptions(await screen.findByLabelText("Netlify site"), "new");
    expect(netlify.sites).toHaveBeenCalledTimes(2);
    const reading = Promise.withResolvers<Awaited<ReturnType<NetlifyPublishApi["sites"]>>>();
    netlify.sites.mockReturnValueOnce(reading.promise);
    await act(async () => creating.resolve({ status: "failed", reason: "timeout" }));
    await waitFor(() => expect(netlify.sites).toHaveBeenCalledTimes(3));

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(netlify.createSite).toHaveBeenCalledOnce();
    // It was made: it's in the list now, to choose.
    await act(async () => reading.resolve({ status: "listed", sites: [SITE, MADE] }));
    await user.selectOptions(screen.getByLabelText("Netlify site"), MADE.id);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(netlify.save).toHaveBeenCalledOnce());
    expect(netlify.createSite).toHaveBeenCalledOnce();
  });

  it("uses the site a refused Save made, signed in again in a new form after Back (#2523)", async () => {
    const netlify = fakeNetlify();
    const handles = ["first-handle", "second-handle"] as const;
    for (const handle of handles) {
      netlify.signInWithToken.mockResolvedValueOnce({ status: "signed-in", handle });
    }
    netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    // The account lists the site once it's made, as Netlify does.
    netlify.sites.mockImplementation(async () => ({
      status: "listed",
      sites: netlify.createSite.mock.calls.length === 0 ? [SITE] : [SITE, MADE],
    }));
    const { onSaved, user } = setUpNetlify([], netlify);

    const dialog = await addNetlify(user);
    await within(dialog).findByText(t("publish.destinations.failed.unknown"));
    await user.click(within(dialog).getByRole("button", { name: "Back" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    // Its sign-in isn't kept past its form.
    await waitFor(() => expect(netlify.forgetSignIn).toHaveBeenCalledWith(handles[0]));

    await addNetlify(user);
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(netlify.createSite).toHaveBeenCalledOnce();
    expect(netlify.save).toHaveBeenLastCalledWith(
      { name: MADE.name, site: MADE },
      { handle: handles[1] },
    );
  });

  it("adds another from Add Destination's menu, by the same plain names (#1014)", async () => {
    const { user } = setUpNetlify([{ destination: old, signIn: "saved", trust: {} }]);
    // It opens a menu, not a dialog: no "…" (#1445).
    await user.click(await screen.findByRole("button", { name: "Add Destination" }));
    // Found once the menu has drawn: on a busy machine that's after the click returns.
    expect(await screen.findByRole("menuitem", { name: "Netlify…" })).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "Web Host with a Control Panel…" }));
    expect(await screen.findByRole("dialog", { name: "Publish to Your Web Host" })).toBeTruthy();
  });

  it("holds Add Destination's menu closed at the limit, saying why (#1451)", async () => {
    const full = Array.from({ length: PUBLISH_DESTINATIONS_MAX }, (_, index) => ({
      destination: { ...old, id: `0b9a8f6e-3c2d-4e1f-8a7b-${String(index).padStart(12, "0")}` },
      signIn: "saved" as const,
      trust: {},
    }));
    const { user } = setUpNetlify(full);
    const add = await screen.findByRole("button", { name: "Add Destination" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(add.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      `${PUBLISH_DESTINATIONS_MAX} destinations already: remove one to add another.`,
    );
    // Radix opens a menu on pointer down, and from the keyboard: neither opens it.
    await user.click(add);
    add.focus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("says Add Destination is off for the moment the destinations are read (#2023)", async () => {
    const publish = fakePublish([]);
    let read: () => void = () => undefined;
    publish.destinations.mockImplementation(
      () =>
        new Promise((done) => {
          read = () =>
            done({
              status: "listed",
              destinations: [{ destination: old, signIn: "saved", trust: {} }],
            });
        }),
    );
    render(
      <PublishDialog
        open
        publish={publish}
        netlify={fakeNetlify()}
        sessionId={() => SESSION}
        notify={vi.fn()}
        notifyClosed={vi.fn()}
        onSaved={vi.fn()}
        onListed={vi.fn()}
        onPublish={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const add = await screen.findByRole("button", { name: "Add Destination" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add)).toBe("Still reading the destinations: wait a moment.");
    await act(async () => read());
    await waitFor(() => expect(add.getAttribute("aria-disabled")).toBe("false"));
  });

  it("lists one by its site, publishes and tests it, and can't before it has its site", async () => {
    const { netlify, onPublish, user } = setUpNetlify([
      { destination: netlifyDestination, signIn: "saved", trust: {} },
      {
        destination: {
          id: "d00d0000-1111-4222-8333-444455556666",
          name: "Siteless",
          kind: "netlify",
        },
        signIn: "saved",
        trust: {},
      },
    ]);
    const rows = await screen.findAllByRole("listitem");
    const first = within(rows[0] as HTMLElement);
    const second = within(rows[1] as HTMLElement);
    expect(first.getByText("Netlify: https://rosas-bakery.netlify.app")).toBeTruthy();

    await user.click(first.getByRole("button", { name: "Test the connection to “On Netlify”" }));
    expect(netlify.testSaved).toHaveBeenCalledWith(netlifyDestination.id);
    expect(await first.findByText("Connected. Webforge can publish your site here.")).toBeTruthy();
    await user.click(first.getByRole("button", { name: "Publish to “On Netlify”" }));
    expect(onPublish).toHaveBeenCalledWith(netlifyDestination);

    expect(
      second.getByRole("button", { name: "Publish to “Siteless”" }).getAttribute("aria-disabled"),
    ).toBe("true");
  });
});
