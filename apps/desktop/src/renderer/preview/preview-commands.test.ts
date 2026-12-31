import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { newId } from "@webforge/model";
import { testImage } from "@webforge/model/testing";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type {
  PhoneAddress,
  PreviewApi,
  SavePageProgress,
  SavePageResult,
} from "../../shared/ipc/preview.js";
import type { TrustApi } from "../../shared/ipc/trust.js";
import { starterSite } from "../../shared/starter-site.js";
import { type CodeDecision, createCodeTrust } from "../editor/code-trust.js";
import { setFailureLog } from "../log.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { sessionWith } from "../testing/fixtures.js";
import { followersOf } from "../testing/followers.test-helper.js";
import { failureContexts } from "../testing/log-watch.test-helper.js";
import type { PhoneState } from "./PhonePreviewDialog.js";
import { PREVIEW_UPDATE_MS, previewPageOf, registerPreviewCommands } from "./preview-commands.js";

// What the person is told: an error, or a page saved.
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast,
}));

beforeEach(() => {
  vi.useFakeTimers();
  setFailureLog(async () => null);
  for (const told of Object.values(toast)) told.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

type SaveListener = Parameters<PreviewApi["onSavePageProgress"]>[0];

/** A message of its own: no notice was up for it to take the place of. */
const NOT_A_NOTICE = { description: null };

/** The starter site with an About page in a Services folder. */
function siteWithAbout() {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const about = newId("page");
  site.pages[about] = { ...structuredClone(home), id: about, slug: "about", folder: "services" };
  site.pageOrder.push(about);
  return { site, about };
}

/** The opening of the site the page was loaded for, which every call names (#663). */
const SESSION = "11111111-1111-4111-8111-111111111111";

function setUp(phone: PhoneAddress = { status: "ready", url: "http://192.168.1.23:5002/x/" }) {
  const { site, about } = siteWithAbout();
  const session = sessionWith(site);
  const registry = createCommandRegistry();
  const phoneStoppedListeners = new Set<() => void>();
  /** Main stopping the phone's listener by itself. */
  const phoneStopped = () => {
    for (const listener of phoneStoppedListeners) listener();
  };
  const saveListeners = new Set<SaveListener>();
  /** Main telling how far save `operationId` has come. */
  const saveReached = (operationId: string, progress: SavePageProgress) => {
    for (const listener of saveListeners) listener(operationId, progress);
  };
  const api = {
    open: vi.fn<PreviewApi["open"]>(async () => "opened"),
    nextOpened: vi.fn<PreviewApi["nextOpened"]>(async () => null),
    cancelNext: vi.fn<PreviewApi["cancelNext"]>(async () => null),
    update: vi.fn<PreviewApi["update"]>(async () => null),
    show: vi.fn<PreviewApi["show"]>(async () => null),
    savePage: vi.fn<PreviewApi["savePage"]>(async () => ({
      status: "saved",
      fileName: "About.png",
      cut: false,
    })),
    phone: vi.fn<PreviewApi["phone"]>(async () => phone),
    stopPhone: vi.fn<PreviewApi["stopPhone"]>(async () => null),
    openVersion: vi.fn<PreviewApi["openVersion"]>(async () => ({ status: "opened" })),
    onPhoneStopped: (listener: () => void) => {
      phoneStoppedListeners.add(listener);
      return () => phoneStoppedListeners.delete(listener);
    },
    onSitePicture: () => () => undefined,
    cancelSavePage: vi.fn<PreviewApi["cancelSavePage"]>(async () => null),
    onSavePageProgress: (listener: SaveListener) => {
      saveListeners.add(listener);
      return () => saveListeners.delete(listener);
    },
  };
  const phoneState = createStore<PhoneState>(() => ({ status: "closed" }));
  // How many listen to the phone's dialog: the commands do, until they're removed (#2581).
  const listening = followersOf(phoneState);
  const tell = vi.fn();
  const confirmCode = vi.fn(
    async (): Promise<CodeDecision> => ({ go: true, keeps: () => true, allowListConfirmed: true }),
  );
  const trustedListeners = new Set<() => void>();
  /** Main trusting more of the site's code. */
  const codeTrusted = () => {
    for (const listener of trustedListeners) listener();
  };
  const remove = registerPreviewCommands(registry, {
    session,
    library: () => siteLibrary,
    api,
    confirmCode,
    onCodeTrusted: (listener) => {
      trustedListeners.add(listener);
      return () => trustedListeners.delete(listener);
    },
    sessionId: () => SESSION,
    phone: phoneState,
    tell,
    width: () => 375,
  });
  /** An edit of the site, as any edit is: one step in the history. */
  const edit = (name: string) =>
    session.edit("root", "Renamed site", (draft) => {
      draft.settings.general.name = name;
    });
  return {
    session,
    registry,
    api,
    phoneState,
    tell,
    remove,
    edit,
    about,
    confirmCode,
    codeTrusted,
    phoneStopped,
    phoneStoppedListeners,
    listening,
    saveReached,
    saveListeners,
  };
}

describe("previewPageOf (3.2)", () => {
  it("is the page's file as the build names it", () => {
    const { site, about } = siteWithAbout();
    expect(previewPageOf(site, site.homePageId)).toBe("index.html");
    expect(previewPageOf(site, about)).toBe("services/about.html");
  });
});

/** Lets `turns` turns of promises answer. */
async function flush(turns: number) {
  for (let turn = 0; turn < turns; turn++) await Promise.resolve();
}

/** Runs command `id` and lets what it waits for first (the code trust step, #649) answer. */
async function runSettled(registry: ReturnType<typeof createCommandRegistry>, id: CommandId) {
  registry.run(id);
  await flush(5);
}

describe("registerPreviewCommands: the site's code (#649)", () => {
  it("asks about the site's code first, and opens nothing when the owner doesn't go on", async () => {
    const { registry, api, confirmCode, session } = setUp();
    confirmCode.mockResolvedValue({ go: false });

    await runSettled(registry, COMMAND_IDS.preview);
    await runSettled(registry, COMMAND_IDS.previewOnPhone);

    expect(confirmCode).toHaveBeenCalledWith(session.history.document.getState());
    expect(confirmCode).toHaveBeenCalledTimes(2);
    expect(api.open).not.toHaveBeenCalled();
    expect(api.phone).not.toHaveBeenCalled();
    // An AI app waiting for the preview's address hears at once that none follows (#1255).
    expect(api.cancelNext).toHaveBeenCalledOnce();
    expect(api.cancelNext).toHaveBeenCalledWith(SESSION);
  });

  it("says the preview couldn't start when the code can't be asked about (#3138)", async () => {
    const { registry, api, confirmCode } = setUp();
    confirmCode.mockRejectedValue(new Error("IPC failed"));

    await runSettled(registry, COMMAND_IDS.preview);
    expect(toast.error).toHaveBeenLastCalledWith(t("preview.failed"));
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    expect(toast.error).toHaveBeenLastCalledWith(t("preview.phone.failed"));
    expect(api.open).not.toHaveBeenCalled();
    expect(api.phone).not.toHaveBeenCalled();
  });

  it("builds again once more code is trusted, which main builds with, while it follows", async () => {
    const { registry, api, codeTrusted, remove } = setUp();
    codeTrusted();
    expect(api.update).not.toHaveBeenCalled();

    await runSettled(registry, COMMAND_IDS.preview);
    codeTrusted();
    expect(api.update).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(PREVIEW_UPDATE_MS);
    remove();
    codeTrusted();
    expect(api.update).toHaveBeenCalledOnce();
  });

  it("shows code the owner has just written once it's trusted, which main builds with", async () => {
    const session = sessionWith();
    const trust = {
      untrusted: vi.fn<TrustApi["untrusted"]>(async () => ({ status: "checked", untrusted: [] })),
      trust: vi.fn<TrustApi["trust"]>(async () => ({ status: "trusted" })),
    };
    const codeTrust = createCodeTrust({
      api: trust,
      session,
      sessionId: () => SESSION,
      review: vi.fn(),
      notify: vi.fn(),
    });
    const disconnect = codeTrust.connect();
    const registry = createCommandRegistry();
    const api = {
      open: vi.fn<PreviewApi["open"]>(async () => "opened"),
      nextOpened: vi.fn<PreviewApi["nextOpened"]>(async () => null),
      cancelNext: vi.fn<PreviewApi["cancelNext"]>(async () => null),
      update: vi.fn<PreviewApi["update"]>(async () => null),
      show: vi.fn<PreviewApi["show"]>(async () => null),
      phone: vi.fn<PreviewApi["phone"]>(async () => ({ status: "offline" })),
      stopPhone: vi.fn<PreviewApi["stopPhone"]>(async () => null),
      openVersion: vi.fn<PreviewApi["openVersion"]>(async () => ({ status: "opened" })),
      savePage: vi.fn<PreviewApi["savePage"]>(async () => ({ status: "canceled" })),
      onPhoneStopped: () => () => undefined,
      onSitePicture: () => () => undefined,
      cancelSavePage: vi.fn<PreviewApi["cancelSavePage"]>(async () => null),
      onSavePageProgress: () => () => undefined,
    };
    const remove = registerPreviewCommands(registry, {
      session,
      library: () => siteLibrary,
      api,
      sessionId: () => SESSION,
      phone: createStore<PhoneState>(() => ({ status: "closed" })),
      tell: vi.fn(),
      width: () => 1280,
      confirmCode: (site) => codeTrust.confirm(site),
      onCodeTrusted: (listener) => codeTrust.onTrusted(listener),
    });
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledOnce());

    // Written in Settings' Script: sent at once, before main trusts it, so main leaves it out.
    session.edit("props", "Changed Custom Code", (draft) => {
      draft.code.js = "mine()";
    });
    session.codeWritten("", "mine()");
    expect(api.update).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);

    expect(trust.trust).toHaveBeenCalledWith(SESSION, [{ kind: "site", text: "mine()" }]);
    expect(api.update).toHaveBeenCalledTimes(2);
    const [trusted] = trust.trust.mock.invocationCallOrder;
    expect(api.update.mock.invocationCallOrder[1]).toBeGreaterThan(trusted ?? Infinity);
    remove();
    disconnect();
  });
});

