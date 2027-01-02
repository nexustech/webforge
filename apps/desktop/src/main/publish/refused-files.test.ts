import { join } from "node:path";
import { pageId, type SiteDoc, type VersionPublish } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiteStore } from "../site/site-store.js";
import { publishableSite } from "./publish-run.test-helper.js";
import { namedRefused } from "./refused-files.js";

const HERE = "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10";
const ELSEWHERE = "0b6a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c";
const URL = "https://rosas.example/";

const tempDir = tempDirFactory();
const open: ProjectStore[] = [];
// The search's time limit never runs out by itself, however slow the computer.
beforeEach(() => void vi.spyOn(performance, "now").mockReturnValue(1_000));
afterEach(() => {
  vi.restoreAllMocks();
  for (const store of open.splice(0)) store.close();
});

/** A site with a page for each of `pages`: its title, by its address's last part. */
const siteWith = (pages: Readonly<Record<string, string>> = {}): SiteDoc =>
  publishableSite((site) => {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    for (const [slug, title] of Object.entries(pages)) {
      const id = pageId(`${slug}page000000000000`.slice(0, 16));
      site.pages[id] = { ...home, id, title, slug };
      site.pageOrder.push(id);
    }
  });

/** One version: its site, and where it was published, if it was, and on which day of November. */
type Saved = { readonly site: SiteDoc; readonly to?: string; readonly day?: number };

/** A site's file with `versions`, oldest first, and `now` as it is open. */
function fileWith(versions: readonly Saved[], now = siteWith()) {
  const store = ProjectStore.create(join(tempDir(), "site.wforge"), { name: "Rosa's" });
  open.push(store);
  for (const { site, to, day = 1 } of versions) {
    store.saveSite(site);
    const { id } = store.saveVersion("", "manual");
    const publishedTo: VersionPublish = {
      destinationId: to ?? "",
      publishedAt: new Date(Date.UTC(2026, 10, day)).toISOString(),
      check: "live",
    };
    if (to !== undefined) store.recordPublish(id, publishedTo);
  }
  store.saveSite(now);
  const readPageTitles = vi.spyOn(store, "readPageTitles");
  const site: Pick<SiteStore, "withStore"> = { withStore: async (_kind, work) => work(store) };
  /** What the window lists for the pages at `paths`. */
  const listed = async (...paths: string[]) =>
    (
      await namedRefused(
        site,
        { destinationId: HERE, url: URL },
        { pages: paths.length, documents: 0, others: 0, paths },
      )
    ).listed;
  return { site, store, readPageTitles, listed };
}

