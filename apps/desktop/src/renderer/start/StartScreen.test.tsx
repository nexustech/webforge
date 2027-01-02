// @vitest-environment happy-dom

import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LOADING_DELAY_MS, toast } from "@webforge/editor-ui";
import { focusByKey } from "@webforge/editor-ui/testing";
import { t } from "@webforge/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BriefOutcome, SiteBrief } from "../../shared/ipc/ai.js";
import type { AppApi } from "../../shared/ipc/app.js";
import type { McpApi, McpStatus } from "../../shared/ipc/mcp.js";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import type { NewSiteRequest } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import type { UpdateStatus } from "../../shared/ipc/updates.js";
import type { ProjectResult, RecentSite } from "../../shared/ipc-contract.js";
import { FAKE_STATUS } from "../testing/fake-assistant.js";
import { LONG_NAMES } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { endSiteOpening, siteChosen } from "./open-site.js";
import { StartScreen } from "./StartScreen.js";

const info = { name: "Webforge", version: "1.0.0" };
const project = {
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
};
const bakery: RecentSite = {
  id: "a".repeat(32),
  name: "Rosa's Bakery",
  fileName: "Rosa's Bakery.wforge",
  folder: "Sites",
  lastOpened: "2026-10-20T09:00:00.000Z",
  lastEdited: "2026-10-21T09:30:00.000Z",
  thumbnail: "data:image/jpeg;base64,/9j/",
  missing: false,
  pinned: false,
  open: false,
};
const florist: RecentSite = {
  ...bakery,
  id: "b".repeat(32),
  name: "Florist",
  fileName: "Florist.wforge",
  lastEdited: null,
  thumbnail: null,
};
const gone: RecentSite = { ...florist, id: "c".repeat(32), name: "Old site", missing: true };

let container: HTMLDivElement;
let root: Root;
let flushRequests: ReturnType<typeof vi.fn<AppApi["onFlushRequest"]>>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushRequests = vi.fn<AppApi["onFlushRequest"]>(() => () => undefined);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  // A site opened keeps the window waiting until it starts over, which `restart` here doesn't do.
  endSiteOpening();
});

function api(recent: RecentSite[], result: ProjectResult = { status: "opened", project }) {
  return {
    create: vi.fn(async (_request: NewSiteRequest) => result),
    open: vi.fn(async () => result),
    openZip: vi.fn(async () => result),
    listRecent: vi.fn(async () => recent),
    openRecent: vi.fn(async (_id: string) => result),
    pinRecent: vi.fn(async (_id: string, _pinned: boolean) => null),
    removeRecent: vi.fn(async (_id: string) => null),
    clearRecent: vi.fn(async () => null),
  };
}

/** The person's preferences, where the quick start asks for the tour (OB-1). */
const prefs = {
  get: vi.fn(async () => DEFAULT_PREFERENCES),
  set: vi.fn(async () => DEFAULT_PREFERENCES),
};

/** AI apps (F-AI-1), off and with none paired, as on a first start (#1244). */
const MCP_OFF: McpStatus = {
  enabled: false,
  address: null,
  moved: false,
  lost: false,
  apps: [],
  unlisted: false,
};
const mcp = {
  status: vi.fn(async () => MCP_OFF),
  setEnabled: vi.fn(async () => MCP_OFF),
  add: vi.fn(async () => ({ status: "off" as const })),
  seen: vi.fn(async () => null),
  setUnasked: vi.fn(async () => MCP_OFF),
  install: vi.fn(async () => ({ status: "opened" as const })),
  remove: vi.fn(async () => MCP_OFF),
} satisfies McpApi;
const clipboard = { copyText: vi.fn(async () => null) };

/** Whether main says Webforge closed unexpectedly (#1733): not, unless a test says otherwise. */
let crashed = false;
const crashNotice = {
  hasCrashNotice: vi.fn(async () => crashed),
  markCrashNoticeSeen: vi.fn(async () => null),
  openCrashReports: vi.fn(async () => true),
};

/** Whether the assistant is on, so the quick start asks about the business (QS-7): off, unless a test says otherwise. */
let assistantEnabled = false;
const assistant = { status: vi.fn(async () => ({ ...FAKE_STATUS, enabled: assistantEnabled })) };

/** The Help window, as the start screen opens it (5.4b). */
const helpWindow = { open: vi.fn(async () => true) };

/** Webforge's own update (0.5a): none, unless a test says otherwise. */
let updateStatus: UpdateStatus = { state: "idle" };
const updates = {
  status: vi.fn(async () => updateStatus),
  onStatus: vi.fn((_listener: (status: UpdateStatus) => void) => () => undefined),
};