describe("registerPreviewCommands (3.2)", () => {
  it("says what the page opened leaves out, once each, with Show to select the first (#1512)", async () => {
    const { session, registry, about, tell } = setUp();
    const site = session.history.document.getState();
    const [section] = site.pages[about]?.doc.content ?? [];
    if (section === undefined) throw new Error("no section on About");
    session.edit("root", "Kept the section off your website", (draft) => {
      const kept = draft.pages[about]?.doc.content[0];
      if (kept !== undefined) kept.props.hidden = true;
    });

    // The home page leaves nothing out: the message as before.
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() => expect(tell).toHaveBeenCalledWith("Opened in your browser"));

    session.showPage(about);
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() => expect(tell).toHaveBeenCalledTimes(2));
    const [message, leftOut] = tell.mock.calls[1] ?? [];
    expect(message).toBe("Opened in your browser");
    expect(leftOut?.description).toBe(
      "1 section or element on this page isn't published, so the preview leaves it out, as your website will.",
    );

    // From another page, Show goes back to it and selects the element.
    session.showPage(site.homePageId);
    leftOut?.show();
    expect(session.ui.getState()).toMatchObject({ pageId: about, nodeId: section.props.id });
  });

  it("opens the site at the page shown, from File → Preview and the title bar's button", async () => {
    const { session, registry, api, about, tell } = setUp();
    session.showPage(about);

    expect(registry.get(COMMAND_IDS.preview)).toMatchObject({ label: "Preview", menu: "file" });
    await runSettled(registry, COMMAND_IDS.preview);

    expect(api.open).toHaveBeenCalledOnce();
    // The browser may open behind the window: the app says it did (#1009).
    await vi.waitFor(() => expect(tell).toHaveBeenCalledWith("Opened in your browser"));
    expect(toast.error).not.toHaveBeenCalled();
    const [sessionId, content, page] = api.open.mock.calls[0] ?? [];
    expect(sessionId).toBe(SESSION);
    expect(page).toBe("services/about.html");
    expect(content?.snapshot.name).toBe(session.history.document.getState().settings.general.name);
  });

  it("opens a draft page too, at its address, out of the menu as it will be published (G37)", async () => {
    const { session, registry, api, about } = setUp();
    session.edit("props", "Made 'About' a draft", (draft) => {
      const page = draft.pages[about];
      if (page !== undefined) page.settings.draft = true;
    });
    session.showPage(about);

    await runSettled(registry, COMMAND_IDS.preview);

    const [, content, page] = api.open.mock.calls[0] ?? [];
    expect(page).toBe("services/about.html");
    expect(content?.snapshot.pages.find((each) => each.id === about)).toMatchObject({
      path: "services/about",
      hideFromNavigation: true,
    });
  });

  it("saves the page shown as an image or a PDF at the canvas's device width (5.22)", async () => {
    const { session, registry, api, about } = setUp();
    session.showPage(about);

    await runSettled(registry, COMMAND_IDS.savePageImage);
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved “About.png”", {
        description: "The page as Preview shows it, 375 pixels wide.",
      }),
    );
    const [sessionId, content, page] = api.savePage.mock.calls[0] ?? [];
    expect(sessionId).toBe(SESSION);
    expect(content?.snapshot.name).toBe(session.history.document.getState().settings.general.name);
    expect(page).toEqual({
      page: "services/about.html",
      name: session.history.document.getState().pages[about]?.title,
      width: 375,
      kind: "png",
    });
    // Both are on again once it's done.
    expect(registry.get(COMMAND_IDS.savePagePdf)?.enabled).not.toBe(false);

    await runSettled(registry, COMMAND_IDS.savePagePdf);
    await vi.waitFor(() => expect(api.savePage).toHaveBeenCalledTimes(2));
    expect(api.savePage.mock.calls[1]?.[2].kind).toBe("pdf");
  });

  it("names the page or image that stopped a page being saved (#2859)", async () => {
    const { registry, api } = setUp();
    // An image no longer in Media is never named by its id.
    for (const [result, words] of [
      [
        { reason: "image-too-tall", image: "menu" },
        "The page can't be saved: the image “An image” is too tall. An image can be up to 16,383 pixels tall. Crop it in Media, or replace it with a shorter one, and save the page again.",
      ],
      [
        { reason: "unreadable-image", image: "menu" },
        "The page can't be saved: the image “An image” is larger than 50 megapixels, or its file is damaged. Replace it in Media and save the page again.",
      ],
      [
        { reason: "not-drawn", item: "Price card", place: "footer" },
        "Webforge couldn't draw “Price card” in the Footer just now, so the page wasn't saved. Try again in a minute, or set it to Don't publish and save the page without it.",
      ],
      [
        { reason: "reserved-name", page: "Contact" },
        "The page can't be saved: Windows keeps the name of the page “Contact”, or its folder's, for itself. Rename it in the Pages panel and save the page again.",
      ],
    ] as const) {
      toast.error.mockClear();
      api.savePage.mockResolvedValueOnce({ status: "failed", ...result });
      await runSettled(registry, COMMAND_IDS.savePagePdf);
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(words, NOT_A_NOTICE),
      );
    }
  });

  it("names an image deleted while the page was being saved, never by its id (#2859)", async () => {
    const { session, registry, api } = setUp();
    const picture = testImage("menu-id", { fileName: "Full menu.png" });
    session.edit("props", "Added", (draft) => {
      draft.media[picture.id] = picture;
    });
    api.savePage.mockImplementationOnce(async () => {
      session.edit("props", "Deleted", (draft) => {
        delete draft.media[picture.id];
      });
      return { status: "failed", reason: "image-too-tall", image: picture.id };
    });
    await runSettled(registry, COMMAND_IDS.savePageImage);

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("“Full menu.png”"),
        NOT_A_NOTICE,
      ),
    );
  });

  it("draws a Desktop wider than any device at the widest, and asks nothing about code (5.22)", async () => {
    const { session, api, confirmCode } = setUp();
    const commands = createCommandRegistry();
    const remove = registerPreviewCommands(commands, {
      session,
      library: () => siteLibrary,
      api,
      confirmCode,
      onCodeTrusted: () => () => undefined,
      sessionId: () => SESSION,
      phone: createStore<PhoneState>(() => ({ status: "closed" })),
      tell: vi.fn(),
      // An ultrawide screen's Desktop.
      width: () => 3440,
    });

    await runSettled(commands, COMMAND_IDS.savePagePdf);
    await vi.waitFor(() => expect(api.savePage).toHaveBeenCalledOnce());
    expect(api.savePage.mock.calls[0]?.[2].width).toBe(2560);
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved “About.png”", {
        description: "The page as Preview shows it, 2560 pixels wide.",
      }),
    );
    // Nothing of the site's code runs where it's drawn.
    expect(confirmCode).not.toHaveBeenCalled();
    remove();
  });

  it("says when a picture stops short, and why a page wasn't saved; nothing when cancelled (5.22)", async () => {
    const { registry, api } = setUp();
    api.savePage.mockResolvedValueOnce({ status: "saved", fileName: "Home.png", cut: true });
    await runSettled(registry, COMMAND_IDS.savePageImage);
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved “Home.png”", {
        description: expect.stringContaining("stops short"),
      }),
    );

    for (const [reason, words] of [
      // A PDF that couldn't be made offers the picture instead (#1508).
      ["draw", "Webforge couldn't make the PDF. Try again, or save the page as an image."],
      ["not-allowed", "Webforge isn't allowed to save there. Choose another folder."],
      [
        "disk-full",
        "There isn't enough space on the disk to save the page. Free some space, or choose another disk.",
      ],
      ["write", "Webforge couldn't save the file there. Try another folder."],
    ] as const) {
      toast.error.mockClear();
      api.savePage.mockResolvedValueOnce({ status: "failed", reason });
      await runSettled(registry, COMMAND_IDS.savePagePdf);
      // Said once (#2596).
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(words, NOT_A_NOTICE),
      );
    }

    // A picture that couldn't be drawn says so.
    toast.error.mockClear();
    api.savePage.mockResolvedValueOnce({ status: "failed", reason: "draw" });
    await runSettled(registry, COMMAND_IDS.savePageImage);
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "Webforge couldn't draw the page. Try again in a moment.",
        NOT_A_NOTICE,
      ),
    );

    toast.error.mockClear();
    toast.success.mockClear();
    api.savePage.mockResolvedValueOnce({ status: "canceled" });
    await runSettled(registry, COMMAND_IDS.savePagePdf);
    await vi.waitFor(() => expect(api.savePage).toHaveBeenCalledTimes(7));
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("logs a save or an open that failed, and says so once (#2596)", async () => {
    const { logged } = failureContexts();
    const { registry, api, tell } = setUp();
    api.savePage.mockRejectedValueOnce(new Error("gone"));
    await runSettled(registry, COMMAND_IDS.savePageImage);
    await vi.waitFor(() => expect(logged).toEqual(["preview.savePage"]));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "Webforge couldn't draw the page. Try again in a moment.",
      NOT_A_NOTICE,
    );
    expect(toast.success).not.toHaveBeenCalled();
    // Both saves are on again.
    await vi.waitFor(() => expect(registry.get(COMMAND_IDS.savePagePdf)?.enabled).not.toBe(false));

    toast.error.mockClear();
    api.open.mockRejectedValueOnce(new Error("gone"));
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() => expect(logged).toEqual(["preview.savePage", "preview.open"]));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "Webforge couldn't open the preview. Try again in a moment.",
    );
    expect(tell).not.toHaveBeenCalled();
    // An AI app waiting for the address hears that none follows.
    await vi.waitFor(() => expect(api.cancelNext).toHaveBeenCalledOnce());
  });

  it("only logs a failed call the person isn't waiting on (#2596)", async () => {
    const { logged } = failureContexts();
    const { registry, api, phoneState, edit, session, about, confirmCode } = setUp();
    // Declined at the code question: the AI app waiting for the preview's address is told.
    confirmCode.mockResolvedValueOnce({ go: false });
    api.cancelNext.mockRejectedValueOnce(new Error("gone"));
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() => expect(logged).toEqual(["preview.cancel"]));
    // The preview open, so the site's changes and the page shown are sent.
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() => expect(api.open).toHaveBeenCalledOnce());
    api.update.mockRejectedValueOnce(new Error("gone"));
    edit("Changed");
    api.show.mockRejectedValueOnce(new Error("gone"));
    session.showPage(about);
    // A phone preview that couldn't start shows in its dialog.
    api.phone.mockRejectedValueOnce(new Error("gone"));
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(phoneState.getState()).toEqual({ status: "failed" }));

    await vi.waitFor(() =>
      expect([...logged].sort()).toEqual([
        "preview.cancel",
        "preview.phone",
        "preview.show",
        "preview.update",
      ]),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says once that stopping the phone's preview failed, logs it once, and keeps its commands (#2611, #2596)", async () => {
    const { logged } = failureContexts();
    const { registry, api, phoneState } = setUp();
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeDefined());
    api.stopPhone.mockRejectedValueOnce(new Error("gone"));
    await runSettled(registry, COMMAND_IDS.stopPhonePreview);
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "Webforge couldn't stop the phone preview. Try again, or choose File › Close Site, which stops it.",
      ),
    );
    expect(logged).toEqual(["preview.stopPhone"]);
    // Stop can be tried again, and the address is still offered.
    expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeDefined();
    expect(registry.get(COMMAND_IDS.showPhonePreview)).toBeDefined();
    expect(phoneState.getState()).toMatchObject({ status: "ready" });
  });

  it("says so when the preview couldn't open", async () => {
    const { registry, api, tell } = setUp();
    api.open.mockResolvedValueOnce("failed");
    await runSettled(registry, COMMAND_IDS.preview);
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "Webforge couldn't open the preview. Try again in a moment.",
      ),
    );
    expect(tell).not.toHaveBeenCalled();
  });

  it("sends nothing until it's opened, then each change, at most one every 100 ms", async () => {
    const { registry, api, edit } = setUp();
    edit("Before");
    expect(api.update).not.toHaveBeenCalled();

    await runSettled(registry, COMMAND_IDS.preview);
    // A lone change goes at once.
    edit("One");
    expect(api.update.mock.calls.map(([, site]) => site.snapshot.name)).toEqual(["One"]);
    // Those right after it wait, and go as one: the last.
    edit("Two");
    edit("Three");
    expect(api.update).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(PREVIEW_UPDATE_MS);
    expect(api.update.mock.calls.map(([, site]) => site.snapshot.name)).toEqual(["One", "Three"]);
    vi.advanceTimersByTime(PREVIEW_UPDATE_MS);
    expect(api.update).toHaveBeenCalledTimes(2);
  });

  it("follows the editor to the page shown", async () => {
    const { session, registry, api, about } = setUp();
    await runSettled(registry, COMMAND_IDS.preview);

    session.showPage(about);
    session.select(null);

    expect(api.show.mock.calls).toEqual([["services/about.html"]]);
  });

  it("sends an edit still waiting its turn before the page it goes to (#2881)", async () => {
    const { session, registry, api, edit, about } = setUp();
    await runSettled(registry, COMMAND_IDS.preview);
    edit("One");
    edit("Two");
    expect(api.update).toHaveBeenCalledOnce();

    session.showPage(about);
    expect(api.update.mock.calls.at(-1)?.[1].snapshot.name).toBe("Two");
    expect(api.update.mock.invocationCallOrder.at(-1)).toBeLessThan(
      api.show.mock.invocationCallOrder[0] ?? 0,
    );
    // Sent once, and the next edit still waits its turn after it.
    edit("Three");
    expect(api.update).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(PREVIEW_UPDATE_MS);
    expect(api.update).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(PREVIEW_UPDATE_MS * 2);
    expect(api.update).toHaveBeenCalledTimes(3);
  });

  it("shows the phone's address, or why there is none", async () => {
    const { registry, api, phoneState } = setUp();
    expect(registry.get(COMMAND_IDS.previewOnPhone)).toMatchObject({
      label: "Preview on Phone…",
      menu: "file",
    });

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() =>
      expect(phoneState.getState()).toEqual({
        status: "ready",
        url: "http://192.168.1.23:5002/x/",
      }),
    );
    expect(api.phone.mock.calls[0]?.[2]).toBe("index.html");

    const offline = setUp({ status: "offline" });
    await runSettled(offline.registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(offline.phoneState.getState()).toEqual({ status: "offline" }));

    const failing = setUp();
    failing.api.phone.mockRejectedValueOnce(new Error("IPC failed"));
    await runSettled(failing.registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(failing.phoneState.getState()).toEqual({ status: "failed" }));
  });

  it("offers Stop Phone Preview while a phone can open it, which stops it (3.2)", async () => {
    const { registry, api, phoneState } = setUp();
    expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeUndefined();

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() =>
      expect(registry.get(COMMAND_IDS.stopPhonePreview)).toMatchObject({
        label: "Stop Phone Preview",
        menu: "file",
      }),
    );
    // Asked again while on: still one.
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(api.phone).toHaveBeenCalledTimes(2));

    registry.run(COMMAND_IDS.stopPhonePreview);
    await vi.waitFor(() => expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeUndefined());
    expect(api.stopPhone).toHaveBeenCalledOnce();
    expect(phoneState.getState()).toEqual({ status: "closed" });
    // A stop that worked says nothing more: the cue going is the result.
    expect(toast.error).not.toHaveBeenCalled();

    // No network: nothing to stop.
    const offline = setUp({ status: "offline" });
    await runSettled(offline.registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(offline.phoneState.getState()).toEqual({ status: "offline" }));
    expect(offline.registry.get(COMMAND_IDS.stopPhonePreview)).toBeUndefined();
  });

  it("shows the running preview's address again, without starting it again (#1438)", async () => {
    const { registry, api, phoneState, phoneStopped } = setUp();
    expect(registry.get(COMMAND_IDS.showPhonePreview)).toBeUndefined();
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(phoneState.getState().status).toBe("ready"));
    const address = phoneState.getState();
    // The dialog closed, the preview still on: the title bar's cue shows it again.
    phoneState.setState({ status: "closed" }, true);
    expect(registry.get(COMMAND_IDS.showPhonePreview)).toMatchObject({
      label: "Show Phone Preview…",
    });
    expect(registry.get(COMMAND_IDS.showPhonePreview)?.menu).toBeUndefined();
    registry.run(COMMAND_IDS.showPhonePreview);
    expect(phoneState.getState()).toEqual(address);
    // Nothing taken or started again.
    expect(api.phone).toHaveBeenCalledOnce();

    // Gone with the preview, however it stops.
    phoneStopped();
    expect(registry.get(COMMAND_IDS.showPhonePreview)).toBeUndefined();
  });

  it("says so when main stopped the phone's preview by itself, and takes its address away (S9)", async () => {
    const { registry, phoneState, phoneStopped, phoneStoppedListeners, remove } = setUp();
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(phoneState.getState().status).toBe("ready"));

    phoneStopped();
    expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeUndefined();
    expect(phoneState.getState()).toEqual({ status: "closed" });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "Phone preview stopped: no phone used it for 10 minutes, or this computer left its Wi-Fi. Choose Preview on Phone again for a new address.",
    );
    remove();
    expect(phoneStoppedListeners.size).toBe(0);
  });

  it("leaves the dialog closed when it was closed while the preview started", async () => {
    const { registry, phoneState } = setUp();
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    phoneState.setState({ status: "closed" }, true);
    await vi.runAllTimersAsync();
    expect(phoneState.getState()).toEqual({ status: "closed" });
  });

  it("stops following once removed", async () => {
    const { registry, api, edit, remove } = setUp();
    await runSettled(registry, COMMAND_IDS.preview);
    remove();

    edit("After");
    expect(api.update).not.toHaveBeenCalled();
    expect(registry.get(COMMAND_IDS.preview)).toBeUndefined();
  });
});

