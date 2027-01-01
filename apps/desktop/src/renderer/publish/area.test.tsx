// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "@webforge/editor-ui";
import { type OwnDrawingsByKey, ownDrawingKey, type SiteDoc } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { ignoreKey } from "@webforge/site-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { PublishResult } from "../../shared/ipc/publish.js";
import type { WindowContext } from "../editor/areas.js";
import { createPublishRequests } from "../editor/publish-requests.js";
import {
  type MeasuredSite,
  OnNetlify,
  OwnDrawings,
  PageSizes,
  PublishedYear,
  Publishing,
  SiteCheckIgnored,
  SiteCheckToFix,
  TrustedCode,
} from "../editor/window-services.js";
import { setFailureLog } from "../log.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { ownDrawingsForTest, registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { servicesForTest } from "../testing/services.js";
import { publishArea } from "./area.js";
import { LIVE, publishable } from "./destinations.test-helper.js";

afterEach(cleanup);

/** A destination this computer has the password for. */
const rosas = {
  destination: {
    id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
    name: "Rosa's Bakery",
    kind: "file-transfer" as const,
    settings: {
      protocol: "sftp" as const,
      host: "sftp.rosasbakery.co.uk",
      user: "rosa",
      folder: "/public_html",
      url: "https://www.rosasbakery.co.uk",
      signIn: "password" as const,
    },
  },
  signIn: "saved" as const,
  trust: {},
};

function setUp({
  published = LIVE,
  address = true,
  leftOut = false,
  faulty = false,
}: {
  readonly published?: PublishResult;
  readonly address?: boolean;
  /** A heading on the home page set to Don't Publish, in the site and its saved version (#1512). */
  readonly leftOut?: boolean;
  /** One of the site's own sections on the Not found page, which main draws with a fault (#2937). */
  readonly faulty?: boolean;
} = {}) {
  const registries = registriesForTest();
  const windowDialogs = createWindowDialogs();
  const site = publishable();
  if (!address) delete site.settings.address.url;
  if (leftOut) {
    site.pages[site.homePageId]?.doc.content.push({
      type: "Heading",
      props: { id: "kept", text: "Opening soon", hidden: true },
    });
  }
  const notFoundId = site.pageOrder.find((id) => id !== site.homePageId) ?? site.homePageId;
  let faults: OwnDrawingsByKey = {};
  if (faulty) {
    const own = testComponent("pricecard0000000", { place: "section" });
    const prices = testNode(own.type, "prices");
    site.components = { [own.id]: own };
    site.pages[notFoundId]?.doc.content.push(prices);
    faults = { [ownDrawingKey(own, prices.props)]: { problem: "code" } };
  }
  const session = sessionWith(site);
  const flush = vi.spyOn(session, "flush");
  const api = fakePreloadApi({
    publish: {
      destinations: vi.fn(async () => ({ status: "listed" as const, destinations: [rosas] })),
      publish: vi.fn(async () => published),
      cancel: vi.fn(async () => null),
      onProgress: vi.fn(() => () => undefined),
      openLive: vi.fn(async () => true),
      drawings: vi.fn(async () => ({ status: "drawn" as const, drawings: faults })),
      saveDestination: vi.fn(async (_session, draft) => ({
        status: "saved" as const,
        destination: {
          id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
          name: draft.name,
          kind: "file-transfer" as const,
          settings: {
            protocol: "ftps" as const,
            host: "ftp.rosasbakery.co.uk",
            user: "rosa",
            folder: "/public_html",
            url: "https://www.rosasbakery.co.uk",
          },
        },
      })),
    },
  });
  // The saved version Version History asks to republish: as it was, with its web address.
  vi.mocked(api.versions.readSite).mockResolvedValue({ status: "ok", site });
  const showPanel = vi.spyOn(registries.panels, "show");
  const codeTrust = {
    confirm: vi.fn(async () => ({ go: true, keeps: () => true, allowListConfirmed: true })),
  };
  // Published two years ago, as far as the window knows.
  const publishedYear = createStore<number | undefined>(() => new Date().getFullYear() - 2);
  const publishing = createPublishRequests();
  const onNetlify = createStore<boolean>(() => false);
  const ignored = createStore<ReadonlySet<string>>(() => new Set());
  const drawings = ownDrawingsForTest(session);
  // Only what the area uses of the window's context.
  const context = {
    ...registries,
    api,
    session,
    windowDialogs,
    ...servicesForTest(
      [PublishedYear, publishedYear],
      [OnNetlify, onNetlify],
      [OwnDrawings, drawings],
      [Publishing, publishing],
      [TrustedCode, codeTrust],
      [SiteCheckToFix, createStore<number>(() => 0)],
      [PageSizes, createStore<MeasuredSite | undefined>(() => undefined)],
      [SiteCheckIgnored, { save: async () => true, putBack: () => {}, now: ignored }],
    ),
  } as unknown as WindowContext;
  const remove = publishArea.register(context);
  render(<WindowDialogs registry={windowDialogs} />);
  return {
    registries,
    session,
    api,
    remove,
    flush,
    showPanel,
    publishedYear,
    onNetlify,
    publishing,
    codeTrust,
    ignored,
    notFoundId,
  };
}

