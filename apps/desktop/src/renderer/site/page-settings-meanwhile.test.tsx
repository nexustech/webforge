// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, toast, useForm } from "@webforge/editor-ui";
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
import { createCommandRegistry } from "../shell/commands.js";
import { openedDialog } from "../shell/opened-dialog.test-helper.js";
import { createPanelRegistry } from "../shell/panels.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { editPage, sessionWith } from "../testing/fixtures.js";
import { sitePanelDepsForTest } from "../testing/site-fixtures.js";
import { insertBlog } from "./blog-actions.js";
import { changesOf, pageSettingsSpec, pageValues } from "./PageSettingsDialog.js";
import { addPage, changePageSettings, deletePage, renamePage } from "./page-actions.js";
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

/** An About page with its Page Settings open, `way`, on a site `published` or not. */
async function opened(way: (typeof WAYS)[number] = "command", published = false) {
  const session = sessionWith();
  const about = addPage(session, "About");
  if (about === null) throw new Error("not added");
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
  if (way === "command") {
    const commands = createCommandRegistry();
    const windowDialogs = createWindowDialogs();
    registerPageSettingsCommand(commands, session, {
      windowDialogs,
      published: () => published,
      pageSettings: createPageSettings(session),
    });
    drawn = draw(<WindowDialogs registry={windowDialogs} />);
    act(() => void commands.run("page.settings"));
  } else {
    const panels = createPanelRegistry();
    const publishedYear = createStore<number | undefined>(() => (published ? 2026 : undefined));
    registerSitePanel(panels, session, sitePanelDepsForTest({ publishedYear }));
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
    await second.retitle("About");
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

describe("Page Settings of a page that's removed meanwhile (#3126)", () => {
  const REMOVED = t("pageSettings.pageRemoved", { page: "About" });
  const REMOVED_TYPED = t("pageSettings.pageRemovedTyped", { page: "About" });
  /** The notice `words`, and whether it stays until it's closed (its close button). */
  const notice = async (words: string) => {
    const shown = (await screen.findByText(words)).closest<HTMLElement>("[data-sonner-toast]");
    if (shown === null) throw new Error("not a notice");
    return within(shown).queryByRole("button") !== null;
  };

  it.each(WAYS)("closes for good and says what was typed wasn't saved (%s)", async (way) => {
    const { session, about, retitle } = await opened(way);
    await retitle("Our story");
    act(() => deletePage(session, about));

    expect(await notice(REMOVED_TYPED)).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The page back: its settings don't open again by themselves.
    act(() => void session.history.undo());
    expect(session.history.document.getState().pages[about]?.title).toBe("About");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says only that it closed when nothing was typed, or it was put back", async () => {
    const first = await opened();
    act(() => deletePage(first.session, first.about));
    expect(await notice(REMOVED)).toBe(false);
    expect(screen.queryByText(REMOVED_TYPED)).toBeNull();
    act(() => void toast.dismiss());
    cleanup();

    const second = await opened();
    await second.retitle("Our story");
    await second.retitle("About");
    act(() => deletePage(second.session, second.about));
    expect(await notice(REMOVED)).toBe(false);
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
});

describe("any change by the person and any by the other side (#3126)", () => {
  const PICTURE = "media-photo" as MediaId;
  const OTHER = "media-other" as MediaId;
  const POST = "post" as PageId;

  /** A site with a Blog, its post and two pictures. */
  function blogSite(): SiteDoc {
    const site = structuredClone(sessionWith().history.document.getState());
    insertBlog(site, "blog" as CollectionId, POST, "2026-11-10");
    for (const id of [PICTURE, OTHER]) {
      site.media[id] = {
        id,
        kind: "image",
        hash: "a".repeat(64),
        name: id,
        fileName: `${id}.jpg`,
        mimeType: "image/jpeg",
        width: 800,
        height: 600,
        alt: "",
      };
    }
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
      if (saved.ok) change = changesOf(saved.output, saved.changed.fields);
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
        const slugTyped = changed("slug") ? slugify(mine.slug ?? "") : named.slug;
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
