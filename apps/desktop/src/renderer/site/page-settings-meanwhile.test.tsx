// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, toast, useForm, whenOffToasts } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import {
  type CollectionId,
  collectionOf,
  keptAddressesOf,
  type MediaId,
  type PageId,
  pageFile,
  type SiteDoc,
  siteDocSchema,
  slugAfterRename,
  slugify,
} from "@webforge/model";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import { undoReachesSite } from "../editor/dialog-keys.js";
import type { EditorSession } from "../editor/editor-session.js";
import { installStepNotices } from "../editor/lost-links-notice.js";
import { createCommandRegistry } from "../shell/commands.js";
import { openedDialog } from "../shell/opened-dialog.test-helper.js";
import { createPanelRegistry } from "../shell/panels.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { editPage, ownDrawingsForTest, PHOTO, sessionWith } from "../testing/fixtures.js";
import { linkedButton } from "../testing/linked-site.js";
import { sitePanelDepsForTest } from "../testing/site-fixtures.js";
import { insertBlog } from "./blog-actions.js";
import { changesOf, pageSettingsSpec, pageValues } from "./PageSettingsDialog.js";
import { addPage, changePageSettings, deletePage, renamePage } from "./page-actions.js";
import { pageRemovedNotice } from "./page-removed-notice.js";
import { createPageSettings, registerPageSettingsCommand } from "./page-settings-command.js";
import { registerSitePanel } from "./register-site-panel.js";

// Page Settings open while the page changes, or goes, as when an AI app works on the site (#3126).

afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
});

const user = userEvent.setup({ delay: null });

/** Both ways Page Settings opens: the window's command, and the Pages panel's page menu. */
const WAYS = ["command", "panel"] as const;

/** An About page with its Page Settings open, `way`, on a site `published` or not, after `before`. */
async function opened(
  way: (typeof WAYS)[number] = "command",
  published = false,
  before: (session: EditorSession, about: PageId) => void = () => undefined,
) {
  const session = sessionWith();
  const about = addPage(session, "About");
  if (about === null) throw new Error("not added");
  before(session, about);
  session.showPage(about);
  const site = () => session.history.document.getState();
  const steps = () => session.history.entries().map((entry) => entry.label);
  const draw = (content: React.ReactNode) =>
    render(
      <>
        {content}
        <Toaster theme="dark" />
      </>,
    );
  let drawn: ReturnType<typeof render>;
  let stop: () => void;
  if (way === "command") {
    const commands = createCommandRegistry();
    const windowDialogs = createWindowDialogs();
    stop = registerPageSettingsCommand(commands, session, {
      windowDialogs,
      published: () => published,
      pageSettings: createPageSettings(session),
    });
    drawn = draw(<WindowDialogs registry={windowDialogs} />);
    act(() => void commands.run("page.settings"));
  } else {
    const panels = createPanelRegistry();
    const publishedYear = createStore<number | undefined>(() => (published ? 2026 : undefined));
    stop = registerSitePanel(panels, session, sitePanelDepsForTest({ publishedYear }));
    const SitePanel = panels.list()[0]?.component;
    if (SitePanel === undefined) throw new Error("not registered");
    drawn = draw(<SitePanel />);
    // The page's row, not the Menu's under it.
    const pages = within(screen.getByRole("list", { name: "Pages" }));
    await user.click(pages.getByRole("button", { name: t("pages.actions", { name: "About" }) }));
    await user.click(await screen.findByRole("menuitem", { name: t("pageSettings.open") }));
  }
  const dialog = await openedDialog("Settings for “About”");
  const tick = (name: string) => user.click(dialog.getByRole("checkbox", { name }));
  const retitle = async (title: string) => {
    const field = dialog.getByRole("textbox", { name: "Title" });
    await user.clear(field);
    await user.type(field, title);
  };
  const save = () => user.click(dialog.getByRole("button", { name: "Save" }));
  return {
    session,
    about,
    site,
    page: () => site().pages[about],
    steps,
    dialog,
    tick,
    retitle,
    save,
    unmount: () => drawn.unmount(),
    /** As the site closes. */
    stop,
  };
}

const HIDE_HEADER = t("pageSettings.hideHeader");

