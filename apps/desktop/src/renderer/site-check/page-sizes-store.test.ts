import { reason } from "@webforge/i18n";
import type { ImageMeta, MediaId, PageId, SiteCodePiece, SiteDoc } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { siteContentFor } from "@webforge/site-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import type { MeasuredSite } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { sessionWith } from "../testing/fixtures.js";
import { createPageSizes } from "./page-sizes-store.js";

// Only counted: what a build reads is too slow to work out where people type.
vi.mock("@webforge/site-components", async (original) => {
  const real = await original<typeof import("@webforge/site-components")>();
  return { ...real, siteContentFor: vi.fn(real.siteContentFor) };
});

beforeEach(() => {
  vi.mocked(siteContentFor).mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("requestIdleCallback", (work: IdleRequestCallback) => {
    work({ didTimeout: false, timeRemaining: () => 50 });
    return 0;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const SIZES = { pages: [], leftOut: { untrusted: false, other: false } };
const TEXT = testNode("Text", "words", { text: "Bread" });

function setUp({ weighed = true }: { weighed?: boolean } = {}) {
  const site = starterSite();
  site.pages[site.homePageId]?.doc.content.push(TEXT);
  const session = sessionWith(site);
  const open = () => session.history.document.getState();
  const measured = createStore<MeasuredSite | undefined>()(() => undefined);
  const commands = createCommandRegistry();
  const publishing = createStore<boolean>()(() => false);
  let untrusted: SiteCodePiece[] | undefined = [];
  let kept = () => {};
  let finish = () => {};
  const run = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const check = createPageSizes(session.history.document, {
    measured,
    run,
    commands,
    publishing,
    untrustedPieces: async () => untrusted,
    onTrusted: (listener) => {
      kept = listener;
      return () => {
        kept = () => {};
      };
    },
  });
  const weigh = (codeLeftOut: SiteCodePiece[] = [], site = open()) =>
    measured.setState({ sizes: SIZES, site, codeLeftOut, at: "2027-01-01T15:04:00.000Z" }, true);
  if (weighed) weigh();
  /** Waits for the pause after an edit, and for main's answers. */
  const settled = () => vi.advanceTimersByTimeAsync(5_000);
  const edit = (label: string, change: (draft: SiteDoc) => void) =>
    session.edit("props", label, change);
  return {
    session,
    open,
    measured,
    commands,
    publishing,
    run,
    check,
    weigh,
    settled,
    edit,
    finish: async () => {
      finish();
      await settled();
    },
    trustAll: async () => {
      untrusted = [];
      kept();
      await settled();
    },
    untrustedIs: (pieces: SiteCodePiece[] | undefined) => {
      untrusted = pieces;
    },
    now: () => check.state.getState(),
  };
}

const PHOTO: ImageMeta = {
  id: "spare-photo" as MediaId,
  kind: "image",
  hash: "a".repeat(64),
  name: "spare",
  fileName: "Spare.png",
  mimeType: "image/png",
  width: 300,
  height: 300,
  alt: "",
};

const homeOf = (site: SiteDoc) => {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return home;
};
const writeText = (text: string) => (draft: SiteDoc) => {
  for (const node of homeOf(draft).doc.content)
    if (node.props.id === "words") node.props.text = text;
};

describe("whether the page sizes are still the site's (#2286)", () => {
  it("says the site has changed since once it has, and not once that's undone", async () => {
    const { edit, settled, now, session, run } = setUp();
    await settled();
    expect(now().changed).toBe(false);

    edit("Edited Text", writeText("Cakes"));
    await settled();
    expect(now().changed).toBe(true);

    session.history.undo();
    await settled();
    expect(now().changed).toBe(false);
    // And it never builds the site by itself.
    expect(run).not.toHaveBeenCalled();
  });

  it("isn't changed by what no build has: a name in Layers, a note, hidden in the editor, an unused image", async () => {
    const { edit, settled, now } = setUp();
    edit("Renamed a layer", (draft) => {
      for (const node of homeOf(draft).doc.content) node.props.layerName = "Opening words";
    });
    edit("Added a note", (draft) => {
      for (const node of homeOf(draft).doc.content) node.props.note = "Swap this photo";
    });
    edit("Hid while editing", (draft) => {
      for (const node of homeOf(draft).doc.content) node.props.editorHidden = true;
    });
    edit("Added an image", (draft) => void Object.assign(draft.media, { [PHOTO.id]: PHOTO }));
    await settled();
    expect(now().changed).toBe(false);
  });

  it("is so once an image deleted from Media while on a page is put back", async () => {
    const { edit, weigh, settled, now, session } = setUp({ weighed: false });
    edit("Added an image", (draft) => {
      Object.assign(draft.media, { [PHOTO.id]: PHOTO });
      homeOf(draft).doc.content.push(
        testNode("Image", "photo", { image: { mediaId: PHOTO.id, alt: "" } }),
      );
    });
    edit("Deleted an image", (draft) => void delete draft.media[PHOTO.id]);
    weigh();
    await settled();
    expect(now().changed).toBe(false);

    session.history.undo();
    await settled();
    expect(now().changed).toBe(true);
  });

  it("isn't changed by a draft, which no build has, and works out nothing slow for it", async () => {
    const { edit, settled, now, weigh } = setUp({ weighed: false });
    const draft = "draft" as PageId;
    edit("Added a draft", (site) => {
      const home = homeOf(site);
      site.pages[draft] = {
        ...home,
        id: draft,
        slug: "draft",
        settings: { ...home.settings, draft: true },
        doc: { root: { props: {} }, content: [] },
      };
      site.pageOrder.push(draft);
    });
    weigh();
    for (const title of ["Winter menu", "Winter menu and cakes"]) {
      edit("Renamed the draft", (site) => {
        const page = site.pages[draft];
        if (page !== undefined) page.title = title;
      });
      await settled();
      expect(now()).toMatchObject({ changed: false, now: { pages: { [draft]: { title } } } });
    }
    expect(siteContentFor).not.toHaveBeenCalled();
  });

  it("is so of a component of the site's own changed or deleted, and not once that's undone", async () => {
    const card = testComponent("pricecard0000000");
    const { edit, weigh, settled, now, session } = setUp({ weighed: false });
    edit("Added Price card", (site) => {
      site.components[card.id] = card;
    });
    weigh();
    const changes: [string, (site: SiteDoc) => void][] = [
      [
        "Changed Price card",
        (site) => void Object.assign(site.components, { [card.id]: { ...card, source: "new" } }),
      ],
      ["Deleted Price card", (site) => void delete site.components[card.id]],
    ];
    for (const [label, change] of changes) {
      edit(label, change);
      await settled();
      expect(now().changed).toBe(true);
      session.history.undo();
      await settled();
      expect(now().changed).toBe(false);
    }
  });

  it("drops a comparison that waits for the window to be idle as another edit comes", async () => {
    const waiting: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (work: () => void) => waiting.push(work));
    const { edit, settled, now } = setUp();
    edit("Edited Text", writeText("Cakes"));
    await settled();
    edit("Edited Text", writeText("Cakes and pies"));
    for (const work of waiting.splice(0)) work();
    expect(now().changed).toBe(false);

    await settled();
    for (const work of waiting) work();
    expect(now().changed).toBe(true);
  });

  it("compares with the latest sizes' site, not the one before's", async () => {
    const { edit, settled, now, weigh, session } = setUp();
    edit("Edited Text", writeText("Cakes"));
    await settled();
    expect(now().changed).toBe(true);

    weigh();
    await settled();
    expect(now().changed).toBe(false);
    session.history.undo();
    await settled();
    expect(now().changed).toBe(true);
  });

  it("says so of an edit made while the site was built", async () => {
    const { edit, settled, now, weigh, open } = setUp({ weighed: false });
    const built = open();
    edit("Edited Text", writeText("Cakes"));
    weigh([], built);
    await settled();
    expect(now()).toMatchObject({ measured: { site: built }, changed: true });
  });

  it("is so once code it left out is kept", async () => {
    const pieces: SiteCodePiece[] = [{ kind: "code", part: "js", text: "skim()" }];
    const { untrustedIs, weigh, settled, now, trustAll, edit, session } = setUp({ weighed: false });
    untrustedIs(pieces);
    weigh(pieces);
    await settled();
    expect(now().changed).toBe(false);

    await trustAll();
    expect(now().changed).toBe(true);
    // Still so once the site is compared again, and is as it was.
    edit("Edited Text", writeText("Cakes"));
    session.history.undo();
    await settled();
    expect(now().changed).toBe(true);

    weigh();
    await settled();
    expect(now().changed).toBe(false);
  });

  it("is so of code kept while the site was built", async () => {
    const { weigh, settled, now } = setUp({ weighed: false });
    // Left out as the build began, and trusted by the time its sizes came.
    weigh([{ kind: "code", part: "js", text: "skim()" }]);
    await settled();
    expect(now().changed).toBe(true);
  });

  it("isn't when the code kept is none it left out, or main can't say", async () => {
    const code: SiteCodePiece = { kind: "code", part: "js", text: "skim()" };
    const addresses: SiteCodePiece = { kind: "allowList", text: "https://cdn.example.com/" };
    const { untrustedIs, weigh, settled, now, trustAll } = setUp();
    await settled();
    await trustAll();
    expect(now().changed).toBe(false);

    untrustedIs(undefined);
    weigh([code]);
    await settled();
    expect(now().changed).toBe(false);
    untrustedIs([code, addresses]);
    weigh([code]);
    await settled();
    expect(now().changed).toBe(false);
  });

  it("is so of a list item's own field, whatever it's called", async () => {
    const list = (note: string) => testNode("Text", "list", { items: [{ id: "a", note }] });
    const { edit, weigh, settled, now } = setUp({ weighed: false });
    edit("Added a list", (draft) => void homeOf(draft).doc.content.push(list("Ham")));
    weigh();
    await settled();
    expect(now().changed).toBe(false);
    edit("Edited the list", (draft) => {
      const at = homeOf(draft).doc.content.findIndex(({ props }) => props.id === "list");
      homeOf(draft).doc.content[at] = list("Cheese");
    });
    await settled();
    expect(now().changed).toBe(true);
  });

  it("compares nothing before there are sizes, or once it's gone", async () => {
    const { edit, settled, now, weigh, check } = setUp({ weighed: false });
    const before = now().now;
    edit("Edited Text", writeText("Cakes"));
    await settled();
    expect(now()).toMatchObject({ measured: undefined, changed: false, now: before });

    weigh();
    await settled();
    edit("Edited Text", writeText("Pies"));
    check.dispose();
    await settled();
    expect(now().changed).toBe(false);
  });
});

describe("Check Page Sizes' button (#2286)", () => {
  it("is off while it's checking, and runs one check at a time", async () => {
    const { check, run, now, finish } = setUp();
    expect(now().off).toBeUndefined();
    check.check();
    check.check();
    expect(run).toHaveBeenCalledOnce();
    expect(now().off).toBe("Page sizes are being checked: wait for that to finish.");
    await finish();
    expect(now().off).toBeUndefined();
  });

  it("is off while an export runs", () => {
    const { check, run, now, commands } = setUp();
    const exporting = (enabled: boolean) =>
      commands.register({
        id: COMMAND_IDS.exportSite,
        label: "Export Site…",
        ...(enabled ? {} : { enabled: false, disabledReason: reason("export.running") }),
        run: () => undefined,
      });
    const removeBusy = exporting(false);
    expect(now().off).toBe(
      "An export is running, which checks page sizes too: wait for it to finish.",
    );
    check.check();
    expect(run).not.toHaveBeenCalled();
    removeBusy();
    exporting(true);
    expect(now().off).toBeUndefined();
  });

  it("is off while the site is being published", () => {
    const { check, run, now, publishing } = setUp();
    publishing.setState(true, true);
    expect(now().off).toBe("Your site is being published: wait for that to finish.");
    check.check();
    expect(run).not.toHaveBeenCalled();
    publishing.setState(false, true);
    expect(now().off).toBeUndefined();
  });
});
