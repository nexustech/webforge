import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type NodeDoc, newId, type SiteDoc } from "@webforge/model";
import { testComponent, testImage, testNode } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreviewApi, VersionPreviewResult } from "../../shared/ipc/preview.js";
import type { ProjectResult } from "../../shared/ipc/project.js";
import type { VersionSummary, VersionsApi } from "../../shared/ipc/versions.js";
import { starterSite } from "../../shared/starter-site.js";
import { setFailureLog } from "../log.js";
import { endSiteOpening, openSiteWith } from "../start/index.js";
import { sessionWith } from "../testing/fixtures.js";
import { failureContexts } from "../testing/log-watch.test-helper.js";
import { createVersionActions } from "./version-actions.js";

// What the person is told: notices, and a progress notice while something is under way.
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast,
}));
const workingNotice = vi.hoisted(() =>
  vi.fn((_message: string, _options?: { after?: number }) => () => undefined),
);
vi.mock("../editor/working-notice.js", () => ({ workingNotice }));

const SESSION_ID = "5d1c6e2a-3b4f-4c5d-8e9f-0a1b2c3d4e5f";
const HOSTILE = '<p>Hi<script>alert(1)</script><img src="x" onerror="alert(1)"></p>';

const summary = (fields: Partial<VersionSummary> = {}): VersionSummary => ({
  id: "0b6c8f8e-9a1d-4c2e-8f3a-5d7b9c1e2f40",
  name: "Before the menu",
  reason: "manual",
  createdAt: "2026-11-06T10:05:00.000Z",
  bytes: 1024,
  ...fields,
});

/** Main's `versions` calls, each answering as it would for a site that saves. */
function fakeVersions(overrides: Partial<VersionsApi> = {}) {
  return {
    list: vi.fn(async () => ({ status: "ok" as const, versions: [], bytes: 0 })),
    save: vi.fn(async () => ({ status: "saved" as const, version: summary() })),
    update: vi.fn<VersionsApi["update"]>(async () => ({ status: "updated" })),
    delete: vi.fn(async () => ({ status: "deleted" as const })),
    readSite: vi.fn<VersionsApi["readSite"]>(async () => ({ status: "not-found" })),
    addPicture: vi.fn<VersionsApi["addPicture"]>(async () => ({ status: "added" })),
    onSaved: vi.fn<VersionsApi["onSaved"]>(() => () => undefined),
    openAsNewSite: vi.fn<VersionsApi["openAsNewSite"]>(async () => ({ status: "canceled" })),
    cleanUp: vi.fn<VersionsApi["cleanUp"]>(async () => ({ status: "cleaned", freedBytes: 0 })),
    ...overrides,
  } satisfies VersionsApi;
}

function setUp(
  versions = fakeVersions(),
  site: SiteDoc = starterSite(),
  opens: VersionPreviewResult = { status: "opened" },
) {
  const session = sessionWith(site);
  const preview = {
    openVersion: vi.fn<PreviewApi["openVersion"]>(async () => opens),
  };
  const flush = vi.spyOn(session, "flush");
  const list = {
    state: undefined as never,
    refresh: vi.fn(async () => undefined),
    dismissCleanUp: vi.fn(),
  };
  const working = vi.fn();
  workingNotice.mockImplementation(() => working);
  const restart = vi.fn();
  const republish = vi.fn();
  const showHistory = vi.fn();
  const actions = createVersionActions({
    versions,
    preview,
    sessionId: () => SESSION_ID,
    session,
    list,
    restart,
    republish,
    showHistory,
  });
  const doc = () => session.history.document.getState();
  return {
    actions,
    versions,
    preview,
    session,
    flush,
    list,
    working,
    restart,
    republish,
    showHistory,
    doc,
  };
}

/**
 * The open site, the starter site with an About page, and a version of it from before About was
 * added: its home page named otherwise, with rich text.
 */