describe("Page Settings saved on a page that changed meanwhile (#3126)", () => {
  it.each(WAYS)("keeps a rename, description and Hide in menu made since (%s)", async (way) => {
    const { session, about, page, steps, tick, save } = await opened(way);
    act(() => {
      renamePage(session, about, "Fresh bread");
      editPage(session, about, (changed) => {
        changed.settings.description = "Baked daily";
        changed.settings.hideFromNavigation = true;
      });
    });
    await tick(HIDE_HEADER);
    await save();

    expect(page()).toMatchObject({
      title: "Fresh bread",
      slug: "fresh-bread",
      settings: { description: "Baked daily", hideFromNavigation: true, hideHeader: true },
    });
    // The person's own step: undoing it leaves the other's.
    expect(steps().at(-1)).toBe("Changed page settings");
    act(() => void session.history.undo());
    expect(page()).toMatchObject({
      title: "Fresh bread",
      settings: { description: "Baked daily", hideHeader: false },
    });
  });

  it("adds no step when nothing was changed, nor when a title was typed and put back", async () => {
    const first = await opened();
    act(() => renamePage(first.session, first.about, "Fresh bread"));
    const before = first.steps();
    await first.save();
    expect(first.page()?.title).toBe("Fresh bread");
    expect(first.steps()).toEqual(before);
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();

    const second = await opened();
    act(() => renamePage(second.session, second.about, "Fresh bread"));
    await second.retitle("Our story");
    // A space left after it is tidied away, so it isn't a change.
    await second.retitle("About ");
    await second.save();
    expect(second.page()?.title).toBe("Fresh bread");
  });

  it("keeps the person's where both changed it, and what an Undo left where they didn't", async () => {
    const { session, about, page, retitle, tick, save } = await opened();
    act(() => editPage(session, about, (changed) => (changed.settings.description = "Earlier")));
    act(() => renamePage(session, about, "Fresh bread"));
    await retitle("Our story");
    await tick(HIDE_HEADER);
    act(() => {
      session.history.undo();
      session.history.undo();
    });
    await save();

    expect(page()).toMatchObject({ title: "Our story", slug: "our-story" });
    expect(page()?.settings).not.toHaveProperty("description");
  });

  it("drops no address visitors have used when both renamed a published page", async () => {
    const kept = async (rename: (way: Awaited<ReturnType<typeof opened>>) => void) => {
      const way = await opened("command", true);
      act(() => rename(way));
      await way.retitle("Our story");
      await way.save();
      const found = [
        way.page()?.slug,
        keptAddressesOf(way.site()).map(({ from, page }) => [from, page === way.about]),
      ];
      cleanup();
      return found;
    };
    // The app kept the old address.
    expect(await kept((way) => renamePage(way.session, way.about, "Fresh bread", true))).toEqual([
      "our-story",
      [
        ["about.html", true],
        ["fresh-bread.html", true],
      ],
    ]);
    // It didn't, and said so: Save neither adds to that nor undoes it.
    expect(await kept((way) => renamePage(way.session, way.about, "Fresh bread"))).toEqual([
      "our-story",
      [["fresh-bread.html", true]],
    ]);
    // It changed the title alone: the file no longer follows it.
    expect(
      await kept((way) => editPage(way.session, way.about, (page) => (page.title = "Fresh bread"))),
    ).toEqual(["about", []]);
  });
});