describe("namedRefused (#3197)", () => {
  it("names a deleted page from the version last published here, with its address", async () => {
    const { listed } = fileWith([
      { site: siteWith({ about: "About, at first" }), to: HERE },
      { site: siteWith({ about: "About Us" }), to: HERE },
      // Newer, but never what visitors saw here.
      { site: siteWith({ about: "A draft" }) },
      { site: siteWith({ about: "The test site's" }), to: ELSEWHERE },
      { site: siteWith(), to: HERE },
    ]);
    expect(await listed("about.html")).toEqual([
      { address: "https://rosas.example/about.html", title: "About Us" },
    ]);
  });

  it("names it as the version last published here had it, an older one republished included", async () => {
    const { listed } = fileWith([
      { site: siteWith({ about: "About" }), to: HERE, day: 9 },
      { site: siteWith(), to: HERE, day: 2 },
      { site: siteWith({ about: "About us" }), to: HERE, day: 3 },
    ]);
    expect(await listed("about.html")).toEqual([
      { address: "https://rosas.example/about.html", title: "About" },
    ]);
  });

  it("passes over versions it can't read, keeping the titles it found, and logs that once", async () => {
    const { listed, store, readPageTitles } = fileWith([
      { site: siteWith({ about: "About" }), to: HERE },
      { site: siteWith(), to: HERE },
      { site: siteWith(), to: HERE },
      { site: siteWith({ team: "Team" }), to: HERE },
    ]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const damaged = store.listVersions().slice(1, 3);
    const whole = ProjectStore.prototype.readPageTitles;
    readPageTitles.mockImplementation((id, read) => {
      if (damaged.some((version) => version.id === id)) throw new Error("team.html: missing blob");
      return whole.call(store, id, read);
    });
    expect(await listed("about.html", "team.html")).toEqual([
      { address: "https://rosas.example/about.html", title: "About" },
      { address: "https://rosas.example/team.html", title: "Team" },
    ]);
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.stringify(logged.mock.calls)).not.toContain("team.html");
  });

  it("names one renamed since by its old title, and one only the open site has", async () => {
    const { listed } = fileWith(
      [{ site: siteWith({ about: "About" }), to: HERE }],
      siteWith({ team: "Our team" }),
    );
    expect(await listed("about.html", "team.html", "gone.html")).toEqual([
      { address: "https://rosas.example/about.html", title: "About" },
      { address: "https://rosas.example/team.html", title: "Our team" },
      // Another site's, in a folder this one replaced, say.
      { address: "https://rosas.example/gone.html" },
    ]);
  });

  it("looks in a version published nowhere, and not at a page with no title", async () => {
    const { listed } = fileWith([
      { site: siteWith({ about: "About" }) },
      { site: siteWith({ about: " " }), to: HERE },
    ]);
    expect(await listed("about.html")).toEqual([
      { address: "https://rosas.example/about.html", title: "About" },
    ]);
  });

  it("gives an address with no site's address before it, and a documents' as it is", async () => {
    const { site, readPageTitles } = fileWith([{ site: siteWith({ about: "About" }), to: HERE }]);
    const counts = { pages: 0, documents: 1, others: 2 };
    const paths = ["files/menu.pdf"];
    const named = (url: string) =>
      namedRefused(site, { destinationId: HERE, url }, { ...counts, paths });
    expect(await named("")).toEqual({ ...counts, listed: [{ address: "files/menu.pdf" }] });
    expect((await named("https://rosas.example/shop")).listed).toEqual([
      { address: "https://rosas.example/shop/files/menu.pdf" },
    ]);
    // No page to name: no version is read.
    expect(readPageTitles).not.toHaveBeenCalled();
  });

  it("stops looking once it has found every page", async () => {
    const { listed, readPageTitles } = fileWith([
      { site: siteWith({ about: "About, at first" }), to: HERE },
      { site: siteWith({ about: "About" }), to: HERE },
      { site: siteWith(), to: HERE },
    ]);
    await listed("about.html");
    expect(readPageTitles).toHaveBeenCalledTimes(2);
  });

  it("stops looking after 200 ms, between two versions, and after 30 of them", async () => {
    const versions = Array.from({ length: 31 }, () => ({ site: siteWith(), to: HERE }));
    versions[0] = { site: siteWith({ about: "About" }), to: HERE };
    const { listed, readPageTitles } = fileWith(versions);
    const now = vi.spyOn(performance, "now").mockReturnValue(1_000);
    const unnamed = [{ address: "https://rosas.example/about.html" }];

    expect(await listed("about.html")).toEqual(unnamed);
    expect(readPageTitles).toHaveBeenCalledTimes(31);
    // The newest 30, then the site as it's open.
    expect(readPageTitles.mock.lastCall?.[0]).toBeUndefined();

    readPageTitles.mockClear();
    readPageTitles.mockImplementation(() => {
      now.mockReturnValue(now() + 101);
      return new Map();
    });
    expect(await listed("about.html")).toEqual(unnamed);
    expect(readPageTitles).toHaveBeenCalledTimes(2);
  });

  it("lists the addresses alone when the site's file can't be read, logging none of them", async () => {
    const { listed, store } = fileWith([{ site: siteWith({ about: "About" }), to: HERE }]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(store, "listVersions").mockImplementation(() => {
      throw new Error("about.html: disk I/O error");
    });
    expect(await listed("about.html")).toEqual([{ address: "https://rosas.example/about.html" }]);
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.stringify(logged.mock.calls)).not.toContain("about.html");
  });
});