describe("Preview on Phone's late answers (#2581)", () => {
  const first: PhoneAddress = { status: "ready", url: "http://192.168.1.23:5002/first/" };
  const second: PhoneAddress = { status: "ready", url: "http://192.168.1.23:5002/second/" };

  /** Main's answer to each run of the phone's preview, held until the test settles it. */
  function heldRuns(api: ReturnType<typeof setUp>["api"]) {
    const runs: PromiseWithResolvers<PhoneAddress>[] = [];
    api.phone.mockImplementation(() => {
      const run = Promise.withResolvers<PhoneAddress>();
      runs.push(run);
      return run.promise;
    });
    return runs;
  }
  const settle = () => flush(10);

  it("shows nothing of a run closed on in the next opening, and the next run's address once it comes", async () => {
    const { registry, api, phoneState } = setUp();
    const runs = heldRuns(api);

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    expect(phoneState.getState()).toEqual({ status: "starting" });
    // Closed while it starts, as its dialog closes, then opened again.
    phoneState.setState({ status: "closed" }, true);
    await runSettled(registry, COMMAND_IDS.previewOnPhone);

    runs[0]?.reject(new Error("couldn't listen"));
    await settle();
    expect(phoneState.getState()).toEqual({ status: "starting" });

    runs[1]?.resolve(second);
    await settle();
    expect(phoneState.getState()).toEqual(second);
    expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeDefined();
  });

  it("keeps a dialog closed during its run closed, while the title bar says a phone can open it", async () => {
    const { registry, api, phoneState } = setUp();
    const runs = heldRuns(api);

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    phoneState.setState({ status: "closed" }, true);
    runs[0]?.resolve(first);
    await settle();

    expect(phoneState.getState()).toEqual({ status: "closed" });
    expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeDefined();
  });

  it("shows a run started after Stop Phone Preview", async () => {
    const { registry, api, phoneState } = setUp(first);

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(phoneState.getState()).toEqual(first));
    await runSettled(registry, COMMAND_IDS.stopPhonePreview);
    await vi.waitFor(() => expect(phoneState.getState()).toEqual({ status: "closed" }));

    api.phone.mockResolvedValueOnce(second);
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await vi.waitFor(() => expect(phoneState.getState()).toEqual(second));
  });

  it("gives the phone's commands the latest run's address, not one it overtook that answers after", async () => {
    const { registry, api, phoneState } = setUp();
    const runs = heldRuns(api);

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    runs[1]?.resolve(second);
    await settle();
    runs[0]?.resolve(first);
    await settle();

    phoneState.setState({ status: "closed" }, true);
    await runSettled(registry, COMMAND_IDS.showPhonePreview);
    expect(phoneState.getState()).toEqual(second);
  });

  it("stops listening to the phone's dialog once removed, and a run under way then sets nothing", async () => {
    const { registry, api, phoneState, remove, listening } = setUp();
    const runs = heldRuns(api);
    expect(listening()).toBe(1);

    await runSettled(registry, COMMAND_IDS.previewOnPhone);
    remove();
    expect(listening()).toBe(0);
    phoneState.setState({ status: "closed" }, true);
    runs[0]?.resolve(first);
    await settle();

    expect(phoneState.getState()).toEqual({ status: "closed" });
    // Nor puts the phone's commands back.
    expect(registry.get(COMMAND_IDS.stopPhonePreview)).toBeUndefined();
    expect(registry.get(COMMAND_IDS.showPhonePreview)).toBeUndefined();
  });
});