async function render(
  project: ReturnType<typeof api>,
  restart = vi.fn(),
  templates: () => Promise<TemplateSummary[]> = async () => [],
  ai?: { onBrief: (open: BriefOpener) => () => void },
  failed?: string,
) {
  await act(async () =>
    root.render(
      <StartScreen
        info={info}
        preferences={DEFAULT_PREFERENCES}
        failed={failed}
        api={fakePreloadApi({
          project,
          templates: { list: templates },
          app: { onFlushRequest: flushRequests, ...crashNotice },
          help: helpWindow,
          prefs,
          updates,
          mcp,
          clipboard,
          assistant,
          ...(ai === undefined ? {} : { ai }),
        })}
        restart={restart}
        locale="en-GB"
      />,
    ),
  );
  return restart;
}

const button = (name: string) =>
  [...container.querySelectorAll("button")].find((element) => element.textContent?.includes(name));

/** What the start screen says while a site opens, from outside the inert screen (#1745). */
const openingStatus = () =>
  [...container.querySelectorAll('[role="status"]')].find(
    (status) => status.closest("main") === null,
  );

describe("StartScreen", () => {
  it("says why the site the window started with can't be shown, and offers another (#3162)", async () => {
    await render(api([]), vi.fn(), async () => [], undefined, "That site is damaged.");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("That site is damaged.");
    expect(alert.querySelector("button")?.textContent).toBe("Choose Another File…");
  });

  it("says an update is ready to install, as the editor does (0.5a)", async () => {
    updateStatus = { state: "downloaded", version: "1.2.0" };
    try {
      await render(api([]));
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain(
          "Webforge 1.2.0 is ready: it installs when you close Webforge.",
        ),
      );
      expect(updates.onStatus).toHaveBeenCalled();
    } finally {
      updateStatus = { state: "idle" };
      // Toasts are the page's, not the screen's: none may stay for the next test.
      act(() => toast.dismiss());
    }
  });

  it("says Webforge closed unexpectedly after a crash, with nothing to close first (#1733)", async () => {
    crashed = true;
    crashNotice.hasCrashNotice.mockClear();
    crashNotice.markCrashNoticeSeen.mockClear();
    try {
      await render(api([]));
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain(
          "Webforge closed unexpectedly. Check that your latest changes are in your site.",
        ),
      );
      expect(crashNotice.hasCrashNotice).toHaveBeenCalledOnce();
      // Told once it has shown, not before.
      expect(crashNotice.markCrashNoticeSeen).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: "Open Crash Reports Folder" })).toBeTruthy();
    } finally {
      crashed = false;
      act(() => toast.dismiss());
    }
  });

  it("opens Settings with Ctrl+, on the app's own parts, and shows a new appearance at once (#1016)", async () => {
    prefs.set.mockClear();
    await render(api([]));

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true }));
    });
    const dialog = await vi.waitFor(() => {
      const found = document.querySelector('[role="dialog"]');
      if (found === null) throw new Error("No Settings dialog");
      return found;
    });
    const tabs = [...dialog.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    // AI apps too, before any site exists (#1244).
    expect(tabs).toEqual(["Interface", "Devices", "Updates", "AI apps"]);

    const appearance = dialog.querySelector<HTMLSelectElement>("select");
    const save = [...dialog.querySelectorAll("button")].find((each) => each.textContent === "Save");
    if (appearance === null || save === undefined) throw new Error("No Appearance or Save");
    const user = userEvent.setup();
    await user.selectOptions(appearance, "light");
    await user.click(save);
    await vi.waitFor(() =>
      expect(prefs.set).toHaveBeenCalledWith(expect.objectContaining({ theme: "light" })),
    );
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("draws its toasts in the appearance it shows, light or dark, as it changes (#1970)", async () => {
    prefs.set.mockClear();
    // Same as my computer, which is light here.
    await render(api([]));
    try {
      act(() => {
        toast("Hello");
      });
      const toaster = () => document.querySelector("[data-sonner-theme]");
      await vi.waitFor(() => expect(toaster()?.getAttribute("data-sonner-theme")).toBe("light"));
      expect(document.documentElement.dataset.theme).toBe("light");

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true }));
      });
      const dialog = await vi.waitFor(() => {
        const found = document.querySelector('[role="dialog"]');
        if (found === null) throw new Error("No Settings dialog");
        return found;
      });
      const appearance = dialog.querySelector<HTMLSelectElement>("select");
      const save = [...dialog.querySelectorAll("button")].find(
        (each) => each.textContent === "Save",
      );
      if (appearance === null || save === undefined) throw new Error("No Appearance or Save");
      const user = userEvent.setup();
      await user.selectOptions(appearance, "dark");
      await user.click(save);
      await vi.waitFor(() => expect(toaster()?.getAttribute("data-sonner-theme")).toBe("dark"));
      expect(document.documentElement.dataset.theme).toBe("dark");
    } finally {
      act(() => toast.dismiss());
    }
  });

  it("opens AI apps from Settings before any site exists, to connect an app first (#1244)", async () => {
    mcp.status.mockClear();
    await render(api([]));

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: ",", ctrlKey: true }));
    });
    const user = userEvent.setup();
    const settings = await screen.findByRole("dialog", { name: "Settings" });
    await user.click(within(settings).getByRole("tab", { name: "AI apps" }));
    await user.click(within(settings).getByRole("button", { name: "Open AI Apps…" }));

    expect(await screen.findByRole("dialog", { name: "AI Apps" })).toBeTruthy();
    expect(mcp.status).toHaveBeenCalled();
  });

  it("answers save requests at once, having nothing to save", async () => {
    await render(api([]));

    const save = flushRequests.mock.calls[0]?.[0];
    await expect(save?.(true)).resolves.toEqual({ save: "saved", dialogHasChanges: false });
  });

  it("says when New Site is part-way through, which closing would lose (#3244)", async () => {
    await render(api([]));
    await act(async () => button("Choose a Template Yourself…")?.click());
    const save = flushRequests.mock.calls[0]?.[0];
    await expect(save?.(true)).resolves.toMatchObject({ dialogHasChanges: false });
    await userEvent.type(screen.getByRole("textbox", { name: "Site name" }), " two");
    await expect(save?.(true)).resolves.toEqual({ save: "saved", dialogHasChanges: true });
  });

  it("offers the quick start first, and says when there are no recent sites", async () => {
    const project = api([]);
    await render(project);

    expect(container.textContent).toContain("Get started");
    expect(container.textContent).toContain("Sites you open or create appear here.");
    // The quick start (QS-4): every step skipped makes the untitled Blank site.
    await act(async () => button("Start a Site…")?.click());
    const createSite = [...document.querySelectorAll("button")].find(
      (element) => element.textContent === "Create Site",
    );
    await act(async () => createSite?.click());
    expect(project.create).toHaveBeenCalledWith({
      name: "My site",
      theme: "light",
      business: {},
      pages: { leaveOut: [], recipes: [] },
    });
    // The site the quick start made opens with the tour offered (OB-1).
    expect(prefs.set).toHaveBeenCalledWith({
      onboarding: { ...DEFAULT_PREFERENCES.onboarding, tour: "offer" },
    });
  });

  it("offers New Site and Open, neither with the tour", async () => {
    const project = api([]);
    const restart = await render(project);
    prefs.set.mockClear();

    await act(async () => button("Choose a Template Yourself…")?.click());
    // New Site's dialog, in a portal on the body (2.14a).
    const create = [...document.querySelectorAll("button")].find(
      (element) => element.textContent === "Create",
    );
    await act(async () => create?.click());
    expect(project.create).toHaveBeenCalledWith({ name: "My site", theme: "light", business: {} });
    expect(restart).toHaveBeenCalled();
    // New Site's: no tour offered.
    expect(prefs.set).not.toHaveBeenCalled();
    endSiteOpening();
    await act(async () => button("Open a Site…")?.click());
    expect(project.open).toHaveBeenCalled();
  });

  it("says what you get on the first start, and opens its help page (UC-5, #1526)", async () => {
    helpWindow.open.mockClear();
    await render(api([]));
    const main = container.querySelector("main");
    for (const sentence of [
      "Your site is a file on your computer, and the website it makes works on any web host that serves files.",
      "Your work is saved as you go, and Undo and Version History take you back.",
      "AI helps only if you turn it on.",
    ]) {
      expect(main?.textContent).toContain(sentence);
    }
    await act(async () => button("What you get with Webforge")?.click());
    expect(helpWindow.open).toHaveBeenCalledWith({ page: "what-you-get" });
  });

  it("asks about the business while the assistant is on, and sends it with the site (QS-7)", async () => {
    assistantEnabled = true;
    try {
      const project = api([]);
      await render(project);
      await act(async () => button("Start a Site…")?.click());
      const about = [...document.querySelectorAll("textarea")].find(
        (each) => each.labels?.[0]?.textContent === "Tell us about your business",
      );
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
          about,
          "Sourdough and rye, baked in Leeds.",
        );
        about?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const createSite = [...document.querySelectorAll("button")].find(
        (element) => element.textContent === "Create Site",
      );
      await act(async () => createSite?.click());
      expect(project.create).toHaveBeenCalledWith(
        expect.objectContaining({ about: "Sourdough and rye, baked in Leeds." }),
      );
    } finally {
      assistantEnabled = false;
    }
  });

  it("still offers a Blank site when the templates can't be listed", async () => {
    const project = api([]);
    await render(project, vi.fn(), async () => {
      throw new Error("templates folder missing");
    });

    await act(async () => button("Choose a Template Yourself…")?.click());
    expect(document.body.textContent).toContain(t("newSite.templatesFailed"));
    const create = [...document.querySelectorAll("button")].find(
      (element) => element.textContent === "Create",
    );
    await act(async () => create?.click());
    expect(project.create).toHaveBeenCalledWith({ name: "My site", theme: "light", business: {} });
  });

  it("lists recent sites with thumbnail, file name and when they were edited or opened", async () => {
    await render(api([bakery, florist, gone]));

    const items = [...container.querySelectorAll("li")].map((item) => item.textContent);
    expect(items[0]).toContain("Rosa's Bakery");
    expect(items[0]).toContain("Edited 21 Oct 2026");
    expect(items[0]).toContain("Sites › Rosa's Bakery.wforge");
    expect(items[1]).toContain("Opened 20 Oct 2026");
    expect(items[2]).toContain("The file has been moved or deleted");
    expect(container.querySelector("li img")?.getAttribute("src")).toBe(bakery.thumbnail);
    expect(button("Old site")?.disabled).toBe(true);
  });

  it("opens a recent site and removes one from the list", async () => {
    const project = api([bakery, florist]);
    const restart = await render(project);

    await act(async () => button("Rosa's Bakery")?.click());
    expect(project.openRecent).toHaveBeenCalledWith(bakery.id);
    expect(restart).toHaveBeenCalled();

    const remove = container.querySelector<HTMLButtonElement>(
      '[aria-label="Remove “Florist” from the list"]',
    );
    // Main's list without it, which the screen reads again.
    project.listRecent.mockResolvedValue([bakery]);
    await act(async () => remove?.click());
    expect(project.removeRecent).toHaveBeenCalledWith(florist.id);
    expect(container.textContent).not.toContain("Florist.wforge");
  });

  it("opens one site at a time, the pressed card saying so after a second (#1745)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const sites = api([bakery, florist]);
      let finish: (result: ProjectResult) => void = () => undefined;
      sites.openRecent.mockImplementation(
        () =>
          new Promise<ProjectResult>((resolve) => {
            finish = resolve;
          }),
      );
      const restart = await render(sites);

      await act(async () => button("Rosa's Bakery")?.click());
      // A second press, on the same site or another, opens nothing more.
      await act(async () => button("Rosa's Bakery")?.click());
      await act(async () => button("Florist")?.click());
      expect(sites.openRecent).toHaveBeenCalledOnce();
      // The screen waits: nothing in it can be pressed meanwhile.
      expect(container.querySelector("main")?.hasAttribute("inert")).toBe(true);
      const card = container.querySelector('li[aria-busy="true"]');
      expect(card?.textContent).toContain("Rosa's Bakery");
      // Quick opens show nothing; a slow one says so on its card, and to a screen reader from
      // outside the inert screen, whose status was there, empty, from the start.
      expect(card?.querySelector('[role="status"]')?.textContent).toBe("");
      expect(openingStatus()?.textContent).toBe("");
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      expect(card?.querySelector('[role="status"]')?.textContent).toBe("Opening…");
      expect(openingStatus()?.textContent).toBe("Opening “Rosa's Bakery”…");

      await act(async () => finish({ status: "opened", project }));
      expect(restart).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is as it was after an open that fails, with the reason and the focus back (#1745)", async () => {
    const project = api([bakery], { status: "failed", reason: "newer-format" });
    await render(project);

    const card = button("Rosa's Bakery");
    card?.focus();
    await act(async () => card?.click());

    expect(container.querySelector("main")?.hasAttribute("inert")).toBe(false);
    expect(container.querySelector('li[aria-busy="true"]')).toBeNull();
    // The reason is said outside any inert screen, and the focus is back on the card.
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.closest("[inert]")).toBeNull();
    expect(document.activeElement).toBe(card);
    await act(async () => button("Rosa's Bakery")?.click());
    expect(project.openRecent).toHaveBeenCalledTimes(2);
  });

  it("puts the focus on Choose Another File… when a missing site leaves the list (#1745)", async () => {
    const project = api([bakery, florist], { status: "failed", reason: "not-found" });
    // Read again after the open, the list no longer has it.
    project.listRecent.mockResolvedValueOnce([bakery, florist]).mockResolvedValue([florist]);
    await render(project);

    const card = button("Rosa's Bakery");
    card?.focus();
    await act(async () => card?.click());

    expect(button("Rosa's Bakery")).toBeUndefined();
    expect(document.activeElement?.textContent).toBe("Choose Another File…");
  });

  it("moves no focus on a later change when the list read again after a failed open couldn't be read (#2008)", async () => {
    const project = api([bakery, florist], { status: "failed", reason: "not-found" });
    project.listRecent
      .mockResolvedValueOnce([bakery, florist])
      // Read again after the open: it can't be, so the list keeps what it showed.
      .mockRejectedValueOnce(new Error("Unreadable"))
      // Read again after the pin: the missing site has gone by then.
      .mockResolvedValue([florist]);
    await render(project);

    const card = button("Rosa's Bakery");
    card?.focus();
    await act(async () => card?.click());
    expect(button("Rosa's Bakery")).toBeDefined();

    // Later, with the focus nowhere, a change unrelated to that open: it moves no focus.
    (document.activeElement as HTMLElement | null)?.blur();
    const pin = container.querySelector<HTMLButtonElement>('[aria-label="Pin “Florist”"]');
    await act(async () => pin?.click());
    expect(button("Rosa's Bakery")).toBeUndefined();
    expect(document.activeElement).toBe(document.body);
  });

  it("hides an earlier message while a site opens, so the notice covers none of it (#1745)", async () => {
    const project = api([bakery], { status: "failed", reason: "newer-format" });
    await render(project);
    await act(async () => button("Rosa's Bakery")?.click());
    expect(container.querySelector('[role="alert"]')).not.toBeNull();

    project.open.mockImplementation(() => new Promise<ProjectResult>(() => undefined));
    await act(async () => button("Choose Another File…")?.click());

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("opens nothing else while a site opens, from File, Ctrl+O or Open… (#1745)", async () => {
    const sites = api([bakery, florist]);
    sites.openRecent.mockImplementation(() => new Promise<ProjectResult>(() => undefined));
    await render(sites);

    await act(async () => button("Rosa's Bakery")?.click());
    // Ctrl+O is File › Open Site… too: one command.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "o", ctrlKey: true }));
    });
    await act(async () => button("Open…")?.click());

    expect(sites.open).not.toHaveBeenCalled();
    expect(sites.openRecent).toHaveBeenCalledOnce();
  });

  it("says a site is opening over the dimmed screen once a file is chosen, never behind the dialog (#1745)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const sites = api([bakery]);
      sites.open.mockImplementation(() => new Promise<ProjectResult>(() => undefined));
      await render(sites);

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "o", ctrlKey: true }));
      });
      expect(sites.open).toHaveBeenCalledOnce();
      expect(container.querySelector("main")?.hasAttribute("inert")).toBe(true);
      // While the person chooses in main's dialog, nothing dims or says anything, however long.
      await act(async () => vi.advanceTimersByTime(5 * LOADING_DELAY_MS));
      expect(container.querySelector("aside")?.className).not.toContain("opacity-60");
      expect(openingStatus()?.textContent).toBe("");
      // Main says a file was chosen: now the ways in wait, dimmed, so they don't look as if they'd work.
      await act(async () => siteChosen());
      expect(container.querySelector("aside")?.className).toContain("opacity-60");
      expect(container.querySelector("main section")?.className).toContain("opacity-60");
      expect(openingStatus()?.textContent).toBe("");
      await act(async () => vi.advanceTimersByTime(LOADING_DELAY_MS));
      expect(openingStatus()?.textContent).toBe("Opening your site…");
      expect(openingStatus()?.className).not.toContain("sr-only");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when the list can't be changed, and changes nothing (#448 review)", async () => {
    const project = api([bakery, florist]);
    project.pinRecent.mockRejectedValueOnce(new Error("disk full"));
    await render(project);

    const pin = container.querySelector<HTMLButtonElement>('[aria-label="Pin “Florist”"]');
    await act(async () => pin?.click());

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "The list of recent sites couldn't be changed. Try again.",
    );
    expect(pin?.getAttribute("aria-pressed")).toBe("false");
  });

  it("names the release that opens a site from an early version (5.53)", async () => {
    await render(api([bakery], { status: "failed", reason: "older-format" }));

    await act(async () => button("Rosa's Bakery")?.click());

    expect(container.querySelector('main section [role="alert"] p')?.textContent).toBe(
      "This site was saved by an early version of Webforge, which this one can't open. In Webforge 0.6.0, open it and choose Save a Copy as ZIP…, then choose Open Site from ZIP… here.",
    );
  });

  it("says why a site couldn't be opened", async () => {
    await render(api([bakery], { status: "failed", reason: "newer-format" }));

    await act(async () => button("Rosa's Bakery")?.click());

    // In the main area, beside the recent sites, with a way to choose another file (#1167).
    const alert = container.querySelector('main section [role="alert"]');
    expect(alert?.querySelector("p")?.textContent).toBe(
      "This site was saved by a newer version of Webforge. Update Webforge to open it.",
    );
    expect(alert?.querySelector("button")?.textContent).toBe("Choose Another File…");
  });

  it("pins a site to the top of the list, and unpins it (2.14b)", async () => {
    const project = api([bakery, florist]);
    await render(project);
    project.listRecent.mockResolvedValueOnce([{ ...florist, pinned: true }, bakery]);

    // A toggle (APG): the same name pinned or not, pressed while pinned; the tooltip says what a
    // click does.
    const pin = () => container.querySelector<HTMLButtonElement>('[aria-label="Pin “Florist”"]');
    // Its tooltip, shown on the keyboard's focus (#1011).
    const tip = async () => {
      await act(async () => {
        const button = pin();
        if (button !== null) focusByKey(button);
      });
      const text = document.querySelector('[role="tooltip"]')?.textContent;
      await act(async () => pin()?.blur());
      return text;
    };
    expect(pin()?.getAttribute("aria-pressed")).toBe("false");
    expect(pin()?.hasAttribute("title")).toBe(false);
    expect(await tip()).toBe("Pin “Florist” to the top");
    await act(async () => pin()?.click());

    expect(project.pinRecent).toHaveBeenCalledWith(florist.id, true);
    const names = [...container.querySelectorAll("li")].map((item) => item.textContent);
    expect(names[0]).toContain("Florist");
    expect(pin()?.getAttribute("aria-pressed")).toBe("true");
    expect(await tip()).toBe("Unpin “Florist”");
    await act(async () => pin()?.click());
    expect(project.pinRecent).toHaveBeenLastCalledWith(florist.id, false);
  });

  it("searches the recent sites by name, file and folder (2.14b)", async () => {
    await render(api([bakery, { ...florist, folder: "Flowers" }, gone]));
    const search = container.querySelector<HTMLInputElement>('input[type="search"]');
    const type = (text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          search,
          text,
        );
        search?.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const shown = () => [...container.querySelectorAll("li")].map((item) => item.textContent);

    await type("ROSA");
    expect(shown()).toEqual([expect.stringContaining("Rosa's Bakery")]);
    await type("flowers");
    expect(shown()).toEqual([expect.stringContaining("Florist")]);
    await type("old site");
    expect(shown()).toEqual([expect.stringContaining("Old site")]);
    await type("cupcakes");
    expect(shown()).toEqual([]);
    expect(container.textContent).toContain("No site matches “cupcakes”.");
  });

  it("cuts a long folder first, and a long file's name only in its middle (#1767)", async () => {
    await render(
      api([
        {
          ...bakery,
          name: LONG_NAMES.site,
          folder: LONG_NAMES.folder,
          fileName: LONG_NAMES.fileName,
        },
      ]),
    );

    // The card's name holds the folder and the file whole, for a screen reader.
    const card = screen.getByRole("button", {
      name: (name) =>
        name.startsWith(LONG_NAMES.site) &&
        name.includes(`${LONG_NAMES.folder} › ${LONG_NAMES.fileName}`),
    });
    // The folder gives way, on its own: the file's name doesn't shrink for it.
    const folder = within(card).getByText(LONG_NAMES.folder);
    expect(folder.className).toContain("truncate");
    expect(folder.textContent).not.toContain(".wforge");
    const file = folder.parentElement?.lastElementChild;
    expect(file?.className).toContain("shrink-0");
    expect(file?.textContent).toContain(LONG_NAMES.fileName);
    // The file's .wforge, with what's before it, is in a part that never shrinks.
    const end = within(card).getByText("026.wforge");
    expect(end.className).toContain("shrink-0");
    expect(end.className).not.toContain("truncate");
  });

  /** A card for a site with a long name, its name cut short by hand: a test's page lays nothing out. */
  const longCard = async () => {
    await render(api([{ ...bakery, name: LONG_NAMES.site }]));
    const card = screen.getByRole("button", { name: /^Hightown Plumbing/ });
    const name = within(card).getByText(LONG_NAMES.site);
    expect(name.className).toContain("truncate");
    Object.defineProperty(name, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(name, "clientWidth", { configurable: true, value: 200 });
    return { card, name };
  };
  /** The card's one tooltip: the name, then where it is, so both can be read (#1731). */
  const WHOLE = `${LONG_NAMES.site}
Sites › Rosa's Bakery.wforge`;

  it("keeps a long site's name on one line, whole with its place on pointing at it (#1767, #1731)", async () => {
    const { name } = await longCard();
    await userEvent.setup().hover(name);
    expect((await screen.findByRole("tooltip")).textContent).toBe(WHOLE);
  });

  it("shows the card's tooltip on the keyboard's focus too, which reaches the card (#1731)", async () => {
    const { card } = await longCard();
    const user = userEvent.setup();
    for (let stops = 0; stops < 20 && document.activeElement !== card; stops++) await user.tab();
    expect(document.activeElement).toBe(card);
    expect((await screen.findByRole("tooltip")).textContent).toBe(WHOLE);
  });

  it("tries the app's example, named after it, without New Site's dialog (2.14b, PG-3)", async () => {
    const example: TemplateSummary = {
      id: "cafe",
      category: "food",
      example: true,
      pages: 2,
      pageList: [],
      theme: "bistro",
      thumbnail: null,
    };
    const project = api([]);
    const restart = await render(project, vi.fn(), async () => [
      { ...example, example: false },
      example,
    ]);

    await act(async () => button("Try an Example")?.click());

    expect(project.create).toHaveBeenCalledWith({
      name: "Café",
      theme: "bistro",
      template: "cafe",
    });
    expect(restart).toHaveBeenCalled();
  });

  it("offers no example when the app ships none", async () => {
    await render(api([]));

    expect(button("Try an Example")).toBeUndefined();
  });

  it("lists the help pages to start with, the shortcuts and the example on the Help tab, and runs them (2.14b, 5.4b)", async () => {
    const example: TemplateSummary = {
      id: "cafe",
      category: "food",
      example: true,
      pages: 2,
      pageList: [],
      theme: "light",
      thumbnail: null,
    };
    const project = api([]);
    await render(project, vi.fn(), async () => [example]);
    const help = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (tab) => tab.textContent === "Help",
    );

    await act(async () => {
      help?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    });
    const panel = container.querySelector('[role="tabpanel"][data-state="active"]');
    expect([...(panel?.querySelectorAll("li") ?? [])].map((item) => item.textContent)).toEqual([
      expect.stringContaining("Getting started"),
      expect.stringContaining("What you get with Webforge"),
      expect.stringContaining("Moving from another website builder"),
      expect.stringContaining("The editor"),
      expect.stringMatching(/^Keyboard shortcutsEach keyboard shortcut explained/),
      expect.stringContaining("Keyboard Shortcuts"),
      expect.stringContaining("Try an Example"),
    ]);

    // A help page opens in the Help window.
    const started = [...(panel?.querySelectorAll("button") ?? [])].find((each) =>
      each.textContent?.includes("Getting started"),
    );
    await act(async () => started?.click());
    expect(helpWindow.open).toHaveBeenCalledWith({ page: "getting-started" });

    const tryIt = [...(panel?.querySelectorAll("button") ?? [])].find((each) =>
      each.textContent?.includes("Try an Example"),
    );
    await act(async () => tryIt?.click());
    expect(project.create).toHaveBeenCalledWith(expect.objectContaining({ template: "cafe" }));
  });

  it("welcomes a first start with the ways in, each saying what it does (SC-3)", async () => {
    const example: TemplateSummary = {
      id: "cafe",
      category: "food",
      example: true,
      pages: 2,
      pageList: [],
      theme: "light",
      thumbnail: null,
    };
    const project = api([]);
    await render(project, vi.fn(), async () => [example]);

    expect(container.querySelector("h2")?.textContent).toBe("Get started");
    expect(container.textContent).toContain("Welcome to Webforge");
    // The cards, each a button, not the lines that say what you get (#1526).
    const choices = [...container.querySelectorAll('[role="tabpanel"] li')]
      .filter((item) => item.querySelector("button") !== null)
      .map((item) => item.textContent);
    expect(choices).toEqual([
      expect.stringContaining("Answer a few questions about your business"),
      expect.stringContaining("A finished example site"),
      expect.stringContaining("A site you've saved on this computer."),
    ]);
    const welcome = [...container.querySelectorAll<HTMLButtonElement>('[role="tabpanel"] button')];

    await act(async () =>
      welcome.find((each) => each.textContent?.includes("Open a Site"))?.click(),
    );
    expect(project.open).toHaveBeenCalled();
    // New Site one click away (QS-4).
    await act(async () => welcome.at(-1)?.click());
    expect(document.body.textContent).toContain("Start from scratch");
  });

  it("lists the recent sites instead of the welcome once there are some", async () => {
    await render(api([bakery]));

    expect(container.textContent).not.toContain("Welcome to Webforge");
    expect(container.querySelector('input[type="search"]')).not.toBeNull();
  });

  it("never shows the welcome to a returning user while their sites load (#456 review)", async () => {
    const project = api([]);
    let answer: (sites: RecentSite[]) => void = () => undefined;
    project.listRecent.mockReturnValueOnce(
      new Promise<RecentSite[]>((resolve) => {
        answer = resolve;
      }),
    );
    await render(project);

    // Main hasn't answered yet: neither the welcome nor the list.
    expect(container.textContent).not.toContain("Welcome to Webforge");
    expect(container.querySelector('input[type="search"]')).toBeNull();

    await act(async () => answer([bakery]));
    expect(container.textContent).not.toContain("Welcome to Webforge");
    expect(container.textContent).toContain("Rosa's Bakery.wforge");
  });

  /** The texts of the start screen's side buttons. */
  const sideButtons = () =>
    [...container.querySelectorAll("aside button")].map((b) => b.textContent);

  it("shows each way in once on a first start: the welcome's cards, none beside them (#1167)", async () => {
    await render(api([]));

    expect(container.textContent).toContain("Welcome to Webforge");
    expect(sideButtons()).toEqual([]);
  });

  it("shows the ways in beside the recent sites once there are some, and no cards (#1167)", async () => {
    await render(api([bakery]));

    expect(container.textContent).not.toContain("Welcome to Webforge");
    expect(sideButtons()).toEqual(
      expect.arrayContaining(["Start a Site…", "Choose a Template Yourself…", "Open a Site…"]),
    );
  });
  it("welcomes a first start whose list can't be read", async () => {
    const project = api([]);
    project.listRecent.mockRejectedValueOnce(new Error("unreadable"));
    await render(project);

    expect(container.textContent).toContain("Welcome to Webforge");
  });
});

