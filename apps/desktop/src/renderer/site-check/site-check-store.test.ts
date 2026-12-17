import { type PageId, SITE_CHECK_IGNORED_MAX, type SiteDoc } from "@webforge/model";
import { SITE_CHECK_RULES } from "@webforge/site-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import { createSiteCheck } from "./site-check-store.js";

/** The idle callbacks waiting to run, called by the test with the time an idle period has left. */
let idle: ((deadline: IdleDeadline) => void)[] = [];

/** Runs the next idle callback with `left` ms of the idle period left. */
function idlePeriod(left = 0): void {
  const next = idle.shift();
  next?.({ didTimeout: false, timeRemaining: () => left });
}

beforeEach(() => {
  idle = [];
  vi.useFakeTimers();
  vi.stubGlobal("requestIdleCallback", (work: (deadline: IdleDeadline) => void) => {
    idle.push(work);
    return idle.length;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** `site` with a page named after a Windows device: a *Must fix*. */
function withDeviceName(site: SiteDoc): SiteDoc {
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const id = "page-con" as PageId;
  return {
    ...site,
    pages: { ...site.pages, [id]: { ...home, id, slug: "con", title: "Con" } },
    pageOrder: [...site.pageOrder, id],
  };
}

const failing = (check: ReturnType<typeof createSiteCheck>) =>
  check.state.getState().report.results.find((result) => result.rule === "deviceNames")?.findings
    .length;

describe("Site Check's recheck in idle time (ADR 0016)", () => {
  it("runs one rule per idle period with no time to spare, and shows the report at the end", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });
    expect(failing(check)).toBe(0);

    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);
    for (let rule = 1; rule < SITE_CHECK_RULES.length; rule++) {
      idlePeriod(0);
      expect(failing(check)).toBe(0);
    }
    idlePeriod(0);

    expect(failing(check)).toBe(1);
    expect(idle).toEqual([]);
    check.dispose();
  });

  it("keeps the site its report was found in, to name the findings by (#1170)", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const opened = document.getState();
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });
    expect(check.state.getState().site).toBe(opened);

    const changed = withDeviceName(opened);
    document.setState(changed, true);
    vi.advanceTimersByTime(400);
    // Until the recheck is done, the report and its site are the opened one's.
    idlePeriod(0);
    expect(check.state.getState().site).toBe(opened);
    while (idle.length > 0) idlePeriod(1000);
    expect(failing(check)).toBe(1);
    expect(check.state.getState().site).toBe(changed);
    check.dispose();
  });

  it("runs as many rules as an idle period has room for", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });

    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);
    idlePeriod(50);

    expect(failing(check)).toBe(1);
    expect(idle).toEqual([]);
    check.dispose();
  });

  it("runs every rule left once a window has had no idle period in a second (#1207)", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });

    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);
    // Its idle callback runs because its timeout passed: a busy window, with no time to spare.
    idle.shift()?.({ didTimeout: true, timeRemaining: () => 0 });

    expect(failing(check)).toBe(1);
    expect(idle).toEqual([]);
    check.dispose();
  });

  it("stops a recheck the site changed under, and starts again once it is still", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });
    const site = document.getState();

    document.setState(withDeviceName(site), true);
    vi.advanceTimersByTime(400);
    idlePeriod(0);
    // Changed back before the recheck ends: what it found so far is never shown.
    document.setState(site, true);
    while (idle.length > 0) idlePeriod(50);
    expect(failing(check)).toBe(0);

    vi.advanceTimersByTime(400);
    idlePeriod(50);
    expect(failing(check)).toBe(0);
    check.dispose();
  });

  it("runs nothing once disposed", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });
    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);

    check.dispose();
    idlePeriod(50);

    expect(failing(check)).toBe(0);
  });
});

describe("what Site Check remembers as ignored (3.17)", () => {
  it("keeps one-time tips marked Done, however many other things are ignored", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const others = Array.from({ length: SITE_CHECK_IGNORED_MAX }, (_, n) => `placeholders:${n}`);
    const saveIgnored = vi.fn(async (_ignored: readonly string[]) => true);
    const check = createSiteCheck(document, {
      ignored: ["searchConsole:searchConsole", ...others],
      saveIgnored,
    });

    check.ignore("altText", "new");
    const saved: readonly string[] = saveIgnored.mock.calls.at(-1)?.[0] ?? [];
    expect(saved).toHaveLength(SITE_CHECK_IGNORED_MAX);
    expect(saved[0]).toBe("searchConsole:searchConsole");
    expect(saved.at(-1)).toBe("altText:new");

    check.restoreIgnored();
    expect(saveIgnored).toHaveBeenLastCalledWith(["searchConsole:searchConsole"]);
  });
  /** A save whose answer the test gives, and the store given it. */
  function answered() {
    const answers: ((remembered: boolean) => void)[] = [];
    const saveIgnored = vi.fn(() => new Promise<boolean>((resolve) => answers.push(resolve)));
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, { ignored: ["altText:kept"], saveIgnored });
    const ignored = () => [...check.state.getState().ignored];
    return { check, answers, ignored };
  }

  it("shows what was ignored before when a change can't be remembered (#2077)", async () => {
    const { check, answers, ignored } = answered();
    check.ignore("altText", "new");
    expect(ignored()).toEqual(["altText:kept", "altText:new"]);

    answers[0]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));

    check.restoreIgnored();
    expect(ignored()).toEqual([]);
    answers[1]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));
  });

  it("keeps a later change shown when an earlier one can't be remembered (#2077)", async () => {
    const { check, answers, ignored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");

    // The later save holds the earlier one's too, so its answer settles what's shown.
    answers[0]?.(false);
    await Promise.resolve();
    expect(ignored()).toEqual(["altText:kept", "altText:first", "altText:second"]);
    answers[1]?.(true);
    await Promise.resolve();
    expect(ignored()).toEqual(["altText:kept", "altText:first", "altText:second"]);
  });

  it("shows the list last remembered when two changes in a row can't be (#2077)", async () => {
    const { check, answers, ignored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");

    answers[0]?.(false);
    answers[1]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));
  });

  it("shows the list an earlier change left when only the later one can't be remembered (#2077)", async () => {
    const { check, answers, ignored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");

    answers[0]?.(true);
    answers[1]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept", "altText:first"]));
  });
});