describe("saving a page, followed and cancelled (#2909)", () => {
  /** Save Page as PDF run, and main's side of it: how far it has come, and its answer. */
  async function saving() {
    const made = setUp();
    const { promise, resolve, reject } = Promise.withResolvers<SavePageResult>();
    made.api.savePage.mockReturnValueOnce(promise);
    await runSettled(made.registry, COMMAND_IDS.savePagePdf);
    const operationId = made.api.savePage.mock.calls[0]?.[3] ?? "";
    /** Lets promises answer, and `ms` go by. */
    const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
    return {
      ...made,
      operationId,
      wait,
      reached: async (progress: SavePageProgress) => {
        made.saveReached(operationId, progress);
        await wait();
      },
      answer: async (result: SavePageResult) => {
        resolve(result);
        await wait();
      },
      fail: async () => {
        reject(new Error("gone"));
        await wait();
      },
      /** The notice as it was last put up. */
      notice: () => {
        const [title, options] = toast.loading.mock.lastCall ?? [];
        return { title, ...options };
      },
      /** Whether both saves can be chosen. */
      bothOn: () =>
        [COMMAND_IDS.savePageImage, COMMAND_IDS.savePagePdf].every(
          (id) => made.registry.get(id)?.enabled !== false,
        ),
    };
  }

  it("shows no notice over the dialog; then, after a second, how far the save has come", async () => {
    const { reached, wait, notice, saveReached } = await saving();
    await wait(60_000);
    // Another save's progress isn't this one's.
    saveReached("99999999-9999-4999-8999-999999999999", { stage: "drawing" });
    await wait(LOADING_DELAY_MS);
    expect(toast.loading).not.toHaveBeenCalled();

    await reached({ stage: "starting" });
    await wait(LOADING_DELAY_MS - 1);
    expect(toast.loading).not.toHaveBeenCalled();
    await wait(1);
    expect(notice()).toMatchObject({
      title: "Saving the page…",
      description: "Getting ready",
      action: { label: "Cancel" },
    });
    await reached({ stage: "images", done: 11, total: 60 });
    expect(notice().description).toBe("Preparing image 12 of 60");
    await reached({ stage: "drawing" });
    expect(notice().description).toBe("Drawing the page");
  });

  it("puts the outcome in the notice's place, with no Cancel left on it", async () => {
    const saved = await saving();
    await saved.reached({ stage: "starting" });
    await saved.wait(LOADING_DELAY_MS);
    const { id } = saved.notice();
    expect(id).toBeDefined();
    await saved.answer({ status: "saved", fileName: "About.pdf", cut: false });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Saved “About.pdf”", {
      id,
      action: null,
      description: "The page as Preview shows it, 375 pixels wide.",
    });
    expect(saved.saveListeners.size).toBe(0);

    const failed = await saving();
    await failed.reached({ stage: "starting" });
    await failed.wait(LOADING_DELAY_MS);
    await failed.answer({ status: "failed", reason: "not-allowed" });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "Webforge isn't allowed to save there. Choose another folder.",
      { id: failed.notice().id, action: null, description: null },
    );
  });

  it("cancels its own save, says it's stopping, then goes, with nothing else said", async () => {
    const { api, reached, answer, wait, notice, operationId, bothOn } = await saving();
    await reached({ stage: "drawing" });
    await wait(LOADING_DELAY_MS);
    const { id, action } = notice();
    action.onClick({ preventDefault: () => undefined });
    expect(api.cancelSavePage).toHaveBeenCalledExactlyOnceWith(operationId);
    expect(notice()).toMatchObject({ title: "Cancelling…", id, description: null, action: null });
    expect(bothOn()).toBe(false);

    await answer({ status: "canceled" });
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith(id);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(bothOn()).toBe(true);
  });

  it.each([
    [
      "saved",
      { status: "saved", fileName: "About.pdf", cut: false },
      { success: ["Saved “About.pdf”"], error: [] },
    ],
    [
      "failed",
      { status: "failed", reason: "draw" },
      {
        success: [],
        error: ["Webforge couldn't make the PDF. Try again, or save the page as an image."],
      },
    ],
    ["cancelled", { status: "canceled" }, { success: [], error: [] }],
    [
      "a call that throws",
      undefined,
      { success: [], error: ["Webforge couldn't draw the page. Try again in a moment."] },
    ],
  ] as const)(
    "over within a second (%s), says its own words once and shows no notice, then or later",
    async (_ending, result, said) => {
      const { reached, answer, fail, wait, bothOn } = await saving();
      await reached({ stage: "starting" });
      await wait(LOADING_DELAY_MS / 2);
      if (result === undefined) await fail();
      else await answer(result);
      const titles = (told: typeof toast.error) => told.mock.calls.map(([title]) => title);
      expect({ success: titles(toast.success), error: titles(toast.error) }).toEqual(said);
      await wait(2 * LOADING_DELAY_MS);
      expect(toast.loading).not.toHaveBeenCalled();
      expect(bothOn()).toBe(true);
    },
  );
});