/**
 * Puts one of the site's own sections on `site`'s home page, with a link to it. Returns the drawings
 * main tells of when it found that section at fault, which make the link one Site Check stops a
 * publish for.
 */
function linkToOwnSection(site: SiteDoc): OwnDrawingsByKey {
  const own = testComponent("pricecard0000000", { place: "section" });
  const section = testNode(own.type, "prices", { advanced: { anchorId: "prices" } });
  const link = { kind: "page", pageId: site.homePageId, anchor: "prices" };
  site.components = { ...site.components, [own.id]: own };
  site.pages[site.homePageId]?.doc.content.push(
    section,
    testNode("Button", "to-prices", { label: "Prices", link }),
  );
  return { [ownDrawingKey(own, section.props)]: { problem: "code" } };
}

/** Opens Publish and publishes to Rosa's Bakery. */
async function publishToRosas(registries: ReturnType<typeof registriesForTest>) {
  const user = userEvent.setup({ delay: null });
  act(() => {
    registries.commands.run(COMMAND_IDS.publish);
  });
  await user.click(await screen.findByRole("button", { name: "Publish to “Rosa's Bakery”" }));
  return user;
}

describe("publishArea (4.4a)", () => {
  it("registers Publish… in File, which opens the site's destinations", async () => {
    const { registries, api } = setUp();
    expect(registries.commands.get(COMMAND_IDS.publish)).toMatchObject({
      label: "Publish…",
      menu: "file",
    });

    act(() => {
      registries.commands.run(COMMAND_IDS.publish);
    });

    expect(await screen.findByRole("dialog", { name: "Publish" })).toBeTruthy();
    expect(api.publish.destinations).toHaveBeenCalledOnce();
  });

  it("tells Site Settings whether the site has a Netlify destination, as Publish lists them (4.2)", async () => {
    const { registries, api, onNetlify } = setUp();
    const netlify = {
      destination: { id: "2c4e6a8b-1d3f-4a5b-8c7d-9e0f1a2b3c4d", name: "Live", kind: "netlify" },
      signIn: "saved",
      trust: {},
    } as const;
    vi.mocked(api.publish.destinations).mockResolvedValueOnce({
      status: "listed",
      destinations: [rosas, netlify],
    });

    act(() => {
      registries.commands.run(COMMAND_IDS.publish);
    });
    await screen.findByText("Rosa's Bakery");
    await vi.waitFor(() => expect(onNetlify.getState()).toBe(true));
  });

  it("fills the site's web address from a destination saved with one, as one undo step", async () => {
    const { registries, session } = setUp({ address: false });
    const user = userEvent.setup({ delay: null });
    act(() => {
      registries.commands.run(COMMAND_IDS.publish);
    });
    await user.click(await screen.findByRole("button", { name: "Add Destination" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Web Host with a Control Panel…" }),
    );
    const form = within(await screen.findByRole("dialog", { name: "Publish to Your Web Host" }));
    await user.type(form.getByLabelText("Host", { exact: true }), "ftp.rosasbakery.co.uk");
    await user.type(form.getByLabelText("User name", { exact: true }), "rosa");
    await user.type(form.getByLabelText("Password", { exact: true }), "test-only-password");
    await user.click(form.getByRole("button", { name: "Save" }));

    await vi.waitFor(() =>
      expect(session.history.document.getState().settings.address.url).toBe(
        "https://www.rosasbakery.co.uk",
      ),
    );
    expect(session.history.state.getState().entries.at(-1)?.label).toBe(
      "Changed Site Settings: Web address",
    );
  });

  it("publishes what the person sees, then says the site is live, with Open and Copy Link (4.5)", async () => {
    const { registries, api, flush } = setUp();
    const user = await publishToRosas(registries);

    const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));
    expect(live.getByText("Visitors can see it at https://www.rosasbakery.co.uk/.")).toBeTruthy();
    // The canvas's edit ended before main was asked; main has the window save first (A4).
    expect(flush.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.publish.publish).mock.invocationCallOrder[0] ?? 0,
    );
    expect(screen.queryByRole("dialog", { name: "Publish" })).toBeNull();
    const operationId = vi.mocked(api.publish.publish).mock.calls[0]?.[2];

    await user.click(live.getByRole("button", { name: "Open in Browser" }));
    expect(api.publish.openLive).toHaveBeenCalledWith(operationId);
    await user.click(live.getByRole("button", { name: "Copy Link" }));
    expect(api.clipboard.copyText).toHaveBeenCalledWith("https://www.rosasbakery.co.uk/");
    expect(live.queryByText(/Version History/)).toBeNull();
    await user.click(live.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Your Site Is Live" })).toBeNull();
  });

  it("opens Publish again from the notice of a new Netlify site that may be there (#3138)", async () => {
    const { registries, api } = setUp();
    const handle = "8d2c1f0e-1111-4222-8333-444455556666";
    const creating = Promise.withResolvers<Awaited<ReturnType<typeof api.netlify.createSite>>>();
    vi.mocked(api.netlify.signInWithToken).mockResolvedValue({ status: "signed-in", handle });
    vi.mocked(api.netlify.sites).mockResolvedValue({ status: "listed", sites: [] });
    vi.mocked(api.netlify.createSite).mockReturnValue(creating.promise);
    vi.mocked(api.netlify.forgetSignIn).mockResolvedValue(null);
    const shown = vi.spyOn(toast, "error").mockImplementation(() => "");
    const user = userEvent.setup({ delay: null });
    act(() => void registries.commands.run(COMMAND_IDS.publish));
    await user.click(await screen.findByRole("button", { name: "Add Destination" }));
    await user.click(await screen.findByRole("menuitem", { name: /Netlify/ }));
    await user.type(await screen.findByLabelText("Personal access token"), "nfp_token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await user.selectOptions(await screen.findByLabelText("Netlify site"), "new");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.netlify.createSite).toHaveBeenCalled());
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await act(async () => creating.resolve({ status: "failed", reason: "timeout" }));
    await waitFor(() =>
      expect(shown).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/may have made the site already/),
        expect.objectContaining({ action: expect.objectContaining({ label: "Open Publish" }) }),
      ),
    );
    const [, options] = shown.mock.calls[0] as unknown as [
      string,
      { action: { onClick: () => void } },
    ];
    act(() => options.action.onClick());
    expect(await screen.findByRole("dialog", { name: "Publish" })).toBeTruthy();
    shown.mockRestore();
  });

  it("says when Copy Link or Open in Browser fails, and logs the code, never the address (#1971)", async () => {
    const { registries, api } = setUp();
    const log = vi.fn(async () => null);
    setFailureLog(log);
    const shown = vi.spyOn(toast, "error").mockImplementation(() => "");
    const copied = vi.spyOn(toast, "success").mockImplementation(() => "");
    vi.mocked(api.clipboard.copyText).mockRejectedValueOnce(
      new Error("Clipboard denied for https://www.rosasbakery.co.uk/"),
    );
    vi.mocked(api.publish.openLive).mockRejectedValueOnce(new TypeError("no browser"));
    const user = await publishToRosas(registries);
    const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));

    await user.click(live.getByRole("button", { name: "Copy Link" }));
    await vi.waitFor(() =>
      expect(shown).toHaveBeenCalledWith(
        "The link couldn't be copied. Select the address above, and copy it from there.",
      ),
    );
    expect(copied).not.toHaveBeenCalled();
    await user.click(live.getByRole("button", { name: "Open in Browser" }));
    await vi.waitFor(() =>
      expect(shown).toHaveBeenLastCalledWith(
        "Your site couldn't be opened in your browser. Open your browser and go to your site's address.",
      ),
    );
    expect(log).toHaveBeenCalledWith("publish.copy", "Error");
    expect(log).toHaveBeenCalledWith("publish.open", "TypeError");
    // A browser that didn't open says the same, through openThroughMain (#2077).
    vi.mocked(api.publish.openLive).mockResolvedValueOnce(false);
    const before = shown.mock.calls.length;
    await user.click(live.getByRole("button", { name: "Open in Browser" }));
    await vi.waitFor(() => expect(shown).toHaveBeenCalledTimes(before + 1));
    expect(log).toHaveBeenLastCalledWith("publish.open", "AnsweredFalse not-opened");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/rosasbakery/);
    setFailureLog(undefined);
    vi.restoreAllMocks();
  });

  describe("what a publish leaves out (#2937)", () => {
    const open = (registries: ReturnType<typeof registriesForTest>) =>
      act(() => {
        registries.commands.run(COMMAND_IDS.publish);
      });
    const LINE = "1 item will be left out of your website.";

    it("says how many once main has drawn them, less those ignored, and shows Site Check", async () => {
      const { registries, notFoundId, ignored, showPanel } = setUp({ faulty: true });
      open(registries);
      const dialog = within(await screen.findByRole("dialog", { name: "Publish" }));
      expect(await dialog.findByText(LINE)).toBeTruthy();

      const key = ignoreKey("leftOut", `${notFoundId}/prices`);
      act(() => ignored.setState(new Set([key]), true));
      expect(dialog.queryByText(LINE)).toBeNull();
      act(() => ignored.setState(new Set(), true));
      await userEvent.click(dialog.getByRole("button", { name: "Show in Site Check" }));
      expect(showPanel).toHaveBeenCalledWith("siteCheck", "leftOut");
      expect(screen.queryByRole("dialog", { name: "Publish" })).toBeNull();
    });

    it("follows the site while it's open, as the AI assistant may change it", async () => {
      const { registries, session, notFoundId } = setUp({ faulty: true });
      open(registries);
      const dialog = within(await screen.findByRole("dialog", { name: "Publish" }));
      await dialog.findByText(LINE);
      act(() => {
        session.history.run("Deleted section", (site) => {
          const page = site.pages[notFoundId];
          if (page !== undefined) page.doc.content = [];
        });
      });
      expect(dialog.queryByText(LINE)).toBeNull();
    });

    it("asks nothing for a site with none of its own", async () => {
      const { registries, api } = setUp();
      open(registries);
      await screen.findByRole("dialog", { name: "Publish" });
      expect(api.publish.drawings).not.toHaveBeenCalled();
    });

    it("names on Your site is live what the build left out, by its page", async () => {
      const { registries } = setUp({
        published: {
          ...LIVE,
          leftOut: {
            warnings: [{ code: "item-faulty", page: "index", detail: "Price card" }],
            warningCount: 3,
          },
        },
      });
      await publishToRosas(registries);
      const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));
      const list = within(live.getByRole("region", { name: "Left out of your website" }));
      expect(list.getByRole("listitem").textContent).toBe(
        "On “Home”, “Price card” was left out: its code has a mistake.",
      );
      expect(list.getByText("And 2 more.")).toBeTruthy();
    });

    it("scrolls a long list by itself, which the keyboard can reach", async () => {
      const warning = { code: "item-faulty", page: "index", detail: "Price card" } as const;
      const { registries } = setUp({
        published: { ...LIVE, leftOut: { warnings: Array(4).fill(warning), warningCount: 4 } },
      });
      await publishToRosas(registries);
      const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));
      const region = within(live.getByRole("region", { name: "Left out of your website" }));
      const list = region.getByRole("list");
      expect(within(list).getAllByRole("listitem")).toHaveLength(4);
      expect(list.parentElement?.tabIndex).toBe(0);
    });

    it("says nothing on it when nothing was", async () => {
      await publishToRosas(setUp().registries);
      const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));
      expect(live.queryByText("Left out of your website")).toBeNull();
    });
  });

  it("still says the site is live when its version couldn't be kept, quietly", async () => {
    const { registries } = setUp({ published: { ...LIVE, versionSaved: false } });
    await publishToRosas(registries);

    const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));
    expect(
      live.getByText(
        "This publish couldn't be kept in Version History. Your site is published: save a version yourself if you want one.",
      ),
    ).toBeTruthy();
    expect(live.queryByRole("alert")).toBeNull();
  });

  it("tells Site Check the site now shows this year, once live and only then (F-CM-8)", async () => {
    const before = new Date().getFullYear() - 2;
    const failed = setUp({ published: { status: "cancelled" } });
    await publishToRosas(failed.registries);
    await waitFor(() => expect(failed.api.publish.publish).toHaveBeenCalled());
    expect(failed.publishedYear.getState()).toBe(before);
    failed.remove();
    cleanup();

    const { registries, publishedYear } = setUp();
    await publishToRosas(registries);
    await screen.findByRole("dialog", { name: "Your Site Is Live" });
    expect(publishedYear.getState()).toBe(new Date().getFullYear());
  });

  it("says what the live check found when the address shows another page", async () => {
    const { registries } = setUp({ published: { ...LIVE, check: "different" } });
    await publishToRosas(registries);
    const live = within(await screen.findByRole("dialog", { name: "Your Site Is Live" }));
    expect(live.getByText(/That address shows another page for now/)).toBeTruthy();
  });

  it("asks before replacing another site in the folder, and publishes over it once asked (A8)", async () => {
    const { registries, api } = setUp();
    vi.mocked(api.publish.publish).mockResolvedValueOnce({
      status: "failed",
      reason: "other-site",
    });
    const user = await publishToRosas(registries);

    const question = within(
      await screen.findByRole("alertdialog", { name: "Replace the Site in This Folder?" }),
    );
    expect(question.getByText(/The folder on “Rosa's Bakery” has another site/)).toBeTruthy();
    await user.click(question.getByRole("button", { name: "Replace It" }));

    expect(await screen.findByRole("dialog", { name: "Your Site Is Live" })).toBeTruthy();
    expect(vi.mocked(api.publish.publish).mock.calls[1]?.[3]).toEqual({ replaceOtherSite: true });
  });

  it("shows Site Check when main's gate finds something to fix", async () => {
    const { registries, showPanel } = setUp({ published: { status: "must-fix", count: 1 } });
    await publishToRosas(registries);
    await vi.waitFor(() => expect(showPanel).toHaveBeenCalledWith("siteCheck"));
  });

  it("lets main try again what it found at fault once, as it may have been a time-out (#2163)", async () => {
    const { registries, session, api, showPanel } = setUp();
    let drawings = {};
    session.history.run("Edited", (site) => {
      drawings = linkToOwnSection(site);
    });
    vi.mocked(api.publish.publish).mockResolvedValue({ status: "must-fix", count: 1, drawings });
    await publishToRosas(registries);
    await vi.waitFor(() => expect(showPanel).toHaveBeenCalledWith("siteCheck"));

    await publishToRosas(registries);
    await vi.waitFor(() => expect(api.publish.publish).toHaveBeenCalledTimes(2));
  });

  it("removes its command and dialog when unregistered", () => {
    const { registries, remove, publishing } = setUp();
    remove?.();
    expect(registries.commands.get(COMMAND_IDS.publish)).toBeUndefined();
    // Nothing answers Version History's Republish… any more.
    act(() => {
      publishing.republish(VERSION);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says when a publish has gone live, for Version History to list where it went", async () => {
    const { registries, publishing } = setUp();
    const listener = vi.fn();
    publishing.onPublished(listener);
    await publishToRosas(registries);
    await screen.findByRole("dialog", { name: "Your Site Is Live" });
    expect(listener).toHaveBeenCalledOnce();
  });
});

const VERSION = { id: "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d", name: "Before the menu" };

describe("what won't be on the website (#1512)", () => {
  it("says how many elements aren't published, and Show closes the dialog and selects the first", async () => {
    const { registries, session } = setUp({ leftOut: true });
    session.select(null);
    act(() => {
      registries.commands.run(COMMAND_IDS.publish);
    });
    const dialog = within(await screen.findByRole("dialog", { name: "Publish" }));
    expect(
      dialog.getByText("1 section or element isn't published, so it won't be on your website."),
    ).toBeTruthy();
    await userEvent.setup({ delay: null }).click(dialog.getByRole("button", { name: "Show" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Publish" })).toBeNull());
    expect(session.ui.getState().nodeId).toBe("kept");
  });

  it("says nothing when everything is published", async () => {
    const { registries } = setUp();
    act(() => {
      registries.commands.run(COMMAND_IDS.publish);
    });
    const dialog = within(await screen.findByRole("dialog", { name: "Publish" }));
    await dialog.findByRole("button", { name: "Publish to “Rosa's Bakery”" });
    expect(dialog.queryByText(/isn't published|aren't published/)).toBeNull();
  });

  it("counts a version's own when republishing it, without Show, as it isn't the open site", async () => {
    const { publishing } = setUp({ leftOut: true });
    act(() => {
      publishing.republish(VERSION);
    });
    const dialog = within(
      await screen.findByRole("dialog", { name: "Republish “Before the menu”" }),
    );
    expect(
      await dialog.findByText(
        "1 section or element in this version isn't published, so it won't be on your website.",
      ),
    ).toBeTruthy();
    expect(dialog.queryByRole("button", { name: "Show" })).toBeNull();
  });
});

describe("Republish from Version History (4.6b)", () => {
  /** Asks to republish {@link VERSION}, and republishes it to Rosa's Bakery. */
  async function republishToRosas(publishing: ReturnType<typeof createPublishRequests>) {
    const user = userEvent.setup({ delay: null });
    act(() => {
      publishing.republish(VERSION);
    });
    const dialog = within(
      await screen.findByRole("dialog", { name: "Republish “Before the menu”" }),
    );
    expect(dialog.getByText(/The site you're editing stays as it is/)).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Republish to “Rosa's Bakery”" }));
    return user;
  }

  it("opens the destinations for the version, and republishes it to the one chosen", async () => {
    const { api, publishing, flush, publishedYear, codeTrust } = setUp();
    await republishToRosas(publishing);

    expect(await screen.findByRole("dialog", { name: "Your Site Is Live" })).toBeTruthy();
    expect(api.versions.readSite).toHaveBeenCalledWith(expect.any(String), VERSION.id);
    expect(codeTrust.confirm).toHaveBeenCalledOnce();
    expect(vi.mocked(api.publish.publish).mock.calls[0]?.[3]).toEqual({
      replaceOtherSite: false,
      versionId: VERSION.id,
    });
    // The canvas isn't what's published.
    expect(flush).not.toHaveBeenCalled();
    expect(publishedYear.getState()).toBe(new Date().getFullYear());
  });

  it("publishes the site again, not the version, once File → Publish… opens the destinations", async () => {
    const { registries, api, publishing } = setUp();
    await republishToRosas(publishing);
    await screen.findByRole("dialog", { name: "Your Site Is Live" });
    await userEvent.click(screen.getByRole("button", { name: "Done" }));

    await publishToRosas(registries);
    await screen.findByRole("dialog", { name: "Your Site Is Live" });
    expect(vi.mocked(api.publish.publish).mock.calls[1]?.[3]).toEqual({ replaceOtherSite: false });
  });

  it("asks for the password again with the destinations still for the version", async () => {
    const { api, publishing } = setUp({ published: { status: "sign-in-needed" } });
    await republishToRosas(publishing);
    await waitFor(() => expect(api.publish.publish).toHaveBeenCalled());
    expect(await screen.findByRole("dialog", { name: "Republish “Before the menu”" })).toBeTruthy();
  });
});