describe("Site Check and the site's allowed addresses (#649)", () => {
  /** The starter site loading a script from another website, which Settings allow. */
  const withAllowedScript = (): SiteDoc => {
    const site = starterSite();
    return {
      ...site,
      code: { ...site.code, bodyEnd: '<script src="https://cdn.example.com/w.js"></script>' },
      settings: { ...site.settings, allowedExternalUrls: ["https://cdn.example.com/"] },
    };
  };
  const external = (check: ReturnType<typeof createSiteCheck>) =>
    check.state.getState().report.results.find((result) => result.rule === "externalResources")
      ?.findings.length;

  it("applies them only once confirmed, and checks again when they are", () => {
    const document = createStore<SiteDoc>()(() => withAllowedScript());
    const allowListConfirmed = createStore<boolean>()(() => false);
    const check = createSiteCheck(document, {
      ignored: [],
      saveIgnored: async () => true,
      allowListConfirmed,
    });
    expect(external(check)).toBe(1);

    allowListConfirmed.setState(true, true);
    vi.advanceTimersByTime(400);
    while (idle.length > 0) idlePeriod(100);

    expect(external(check)).toBe(0);
    check.dispose();
  });

  it("never applies them when nothing says they're confirmed", () => {
    const document = createStore<SiteDoc>()(() => withAllowedScript());
    const check = createSiteCheck(document, { ignored: [], saveIgnored: async () => true });

    expect(external(check)).toBe(1);
    check.dispose();
  });
});

describe("Site Check and the year a published site shows (F-CM-8)", () => {
  /** The starter site with `{year}` in its home page's text. */
  const withYear = (): SiteDoc => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const copyright = { type: "Text", props: { id: "copyright", text: "<p>© {year} Rosa's</p>" } };
    return {
      ...site,
      pages: {
        ...site.pages,
        [home.id]: { ...home, doc: { ...home.doc, content: [...home.doc.content, copyright] } },
      },
    };
  };
  const outdated = (check: ReturnType<typeof createSiteCheck>) =>
    check.state.getState().report.results.find((result) => result.rule === "outdatedYear")
      ?.findings;

  it("tips while the site was last published in an earlier year, and checks again after a publish", () => {
    const document = createStore<SiteDoc>()(() => withYear());
    const publishedYear = createStore<number | undefined>()(() => undefined);
    const check = createSiteCheck(document, {
      ignored: [],
      saveIgnored: async () => true,
      publishedYear,
      thisYear: () => 2027,
    });
    // Never published: nothing shows a year yet.
    expect(outdated(check)).toEqual([]);

    const recheck = () => {
      vi.advanceTimersByTime(400);
      while (idle.length > 0) idlePeriod(100);
    };
    publishedYear.setState(2026, true);
    recheck();
    expect(outdated(check)).toEqual([
      expect.objectContaining({ key: "2026/2027", values: { publishedYear: 2026 } }),
    ]);

    publishedYear.setState(2027, true);
    recheck();
    expect(outdated(check)).toEqual([]);
    check.dispose();
  });
});

describe("Netlify Forms (4.2)", () => {
  /** The starter site with a Contact form on its home page, posting to Netlify Forms. */
  function withNetlifyForms(): SiteDoc {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const form = { type: "ContactForm", props: { id: "contact" } };
    return {
      ...site,
      settings: { ...site.settings, forms: { service: { kind: "netlify" } } },
      pages: {
        ...site.pages,
        [home.id]: { ...home, doc: { ...home.doc, content: [...home.doc.content, form] } },
      },
    };
  }
  const forms = (check: ReturnType<typeof createSiteCheck>) =>
    check.state.getState().report.results.find((result) => result.rule === "forms")?.findings;

  it("finds nothing to fix in them once the site has a Netlify destination", () => {
    const document = createStore<SiteDoc>()(() => withNetlifyForms());
    const onNetlify = createStore<boolean>()(() => false);
    const check = createSiteCheck(document, {
      ignored: [],
      saveIgnored: async () => true,
      onNetlify,
    });
    expect(forms(check)).toEqual([
      expect.objectContaining({ values: { reason: "netlify", form: "service" } }),
    ]);

    onNetlify.setState(true, true);
    vi.advanceTimersByTime(400);
    while (idle.length > 0) idlePeriod(100);
    expect(forms(check)).toEqual([]);
    check.dispose();
  });
});