describe("Page Settings of a page that goes meanwhile (#3126)", () => {
  /** The step's own notices too, as the window shows them, so this one is in front of them. */
  const stepNotices = (session: EditorSession) => {
    const stop = installStepNotices(session, ownDrawingsForTest(session), {
      show: (message, options) => toast(message, options),
      dismiss: (id) => toast.dismiss(id),
      whenOff: whenOffToasts,
    });
    stops.push(stop);
  };
  const stops: (() => void)[] = [];
  afterEach(() => act(() => stops.splice(0).forEach((stop) => void stop())));

  /** The notice in front, once it says `words`. */
  const front = async (words: string) =>
    await waitFor(() => {
      const shown = document.querySelector<HTMLElement>('[data-sonner-toast][data-front="true"]');
      if (shown === null || !shown.textContent?.includes(words)) throw new Error("not in front");
      return shown;
    });
  const undoIn = (notice: HTMLElement) =>
    within(notice).queryByRole("button", { name: t("editor.undo") });
  /** Whether it stays until it's closed. */
  const stays = (notice: HTMLElement) => notice.querySelector("[data-close-button]") !== null;
  const gone = (text: string) => waitFor(() => expect(screen.queryByText(text)).toBeNull());

  const CLOSED = t("pageSettings.closed");
  const NOT_SAVED = t("pageSettings.closedNotSaved");
  const GONE = t("pageSettings.pageGone", { page: "About" });

  it.each(WAYS)("closes for good, and offers the delete's Undo in front (%s)", async (way) => {
    const { session, about, page, retitle } = await opened(way);
    stepNotices(session);
    await retitle("Our story");
    expect(undoReachesSite(document)).toBe(false);
    act(() => deletePage(session, about));

    const notice = await front(NOT_SAVED);
    // The keys' Undo is the site's again too (#3262).
    expect(undoReachesSite(document)).toBe(true);
    expect(notice.textContent).toContain("Deleted page “About”");
    expect(stays(notice)).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    const undo = undoIn(notice);
    if (undo === null) throw new Error("no Undo in front");
    await user.click(undo);
    // The page back: its settings don't open again by themselves, and no notice says it's gone.
    expect(page()?.title).toBe("About");
    expect(screen.queryByRole("dialog")).toBeNull();
    await gone(NOT_SAVED);
  });

  it("says only that it closed, for a while, when nothing was changed or it was put back", async () => {
    for (const putBack of [false, true]) {
      const { session, about, retitle } = await opened();
      stepNotices(session);
      if (putBack) {
        await retitle("Our story");
        await retitle("About");
      }
      act(() => deletePage(session, about));
      const notice = await front(CLOSED);
      expect(undoIn(notice)).not.toBeNull();
      expect(stays(notice)).toBe(false);
      expect(screen.queryByText(NOT_SAVED)).toBeNull();
      act(() => void toast.dismiss());
      cleanup();
    }
  });

  it("says a tick alone wasn't saved", async () => {
    const { session, about, tick } = await opened();
    await tick(HIDE_HEADER);
    act(() => deletePage(session, about));
    expect(stays(await front(NOT_SAVED))).toBe(true);
  });

  it("offers Undo only while the delete is the newest step, and goes once the page is back", async () => {
    const { session, about, tick, site } = await opened();
    await tick(HIDE_HEADER);
    act(() => deletePage(session, about));
    expect(undoIn(await front(NOT_SAVED))).not.toBeNull();

    act(() => renamePage(session, site().homePageId, "Welcome"));
    expect(undoIn(await front(NOT_SAVED))).toBeNull();
    act(() => void session.history.undo());
    expect(undoIn(await front(NOT_SAVED))).not.toBeNull();
    act(() => void session.history.undo());
    await gone(NOT_SAVED);
  });

  it("undoes nothing once the click has ended a text edit, a later step", async () => {
    const { session, about, page, tick, site } = await opened();
    await tick(HIDE_HEADER);
    act(() => deletePage(session, about));
    const undo = undoIn(await front(NOT_SAVED));
    if (undo === null) throw new Error("no Undo in front");
    stops.push(session.onFlush(() => renamePage(session, site().homePageId, "Typed")));
    await user.click(undo);
    expect(site().pages[site().homePageId]?.title).toBe("Typed");
    expect(page()).toBeUndefined();
    expect(undoIn(await front(NOT_SAVED))).toBeNull();
  });

  it("offers no Undo when the page went by one, and goes when it's redone", async () => {
    const { session, tick } = await opened();
    stepNotices(session);
    await tick(HIDE_HEADER);
    act(() => void session.history.undo());
    const notice = await front(GONE);
    expect(notice.textContent).toContain(t("pageSettings.notSaved"));
    expect(undoIn(notice)).toBeNull();
    act(() => void session.history.redo());
    await gone(GONE);
  });

  it("cuts a long page name when the page went by an Undo", async () => {
    const session = sessionWith();
    const title = "Everything you could want to know about our seasonal opening hours";
    const notice = pageRemovedNotice(session);
    stops.push(notice.dispose);
    render(<Toaster theme="dark" />);
    act(() => notice.tell({ id: "gone" as PageId, title }, true));
    const shown = (await front("is no longer on your site")).textContent;
    expect(shown).toContain("“Everything you could want to…”");
    expect(shown).not.toContain("seasonal");
  });

  it("names no delete that was undone before the page went by an Undo", async () => {
    const { session, tick } = await opened("command", false, (made, page) => {
      deletePage(made, page);
      made.history.undo();
    });
    await tick(HIDE_HEADER);
    act(() => void session.history.undo());
    expect((await front(GONE)).textContent).not.toContain("Deleted page");
  });

  it("leaves the notice of the links to the page to be read once it's closed", async () => {
    const { session, about, tick, site } = await opened();
    stepNotices(session);
    act(() =>
      editPage(session, site().homePageId, (home) => {
        home.doc.content.push(linkedButton("to-about", about));
      }),
    );
    await tick(HIDE_HEADER);
    act(() => deletePage(session, about));
    const notice = await front(NOT_SAVED);
    const close = notice.querySelector<HTMLElement>("[data-close-button]");
    if (close === null) throw new Error("no close button");
    await user.click(close);
    await gone(NOT_SAVED);
    const links = await front("1 link no longer goes to the right place");
    expect(undoIn(links)).not.toBeNull();
  });

  it("says nothing when the site goes with its dialog, nor once it was closed", async () => {
    const first = await opened();
    await first.retitle("Our story");
    first.unmount();
    render(<Toaster theme="dark" />);
    expect(toast.getToasts()).toEqual([]);
    cleanup();

    const second = await opened("panel");
    await user.click(second.dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    act(() => deletePage(second.session, second.about));
    expect(toast.getToasts()).toEqual([]);
  });

  it.each(WAYS)("closes the notice with its site (%s)", async (way) => {
    const { session, about, tick, stop } = await opened(way);
    await tick(HIDE_HEADER);
    act(() => deletePage(session, about));
    await front(NOT_SAVED);
    act(stop);
    await gone(NOT_SAVED);
  });
});

describe("any change by the person and any by the other side (#3126)", () => {
  const PICTURE = "media-photo" as MediaId;
  const OTHER = "media-other" as MediaId;
  const POST = "post" as PageId;

  /** A site with a Blog, its post and two pictures. */
  function blogSite(): SiteDoc {
    const site = structuredClone(sessionWith().history.document.getState());
    insertBlog(site, "blog" as CollectionId, POST, "2026-11-10");
    for (const id of [PICTURE, OTHER])
      site.media[id] = { ...PHOTO, id, name: id, fileName: `${id}.jpg` };
    return site;
  }
  const START = blogSite();

  const words = fc.constantFrom("", "Open daily", "Fresh bread");
  const picture = fc.constantFrom(undefined, PICTURE, OTHER);
  /** Values a side may give the form's fields: each left out, or given. */
  const edits = fc.record(
    {
      title: fc.constantFrom("Our story", "Fresh bread", "First post"),
      slug: fc.constantFrom("our-page", "Team page", "first"),
      description: words,
      shareImage: picture,
      hideHeader: fc.boolean(),
      hideFooter: fc.boolean(),
      hideBackToTop: fc.boolean(),
      hideFromSearch: fc.boolean(),
      privacy: fc.boolean(),
      draft: fc.boolean(),
      "item.date": fc.constantFrom("", "2026-12-01", "2027-01-02"),
      "item.summary": words,
      "item.picture": picture,
      "item.tags": fc.constantFrom("", "bread, cakes"),
    },
    { requiredKeys: [] },
  );

  /** What the dialog saves for `typed`, opened on `site` and saved as it's `now`. */
  function savedFrom(site: SiteDoc, now: SiteDoc, typed: object) {
    const was = site.pages[POST];
    const page = now.pages[POST];
    if (was === undefined || page === undefined) throw new Error("no post");
    const { result } = renderHook(() =>
      useForm(pageSettingsSpec(now, page, true), pageValues(site, was)),
    );
    act(() => {
      for (const [name, value] of Object.entries(typed)) result.current.change(name, value);
    });
    let change: ReturnType<typeof changesOf> | undefined;
    act(() => {
      const saved = result.current.submit();
      if (saved.ok) change = changesOf(saved.output, saved.changed);
    });
    cleanup();
    if (change === undefined) throw new Error("Save stopped");
    return change;
  }

  it("has each side's values, the person's where both changed one, and loses no address", () => {
    expect(collectionOf(START, START.pages[POST] ?? never())?.fields.map((f) => f.name)).toEqual([
      "date",
      "summary",
      "picture",
      "tags",
    ]);
    fc.assert(
      fc.property(edits, edits, edits, (before, mine, others) => {
        const session = sessionWith(START);
        const site = () => session.history.document.getState();
        changePageSettings(session, POST, savedFrom(site(), site(), before));
        const opened = site();
        changePageSettings(session, POST, savedFrom(opened, opened, others), true);
        const now = site();

        changePageSettings(session, POST, savedFrom(opened, now, mine), true);

        const page = (of: SiteDoc) => of.pages[POST] ?? never();
        const values = (of: SiteDoc): Record<string, unknown> => pageValues(of, page(of));
        const [was, theirs, after] = [values(opened), values(now), values(site())];
        const typed: Record<string, unknown> = mine;
        const changed = (name: string) =>
          Object.hasOwn(typed, name) && (typed[name] ?? "") !== (was[name] ?? "");
        for (const name of Object.keys(was).filter((each) => each !== "slug")) {
          expect(after[name] ?? "", name).toBe((changed(name) ? typed : theirs)[name] ?? "");
        }
        // The file: the person's, or as the title moves it from where it is now.
        const named = page(now);
        const slug = slugify(mine.slug ?? "");
        const slugTyped = changed("slug") && slug !== was.slug ? slug : named.slug;
        expect(after.slug).toBe(
          slugTyped === named.slug ? slugAfterRename(now, named, page(site()).title) : slugTyped,
        );
        // Every address it had since the dialog opened still works.
        const working = [pageFile(site(), POST), ...keptAddressesOf(site()).map((k) => k.from)];
        expect(working).toEqual(
          expect.arrayContaining([pageFile(opened, POST), pageFile(now, POST)]),
        );
        expect(siteDocSchema.safeParse(site()).error?.issues).toBeUndefined();
      }),
    );
  });
});

function never(): never {
  throw new Error("missing");
}