function siteAndVersion() {
  const version = starterSite();
  const home = version.pages[version.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.title = "As it was";
  const text: NodeDoc = { type: "Text", props: { id: "t1", text: HOSTILE } };
  home.doc.content = [text];
  const site = starterSite();
  const about = newId("page");
  const starterHome = site.pages[site.homePageId];
  if (starterHome === undefined) throw new Error("no home page");
  site.pages[about] = { ...structuredClone(starterHome), id: about, slug: "about", title: "About" };
  site.pageOrder = [...site.pageOrder, about];
  return { site, version, about };
}

// An open that worked would start the window over, ending the wait; tests end it by hand (#1788).
afterEach(() => {
  endSiteOpening();
  vi.clearAllMocks();
});
describe("Version History's actions (4.6)", () => {
  it("saves the person's version by its name, once the canvas's edit has ended", async () => {
    const { actions, versions, flush, list, showHistory } = setUp();

    expect(await actions.save("Before the menu")).toBe(true);

    expect(flush).toHaveBeenCalledOnce();
    expect(versions.save).toHaveBeenCalledWith(SESSION_ID, {
      name: "Before the menu",
      reason: "manual",
    });
    expect(list.refresh).toHaveBeenCalledOnce();
    // It worked, and where the version is now, with a button there (#1740).
    expect(toast.success).toHaveBeenCalledWith(
      t("versionHistory.saved", { name: "Before the menu" }),
      {
        description: t("versionHistory.savedNext"),
        action: { label: t("versionHistory.savedOpen"), onClick: showHistory },
      },
    );
  });

  it("says why a version wasn't saved", async () => {
    const readOnly = setUp(
      fakeVersions({ save: async () => ({ status: "failed", reason: "read-only" }) }),
    );
    expect(await readOnly.actions.save("Mine")).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(t("versionHistory.readOnly"));

    const thrown = setUp(
      fakeVersions({
        save: async () => {
          throw new Error("gone");
        },
      }),
    );
    expect(await thrown.actions.save("Mine")).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(t("versionHistory.saveFailed"));
  });

  it.each(["not-saved", "no-answer"] as const)(
    "says why the latest changes stopped a version, a restore and Clean Up (%s, #3018)",
    async (reason) => {
      const words = reason === "not-saved" ? "notSaved" : "noAnswer";
      const { site, version } = siteAndVersion();
      const { actions, session } = setUp(
        fakeVersions({
          readSite: async () => ({ status: "ok", site: version }),
          save: async () => ({ status: "failed", reason }),
          cleanUp: async () => ({ status: "failed", reason }),
        }),
        site,
      );

      expect(await actions.save("Mine")).toBe(false);
      expect(toast.error).toHaveBeenLastCalledWith(t(`versionHistory.${words}.save`));
      expect(await actions.restore(summary())).toBe(false);
      expect(toast.error).toHaveBeenLastCalledWith(t(`versionHistory.${words}.restore`));
      expect(session.history.entries()).toEqual([]);
      expect(await actions.cleanUp()).toBe(false);
      expect(toast.error).toHaveBeenLastCalledWith(t(`versionHistory.${words}.cleanUp`));
    },
  );

  it("restores a version as one undo step, after a version of the site as it is now (F-SITE-4)", async () => {
    const { site, version, about: gone } = siteAndVersion();
    const order: string[] = [];
    const { actions, session, doc, working } = setUp(
      fakeVersions({
        readSite: async () => {
          order.push("read");
          return { status: "ok", site: version };
        },
        save: async (_id, request) => {
          // The version before the restore holds the site as it was.
          order.push(`${request.reason}: ${String(doc().pages[gone] !== undefined)}`);
          return { status: "saved", version: summary({ reason: request.reason }) };
        },
      }),
      site,
    );
    session.showPage(gone);
    const before = doc();

    expect(await actions.restore(summary())).toBe(true);

    expect(order).toEqual(["read", "before-restore: true"]);
    // Said once it has taken a second, until the site is swapped (#1745).
    expect(workingNotice).toHaveBeenCalledWith(
      t("versionHistory.restoring", { name: "Before the menu" }),
      { after: LOADING_DELAY_MS },
    );
    expect(working).toHaveBeenCalledOnce();
    const home = doc().pages[doc().homePageId];
    expect(home?.title).toBe("As it was");
    // Its rich text as this Webforge stores it (S23).
    expect(home?.doc.content).toEqual([{ type: "Text", props: { id: "t1", text: "<p>Hi</p>" } }]);
    expect(doc().pages[gone]).toBeUndefined();
    // The page shown is gone, so the home page is shown.
    expect(session.ui.getState().pageId).toBe(doc().homePageId);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      t("versionHistory.history.restored", { name: "Before the menu" }),
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      t("versionHistory.restored", { name: "Before the menu" }),
    );

    session.history.undo();
    expect(doc()).toEqual(before);
  });

  it("restores a version with the rich text above and below a Blog's posts cleaned (#2826)", async () => {
    const { site, version } = siteAndVersion();
    const blogOf = (html: string) => {
      const text = (id: string) => testNode("Text", id, { text: html });
      return { blog: { id: "blog", design: { before: [text("b")], after: [text("a")] } } } as never;
    };
    version.collections = blogOf(HOSTILE);
    const { actions, doc } = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: version }) }),
      site,
    );

    expect(await actions.restore(summary())).toBe(true);

    expect(doc().collections).toEqual(blogOf("<p>Hi</p>"));
  });

  it("restores unasked with a notice that offers Undo, in place of its success (#2543)", async () => {
    const { site, version } = siteAndVersion();
    const { actions, session, doc } = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: version }) }),
      site,
    );
    const announced: unknown[] = [];
    session.onEntryAdded((_entry, _kind, announcement) => announced.push(announcement));
    const before = doc();

    expect(await actions.restore(summary(), { unasked: true })).toBe(true);

    expect(announced).toEqual([
      expect.objectContaining({
        message: t("versionHistory.history.restored", { name: "Before the menu" }),
        unasked: true,
      }),
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    session.history.undo();
    expect(doc()).toEqual(before);
  });

  it("previews a version's site as it was, its rich text cleaned, at the page shown (F-SITE-4)", async () => {
    const { site, version } = siteAndVersion();
    const { actions, preview, session } = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: version }) }),
      site,
    );

    expect(await actions.preview(summary())).toBe(true);

    const [sessionId, content, page] = preview.openVersion.mock.calls[0] ?? [];
    expect(sessionId).toBe(SESSION_ID);
    expect(page).toBe("index.html");
    expect(JSON.stringify(content)).toContain("As it was");
    expect(JSON.stringify(content)).not.toContain("<script>");
    expect(toast.error).not.toHaveBeenCalled();
    // Nothing of the site changes.
    expect(session.history.entries()).toEqual([]);
  });

  it("reads a version with the components of its own it had, which the site may not have now (C1)", async () => {
    const { site, version } = siteAndVersion();
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      place: "section",
      fields: { blurb: { kind: "richtext", label: "Blurb" } },
      defaults: {},
    });
    version.components = { [card.id]: card };
    const home = version.pages[version.homePageId];
    home?.doc.content.push({ type: card.type, props: { id: "c1", blurb: HOSTILE } });
    const { actions, versions, preview, doc } = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: version }) }),
      site,
    );
    /** The component's rich text as a build of the version gets it, in its snapshot. */
    const blurbIn = (content: unknown) =>
      JSON.stringify(content).match(/"id":"c1","blurb":("(?:[^"\\]|\\.)*")/)?.[1];

    // Its rich text cleaned by its own fields (S23), as an opened file's is: the open site's list
    // lacks the component, so its rich text would reach the build as the file has it. (Its pictures
    // can't show which list read it yet: a build leaves out a component it can't draw, C4.)
    expect(await actions.preview(summary())).toBe(true);
    expect(blurbIn(preview.openVersion.mock.calls[0]?.[1])).toBe('"<p>Hi</p>"');
    expect(await actions.addPicture("v1", version.homePageId)).toBe(true);
    expect(blurbIn(vi.mocked(versions.addPicture).mock.calls[0]?.[2])).toBe('"<p>Hi</p>"');
    expect(await actions.restore(summary())).toBe(true);
    expect(doc().pages[doc().homePageId]?.doc.content.at(-1)).toEqual({
      type: card.type,
      props: { id: "c1", blurb: "<p>Hi</p>" },
    });
  });

  it("gives a saved version its picture, from its own site at the page shown, and lists it again (#1561)", async () => {
    const { site, version, about } = siteAndVersion();
    const { actions, versions, list, session } = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: version }) }),
      site,
    );

    // The page shown as it was saved, the home page: the version's own home page, as it was then.
    expect(await actions.addPicture("v1", version.homePageId)).toBe(true);
    const calls = vi.mocked(versions.addPicture).mock.calls;
    const [sessionId, id, content, page] = calls[0] ?? [];
    expect([sessionId, id, page]).toEqual([SESSION_ID, "v1", "index.html"]);
    expect(JSON.stringify(content)).toContain("As it was");
    expect(JSON.stringify(content)).not.toContain("<script>");
    expect(list.refresh).toHaveBeenCalledOnce();

    // A page the version didn't have yet: its home page instead.
    expect(await actions.addPicture("v1", about)).toBe(true);
    expect(calls[1]?.[3]).toBe("index.html");
    expect(toast.error).not.toHaveBeenCalled();
    expect(session.history.entries()).toEqual([]);
  });

  it("adds no picture, and says nothing, when the version can't be read or its picture drawn (#1561)", async () => {
    const { version } = siteAndVersion();
    const gone = setUp();
    expect(await gone.actions.addPicture("v1", version.homePageId)).toBe(false);
    expect(gone.versions.addPicture).not.toHaveBeenCalled();

    const undrawn = setUp(
      fakeVersions({
        readSite: async () => ({ status: "ok", site: version }),
        addPicture: vi.fn<VersionsApi["addPicture"]>(async () => ({
          status: "failed",
          reason: "draw",
        })),
      }),
    );
    expect(await undrawn.actions.addPicture("v1", version.homePageId)).toBe(false);

    const broken = setUp(
      fakeVersions({
        readSite: async () => {
          throw new Error("gone");
        },
      }),
    );
    expect(await broken.actions.addPicture("v1", version.homePageId)).toBe(false);

    // A site that can't be made into a page to draw: false, never a rejection.
    const unmade = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: {} as SiteDoc }) }),
    );
    expect(await unmade.actions.addPicture("v1", version.homePageId)).toBe(false);
    expect(unmade.versions.addPicture).not.toHaveBeenCalled();

    for (const { list } of [gone, undrawn, broken, unmade]) {
      expect(toast.error).not.toHaveBeenCalled();
      expect(list.refresh).not.toHaveBeenCalled();
    }
  });

  it("says when a version can't be previewed", async () => {
    const { site, version } = siteAndVersion();
    const failed = setUp(
      fakeVersions({ readSite: async () => ({ status: "ok", site: version }) }),
      site,
      { status: "failed", reason: "not-opened" },
    );
    expect(await failed.actions.preview(summary())).toBe(false);
    // Said once (#2596).
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.previewFailed"));

    toast.error.mockClear();
    const gone = setUp();
    expect(await gone.actions.preview(summary())).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.unreadable.gone"));
    expect(gone.preview.openVersion).not.toHaveBeenCalled();
  });

  it.each([
    [
      { reason: "image-too-tall", image: "menu" },
      "This version can't be previewed: the image “Full menu.png” is too tall. An image can be up to 16,383 pixels tall. Restore the version, then crop the image in Media, or replace it with a shorter one.",
    ],
    [
      { reason: "unreadable-image", image: "menu" },
      "This version can't be previewed: the image “Full menu.png” is larger than 50 megapixels, or its file is damaged. Restore the version, then replace the image in Media.",
    ],
    [
      { reason: "reserved-name", page: "Aux" },
      "This version can't be previewed: Windows keeps the name of the page “Aux”, or its folder's, for itself. Restore the version, then rename the page in the Pages panel.",
    ],
  ] as const)(
    "names what in the version stops its preview, and says to restore it (#2882): %o",
    async (failure, words) => {
      const { site, version } = siteAndVersion();
      // Only the version has the picture: the open site's has gone.
      const menu = testImage("menu", {
        fileName: "Full menu.png",
        mimeType: "image/png",
        width: 640,
        height: 20_000,
      });
      const withMenu: SiteDoc = { ...version, media: { [menu.id]: menu } };
      const { actions } = setUp(
        fakeVersions({ readSite: async () => ({ status: "ok", site: withMenu }) }),
        site,
        { status: "failed", ...failure },
      );
      expect(await actions.preview(summary())).toBe(false);
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(words);
    },
  );

  it.each([
    [{ status: "not-found" } as const, t("versionHistory.unreadable.gone")],
    [
      { status: "unreadable", reason: "newer-format" } as const,
      t("versionHistory.unreadable.newer"),
    ],
    [
      { status: "unreadable", reason: "older-format" } as const,
      t("versionHistory.unreadable.older"),
    ],
    [{ status: "unreadable", reason: "invalid" } as const, t("versionHistory.unreadable.invalid")],
    [{ status: "failed", reason: "unknown" } as const, t("versionHistory.unreadable.invalid")],
  ])("restores nothing from a version that doesn't read (%o)", async (read, message) => {
    const { actions, versions, session, working } = setUp(
      fakeVersions({ readSite: async () => read }),
    );

    expect(await actions.restore(summary())).toBe(false);
    // Its notice goes, whatever happened.
    expect(working).toHaveBeenCalledOnce();

    expect(toast.error).toHaveBeenCalledWith(message);
    expect(versions.save).not.toHaveBeenCalled();
    expect(session.history.entries()).toEqual([]);
  });

  it("restores nothing when the site as it is now can't be saved first", async () => {
    const { site, version } = siteAndVersion();
    const { actions, session } = setUp(
      fakeVersions({
        readSite: async () => ({ status: "ok", site: version }),
        save: async () => ({ status: "failed", reason: "unknown" }),
      }),
      site,
    );

    expect(await actions.restore(summary())).toBe(false);

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.restore.notSaved"));
    expect(session.history.entries()).toEqual([]);
  });

  it("asks Publish to republish a version, by its id and the name the panel shows (4.6b)", () => {
    const { actions, republish, versions } = setUp();
    const version = summary({ name: "", reason: "daily" });

    actions.republish(version);

    expect(republish).toHaveBeenCalledWith({
      id: version.id,
      name: t("versionHistory.reason.daily"),
    });
    // Main reads the version as it publishes it: the window reads nothing here.
    expect(versions.readSite).not.toHaveBeenCalled();
  });

  it("renames a version, putting back the name it was saved with for that one or none (#1484)", async () => {
    const { actions, versions, list, doc } = setUp();
    const before = summary({ name: "Before deleting 3 pages", reason: "before-site-wide" });
    const site = doc();

    expect(await actions.rename(before, "  The old menu ")).toBe(true);
    expect(versions.update).toHaveBeenLastCalledWith(SESSION_ID, before.id, {
      name: "The old menu",
    });
    expect(list.refresh).toHaveBeenCalled();

    const renamed = { ...before, renamed: "The old menu" };
    await actions.rename(renamed, "Before deleting 3 pages");
    expect(versions.update).toHaveBeenLastCalledWith(SESSION_ID, before.id, { name: "" });
    await actions.rename(renamed, "");
    expect(versions.update).toHaveBeenLastCalledWith(SESSION_ID, before.id, { name: "" });

    // The name it has, or none for one with no name of the person's: nothing to send.
    vi.mocked(versions.update).mockClear();
    expect(await actions.rename(renamed, "The old menu")).toBe(true);
    expect(await actions.rename(before, "")).toBe(true);
    expect(await actions.rename(before, "Before deleting 3 pages")).toBe(true);
    expect(versions.update).not.toHaveBeenCalled();

    // No notice, and no undo step: the row shows it, and the site didn't change.
    expect(toast.success).not.toHaveBeenCalled();
    expect(doc()).toBe(site);
  });

  it("keeps a version and stops, and says when the site is read-only or it went wrong (#1494)", async () => {
    const versions = fakeVersions();
    const { actions } = setUp(versions);
    const daily = summary({ name: "", reason: "daily" });

    expect(await actions.keep(daily, true)).toBe(true);
    expect(versions.update).toHaveBeenLastCalledWith(SESSION_ID, daily.id, { kept: true });

    // Each said once (#2596).
    vi.mocked(versions.update).mockResolvedValueOnce({ status: "failed", reason: "read-only" });
    expect(await actions.keep(daily, false)).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.readOnly.change"));

    toast.error.mockClear();
    vi.mocked(versions.update).mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    expect(await actions.rename(daily, "Spring")).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.updateFailed"));

    toast.error.mockClear();
    vi.mocked(versions.update).mockRejectedValueOnce(new Error("gone"));
    expect(await actions.keep(daily, true)).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.updateFailed"));

    // One gone meanwhile is as good as done: the list, read again, shows it gone.
    vi.mocked(versions.update).mockResolvedValueOnce({ status: "not-found" });
    expect(await actions.keep(daily, true)).toBe(true);
  });

  it("deletes a version, and says so", async () => {
    const { actions, versions, list } = setUp();
    const version = summary({ name: "", reason: "daily" });

    expect(await actions.remove(version)).toBe(true);

    expect(versions.delete).toHaveBeenCalledWith(SESSION_ID, version.id);
    expect(list.refresh).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith(
      t("versionHistory.deleted", { name: t("versionHistory.reason.daily") }),
    );

    const failed = setUp(
      fakeVersions({ delete: async () => ({ status: "failed", reason: "unknown" }) }),
    );
    expect(await failed.actions.remove(version)).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.deleteFailed"));
  });

  it("opens a version as a new site named after both, and starts the window over with it (P5)", async () => {
    const opened: ProjectResult = {
      status: "opened",
      project: {
        sessionId: SESSION_ID,
        name: "Bakery (Before the menu)",
        fileName: "Bakery (Before the menu).wforge",
        formatVersion: 2,
        syncService: null,
      },
    };
    const { actions, versions, restart, doc } = setUp(
      fakeVersions({ openAsNewSite: vi.fn(async () => opened) }),
    );

    await actions.openAsNewSite(summary());

    const site = doc().settings.general.name;
    expect(versions.openAsNewSite).toHaveBeenCalledWith(
      SESSION_ID,
      summary().id,
      t("versionHistory.newSiteName", { site, version: "Before the menu" }),
    );
    expect(restart).toHaveBeenCalledOnce();
  });

  it("opens a version as a new site only when no other open is going, as every open (#1788)", async () => {
    const versions = fakeVersions();
    const { actions } = setUp(versions);
    // Another open, from the start screen or a menu, still going.
    let answer: (result: ProjectResult) => void = () => undefined;
    const other = openSiteWith(() => new Promise((resolve) => (answer = resolve)), vi.fn());

    await actions.openAsNewSite(summary());
    expect(versions.openAsNewSite).not.toHaveBeenCalled();

    answer({ status: "canceled" });
    await other;
    await actions.openAsNewSite(summary());
    expect(versions.openAsNewSite).toHaveBeenCalledOnce();
  });

  it("opens nothing when the person cancels, and says why when it fails", async () => {
    const canceled = setUp();
    await canceled.actions.openAsNewSite(summary());
    expect(canceled.restart).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    const gone = setUp(
      fakeVersions({ openAsNewSite: async () => ({ status: "failed", reason: "not-found" }) }),
    );
    await gone.actions.openAsNewSite(summary());
    expect(gone.restart).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.openFailed.gone"));
  });

  it("saves a version before each confirmed change to every page, and one before the first unasked theme change (A21)", async () => {
    const save = vi.fn<VersionsApi["save"]>(async () => ({ status: "saved", version: summary() }));
    const { actions } = setUp(fakeVersions({ save }));
    const deletePage = {
      action: "Delete page 'About'?",
      confirm: "Delete Page",
      destructive: false,
      affectedPages: 6,
    };
    const cardStyle = {
      action: "Changed card style",
      confirm: "Changed card style",
      destructive: false,
      affectedPages: 6,
    };

    // An AI app's plan names its own (S26).
    const plan = {
      action: "Allow Claude to make these changes: Build the site?",
      confirm: "Allow",
      destructive: false,
      affectedPages: 6,
      version: "Before Claude's changes: Build the site",
    };

    await actions.beforeSiteWide(deletePage, { asked: true });
    await actions.beforeSiteWide(deletePage, { asked: true });
    await actions.beforeSiteWide(cardStyle, { asked: false });
    await actions.beforeSiteWide(cardStyle, { asked: false });
    await actions.beforeSiteWide(plan, { asked: true });

    expect(save.mock.calls.map(([, request]) => request)).toEqual([
      {
        name: t("versionHistory.beforeAction", { action: "Delete Page" }),
        reason: "before-site-wide",
      },
      {
        name: t("versionHistory.beforeAction", { action: "Delete Page" }),
        reason: "before-site-wide",
      },
      { name: t("versionHistory.beforeThemeChanges"), reason: "before-site-wide" },
      { name: "Before Claude's changes: Build the site", reason: "before-site-wide" },
    ]);
  });

  it("takes a version main skips, one from moments ago holding the site, as saved", async () => {
    const { actions, list } = setUp(fakeVersions({ save: async () => ({ status: "skipped" }) }));
    const deletePage = {
      action: "Delete page 'About'?",
      confirm: "Delete Page",
      destructive: false,
      affectedPages: 6,
    };

    await actions.beforeSiteWide(deletePage, { asked: true });

    expect(list.refresh).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("holds a second unasked theme change until the first one's version is saved", async () => {
    let saveFirst: (result: Awaited<ReturnType<VersionsApi["save"]>>) => void = () => undefined;
    const save = vi.fn<VersionsApi["save"]>(
      () =>
        new Promise((resolve) => {
          saveFirst = resolve;
        }),
    );
    const { actions } = setUp(fakeVersions({ save }));
    const cardStyle = {
      action: "Changed card style",
      confirm: "Changed card style",
      destructive: false,
      affectedPages: 6,
    };

    let secondDone = false;
    const first = actions.beforeSiteWide(cardStyle, { asked: false });
    const second = actions.beforeSiteWide(cardStyle, { asked: false }).then(() => {
      secondDone = true;
    });
    await Promise.resolve();
    expect(secondDone).toBe(false);

    saveFirst({ status: "saved", version: summary() });
    await Promise.all([first, second]);
    expect(secondDone).toBe(true);
    expect(save).toHaveBeenCalledOnce();
  });

  it("cleans up, saying it's working until it's done, and how much it gave back (P3)", async () => {
    const { actions, versions, flush, list, working } = setUp(
      fakeVersions({
        cleanUp: vi.fn<VersionsApi["cleanUp"]>(async () => ({
          status: "cleaned",
          freedBytes: 3_145_728,
        })),
      }),
    );

    expect(await actions.cleanUp()).toBe(true);

    expect(flush).toHaveBeenCalledOnce();
    expect(versions.cleanUp).toHaveBeenCalledWith(SESSION_ID);
    expect(workingNotice).toHaveBeenCalledWith(t("versionHistory.cleaningUp"));
    expect(working).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith(t("versionHistory.cleanedUp", { size: "3.1 MB" }));
    expect(list.refresh).toHaveBeenCalledOnce();
  });

  it("says when Clean up had nothing to give back, or couldn't clean up", async () => {
    const nothing = setUp();
    await nothing.actions.cleanUp();
    expect(toast.success).toHaveBeenCalledWith(t("versionHistory.nothingToCleanUp"));

    const failed = setUp(
      fakeVersions({ cleanUp: async () => ({ status: "failed", reason: "unknown" }) }),
    );
    expect(await failed.actions.cleanUp()).toBe(false);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.cleanUpFailed"));
    expect(failed.working).toHaveBeenCalledOnce();
  });

  describe("a call to main that failed (#2596)", () => {
    afterEach(() => setFailureLog(undefined));
    const gone = () => Promise.reject(new Error("gone"));

    it.each([
      [
        "save",
        "versions.save",
        t("versionHistory.saveFailed"),
        (actions: ReturnType<typeof setUp>["actions"]) => actions.save("Before"),
      ],
      [
        "update",
        "versions.update",
        t("versionHistory.updateFailed"),
        (actions: ReturnType<typeof setUp>["actions"]) => actions.keep(summary(), true),
      ],
      [
        "delete",
        "versions.delete",
        t("versionHistory.deleteFailed"),
        (actions: ReturnType<typeof setUp>["actions"]) => actions.remove(summary()),
      ],
      [
        "cleanUp",
        "versions.cleanUp",
        t("versionHistory.cleanUpFailed"),
        (actions: ReturnType<typeof setUp>["actions"]) => actions.cleanUp(),
      ],
      [
        "readSite",
        "versions.readSite",
        t("versionHistory.unreadable.invalid"),
        (actions: ReturnType<typeof setUp>["actions"]) => actions.preview(summary()),
      ],
    ] as const)("%s: logged once as %s, and said once", async (call, context, said, act) => {
      const { logged } = failureContexts();
      const { actions, list } = setUp(fakeVersions({ [call]: vi.fn(gone) }));
      expect(await act(actions)).toBe(false);
      expect(logged).toEqual([context]);
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(said);
      expect(toast.success).not.toHaveBeenCalled();
      // Clean Up lists the versions again whatever happened; the others only once main answered.
      expect(list.refresh).toHaveBeenCalledTimes(call === "cleanUp" ? 1 : 0);
    });

    it("previewing: logged once, and said once", async () => {
      const { logged } = failureContexts();
      const { site, version } = siteAndVersion();
      const { actions, preview } = setUp(
        fakeVersions({ readSite: vi.fn(async () => ({ status: "ok" as const, site: version })) }),
        site,
      );
      preview.openVersion.mockImplementationOnce(gone);
      expect(await actions.preview(summary())).toBe(false);
      expect(logged).toEqual(["versions.preview"]);
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(t("versionHistory.previewFailed"));
    });

    it("a picture: logged, and nothing said", async () => {
      const { logged } = failureContexts();
      const { version } = siteAndVersion();
      const { actions, list } = setUp(
        fakeVersions({
          readSite: vi.fn(async () => ({ status: "ok" as const, site: version })),
          addPicture: vi.fn(gone),
        }),
      );
      expect(await actions.addPicture(summary().id, version.homePageId)).toBe(false);
      expect(logged).toEqual(["versions.addPicture"]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(list.refresh).not.toHaveBeenCalled();
    });
  });

  it("tries the theme changes' version again when it couldn't be saved", async () => {
    const save = vi
      .fn<VersionsApi["save"]>()
      .mockResolvedValueOnce({ status: "failed", reason: "unknown" })
      .mockResolvedValue({ status: "saved", version: summary() });
    const { actions } = setUp(fakeVersions({ save }));
    const cardStyle = {
      action: "Changed card style",
      confirm: "Changed card style",
      destructive: false,
      affectedPages: 6,
    };

    await actions.beforeSiteWide(cardStyle, { asked: false });
    await actions.beforeSiteWide(cardStyle, { asked: false });
    await actions.beforeSiteWide(cardStyle, { asked: false });

    expect(save).toHaveBeenCalledTimes(2);
  });
});