/** How the window is handed an AI app's brief. */
type BriefOpener = (brief: SiteBrief, answer: (outcome: BriefOutcome) => Promise<void>) => void;

describe("an AI app's brief (4.12a, AIB-5)", () => {
  const trades: TemplateSummary = {
    id: "trades",
    category: "trades",
    example: false,
    pages: 3,
    pageList: [
      { id: "home", title: "Home", home: true, staysPage: false },
      { id: "services", title: "Services", home: false, staysPage: false },
      { id: "about", title: "About", home: false, staysPage: false },
    ],
    theme: "workshop",
    thumbnail: null,
  };
  const brief: SiteBrief = {
    businessType: "trades",
    businessKind: "AutoRepair",
    name: "Rapidfix Vehicle Repair",
    whatYouDo: "Servicing, MOTs and repairs",
    leaveOut: ["about"],
    colours: { colour: "#C62828" },
    phone: "01234 567890",
  };

  /** The start screen, with a brief to hand it: what it was answered, in order. */
  async function withBrief(result?: ProjectResult, handed: SiteBrief = brief) {
    let open: BriefOpener | undefined;
    const answers: string[] = [];
    const project = api([], result);
    const restart = vi.fn(() => answers.push("restart"));
    await render(project, restart, async () => [trades], {
      onBrief: (opener) => {
        open = opener;
        return () => undefined;
      },
    });
    const hand = async () =>
      act(async () => {
        open?.(handed, async (outcome) => {
          answers.push(outcome);
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    return { project, answers, hand };
  }

  const dialogButton = (name: string) =>
    [...document.querySelectorAll("[role=dialog] button")].find(
      (element) => element.textContent?.trim() === name,
    ) as HTMLButtonElement | undefined;

  it("opens the quick start filled in, and makes the site only when the person creates it", async () => {
    prefs.set.mockClear();
    const { project, answers, hand } = await withBrief();

    await hand();
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Start a Site");
    expect(project.create).not.toHaveBeenCalled();
    await act(async () => dialogButton("Create Site")?.click());

    await vi.waitFor(() => expect(answers).toEqual(["created", "restart"]));
    const request = project.create.mock.calls[0]?.[0];
    expect(request).toMatchObject({
      name: "Rapidfix Vehicle Repair",
      template: "trades",
      business: {
        description: "Servicing, MOTs and repairs",
        phone: "01234 567890",
        businessType: "trades",
        businessKind: "AutoRepair",
      },
      pages: { leaveOut: ["about"], recipes: [] },
    });
    expect(request?.themeTokens).toBeDefined();
    // No tour offered over the site the app goes on to build (#1246): Help › Take the Tour has it.
    expect(prefs.set).not.toHaveBeenCalled();
  });

  it.each([
    ["kept", undefined, "Bold and simple."],
    ["replaced", "Calm.", "Calm."],
    ["cleared", "", undefined],
  ])(
    "sends the app's style brief %s, never as a paragraph for the assistant's draft, though it's on (#2773)",
    async (_, typed, sent) => {
      assistantEnabled = true;
      try {
        const { project, hand } = await withBrief(undefined, {
          ...brief,
          styleBrief: "Bold and simple.",
        });
        await hand();
        const area = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Style brief/ });
        expect(area.value).toBe("Bold and simple.");
        if (typed !== undefined) fireEvent.change(area, { target: { value: typed } });
        // Back on the first step, no paragraph is asked for: the app goes on to write the words.
        for (let step = 0; step < 3; step++) await act(async () => dialogButton("Back")?.click());
        expect(document.querySelector("[role=dialog]")?.textContent).toContain(
          "What kind of business is it?",
        );
        expect(document.querySelector("[role=dialog]")?.textContent).not.toContain(
          "Tell us about your business",
        );
        await act(async () => dialogButton("Create Site")?.click());

        await vi.waitFor(() => expect(project.create).toHaveBeenCalled());
        const request = project.create.mock.calls[0]?.[0];
        expect(request?.styleBrief).toBe(sent);
        expect(request).not.toHaveProperty("about");
      } finally {
        assistantEnabled = false;
      }
    },
  );

  it("answers declined when the person closes it, and makes nothing", async () => {
    const { project, answers, hand } = await withBrief();

    await hand();
    await act(async () => dialogButton("Cancel")?.click());

    expect(answers).toEqual(["declined"]);
    expect(project.create).not.toHaveBeenCalled();
  });

  it("stays when the site couldn't be made, until the person cancels, and answers busy meanwhile", async () => {
    const failed = await withBrief({ status: "failed", reason: "newer-format" });
    await failed.hand();
    await failed.hand();
    expect(failed.answers).toEqual(["busy"]);
    await act(async () => dialogButton("Create Site")?.click());

    // It can still be made (#3162).
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')?.textContent).toBe(
        t("site.openFailed.newer"),
      ),
    );
    expect(failed.answers).toEqual(["busy"]);
    await act(async () => dialogButton("Cancel")?.click());
    expect(failed.answers).toEqual(["busy", "declined"]);
  });
});
