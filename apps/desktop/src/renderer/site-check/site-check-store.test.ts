import { type PageId, SITE_CHECK_IGNORED_MAX, type SiteDoc } from "@webforge/model";
import { testNode } from "@webforge/model/testing";
import { SITE_CHECK_RULES } from "@webforge/site-check";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import { createSiteCheck } from "./site-check-store.js";

/** The idle callbacks waiting to run, called by the test with the time an idle period has left. */
let idle: ((deadline: IdleDeadline) => void)[] = [];

/** Makes the clock move `ms` each time it's read, as if each piece of a recheck took that. */
function eachPieceTakes(ms: number): () => number {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => {
    now += ms;
    return now;
  });
  return () => now;
}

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
  vi.restoreAllMocks();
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

/** `site` with a section of ten texts on a Background someone chose, each measured on it. */
function withTextsOnColour(site: SiteDoc): SiteDoc {
  const copy = structuredClone(site);
  const texts = Array.from({ length: 10 }, (_, at) =>
    testNode("Text", `on-colour-${at}`, { text: "<p>Open late</p>" }),
  );
  copy.pages[copy.homePageId]?.doc.content.push(
    testNode("Section", "coloured", { lookBackground: "neutral/80", content: texts }),
  );
  return copy;
}

const failing = (check: ReturnType<typeof createSiteCheck>) =>
  check.state.getState().report.results.find((result) => result.rule === "deviceNames")?.findings
    .length;

describe("Site Check's recheck in idle time (ADR 0016)", () => {
  it("runs a rule, or a piece of one, per idle period with no time to spare, then shows the report", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });
    expect(failing(check)).toBe(0);

    document.setState(withDeviceName(withTextsOnColour(document.getState())), true);
    vi.advanceTimersByTime(400);
    // Each piece takes the least of a period there is for one.
    eachPieceTakes(2);
    let periods = 0;
    while (idle.length > 0) {
      expect(failing(check)).toBe(0);
      idlePeriod(0);
      periods += 1;
    }

    expect(failing(check)).toBe(1);
    // Colour contrast takes a text at a time (#3072).
    expect(periods).toBeGreaterThan(SITE_CHECK_RULES.length + 10);
    expect(idle).toEqual([]);
    check.dispose();
  });

  it("keeps the site its report was found in, to name the findings by (#1170)", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const opened = document.getState();
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });
    expect(check.state.getState().site).toBe(opened);

    const changed = withDeviceName(opened);
    document.setState(changed, true);
    vi.advanceTimersByTime(400);
    // Until the recheck is done, the report and its site are the opened one's.
    eachPieceTakes(2);
    idlePeriod(0);
    expect(check.state.getState().site).toBe(opened);
    while (idle.length > 0) idlePeriod(1000);
    expect(failing(check)).toBe(1);
    expect(check.state.getState().site).toBe(changed);
    check.dispose();
  });

  it("runs as many rules as an idle period has room for", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });

    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);
    idlePeriod(50);

    expect(failing(check)).toBe(1);
    expect(idle).toEqual([]);
    check.dispose();
  });

  it("runs every rule left once a window has had no idle period in a second (#1207)", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });

    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);
    // Its idle callback runs because its timeout passed: a busy window, with no time to spare.
    idle.shift()?.({ didTimeout: true, timeRemaining: () => 0 });

    expect(failing(check)).toBe(1);
    expect(idle).toEqual([]);
    check.dispose();
  });

  it("gives way between turns under a frame long while the window stays busy (#3072)", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });
    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);

    // Each piece takes 5 ms here, so a turn has room for three.
    const now = eachPieceTakes(5);
    idle.shift()?.({ didTimeout: true, timeRemaining: () => 0 });
    let turns = 1;
    while (vi.getTimerCount() > 0) {
      expect(failing(check)).toBe(0);
      const began = now();
      vi.advanceTimersToNextTimer();
      expect(now() - began).toBeLessThanOrEqual(20);
      turns += 1;
    }
    expect(turns).toBeGreaterThan(SITE_CHECK_RULES.length / 3);
    expect(failing(check)).toBe(1);
    // It never waits for another idle period, a second away.
    expect(idle).toEqual([]);

    // A change between two of them stops it there.
    document.setState(starterSite(), true);
    vi.advanceTimersByTime(400);
    idle.shift()?.({ didTimeout: true, timeRemaining: () => 0 });
    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(399);
    expect(failing(check)).toBe(1);
    check.dispose();
  });

  it("uses 2 ms of an idle period at least, however little is left of each", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });
    /** How many idle periods with no time to spare a recheck takes, its pieces `ms` long. */
    const periodsAt = (ms: number) => {
      eachPieceTakes(ms);
      document.setState({ ...document.getState() }, true);
      vi.advanceTimersByTime(400);
      let periods = 0;
      for (; idle.length > 0; periods += 1) idlePeriod(0);
      return periods;
    };
    const one = periodsAt(3);
    expect(one).toBeGreaterThan(SITE_CHECK_RULES.length);
    // As many pieces as fit: one begins while under 2 ms have gone.
    const four = periodsAt(0.5);
    expect(four).toBeGreaterThan(one / 5);
    expect(four).toBeLessThan(one / 3);
    check.dispose();
  });

  it("stops a recheck the site changed under, and starts again once it is still", () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });
    const site = document.getState();

    document.setState(withDeviceName(site), true);
    vi.advanceTimersByTime(400);
    eachPieceTakes(2);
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
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });
    document.setState(withDeviceName(document.getState()), true);
    vi.advanceTimersByTime(400);

    check.dispose();
    idlePeriod(50);

    expect(failing(check)).toBe(0);
  });
});

describe("what Site Check remembers as ignored (3.17)", () => {
  it("keeps one-time tips marked Done, however many other things are ignored", async () => {
    const document = createStore<SiteDoc>()(() => starterSite());
    const others = Array.from({ length: SITE_CHECK_IGNORED_MAX }, (_, n) => `placeholders:${n}`);
    const saveIgnored = vi.fn(async (_ignored: readonly string[]) => true);
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: ["searchConsole:searchConsole", ...others],
      saveIgnored,
    });

    check.ignore("altText", "new");
    const saved: readonly string[] = saveIgnored.mock.calls.at(-1)?.[0] ?? [];
    expect(saved).toHaveLength(SITE_CHECK_IGNORED_MAX);
    expect(saved[0]).toBe("searchConsole:searchConsole");
    expect(saved.at(-1)).toBe("altText:new");

    // Sent once the first save has answered: one at a time (#2077).
    check.restoreIgnored();
    await vi.waitFor(() =>
      expect(saveIgnored).toHaveBeenLastCalledWith(["searchConsole:searchConsole"]),
    );
  });
  /** A save whose answer the test gives, and the store given it. */
  function answered(initial: readonly string[] = ["altText:kept"]) {
    const answers: ((remembered: boolean) => void)[] = [];
    const failures: ((error: Error) => void)[] = [];
    const saveIgnored = vi.fn(
      (_ignored: readonly string[]) =>
        new Promise<boolean>((resolve, reject) => {
          answers.push(resolve);
          failures.push(reject);
        }),
    );
    const onPutBack = vi.fn();
    const document = createStore<SiteDoc>()(() => starterSite());
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: initial,
      saveIgnored,
      onPutBack,
    });
    const ignored = () => [...check.state.getState().ignored];
    return { check, answers, failures, saveIgnored, onPutBack, ignored };
  }

  it("puts back what was ignored before, and says so, when a change can't be remembered (#2077)", async () => {
    const { check, answers, onPutBack, ignored } = answered();
    check.ignore("altText", "new");
    expect(ignored()).toEqual(["altText:kept", "altText:new"]);

    answers[0]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));
    expect(onPutBack).toHaveBeenCalledOnce();

    check.restoreIgnored();
    expect(ignored()).toEqual([]);
    answers[1]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));
    expect(onPutBack).toHaveBeenCalledTimes(2);
  });

  it("puts nothing back when a change can't be remembered but the one after it, holding it, is (#2077)", async () => {
    const { check, answers, saveIgnored, onPutBack, ignored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");
    // One save at a time: the second waits for the first's answer.
    expect(saveIgnored).toHaveBeenCalledOnce();

    answers[0]?.(false);
    await vi.waitFor(() => expect(saveIgnored).toHaveBeenCalledTimes(2));
    expect(saveIgnored).toHaveBeenLastCalledWith([
      "altText:kept",
      "altText:first",
      "altText:second",
    ]);
    expect(ignored()).toEqual(["altText:kept", "altText:first", "altText:second"]);
    answers[1]?.(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(ignored()).toEqual(["altText:kept", "altText:first", "altText:second"]);
    expect(onPutBack).not.toHaveBeenCalled();
  });

  it("sends only the newest of the changes made while a save is out (#2077)", async () => {
    const { check, answers, saveIgnored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");
    check.ignore("altText", "third");

    answers[0]?.(true);
    await vi.waitFor(() => expect(saveIgnored).toHaveBeenCalledTimes(2));
    expect(saveIgnored).toHaveBeenLastCalledWith([
      "altText:kept",
      "altText:first",
      "altText:second",
      "altText:third",
    ]);
  });

  it("puts back the list last remembered when two changes in a row can't be (#2077)", async () => {
    const { check, answers, onPutBack, ignored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");

    answers[0]?.(false);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));
    expect(onPutBack).toHaveBeenCalledOnce();
  });

  it("puts back the list an earlier change left when only the later one can't be remembered (#2077)", async () => {
    const { check, answers, ignored } = answered();
    check.ignore("altText", "first");
    check.ignore("altText", "second");

    answers[0]?.(true);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(false);
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept", "altText:first"]));
  });

  it("takes a save that fails outright as not remembered (#2077)", async () => {
    const { check, failures, onPutBack, ignored } = answered();
    check.ignore("altText", "new");

    failures[0]?.(new Error("gone"));
    await vi.waitFor(() => expect(ignored()).toEqual(["altText:kept"]));
    expect(onPutBack).toHaveBeenCalledOnce();
  });

  it("changes nothing for an answer that comes once it's disposed (#2077)", async () => {
    const { check, answers, onPutBack, ignored } = answered();
    check.ignore("altText", "new");
    check.dispose();

    answers[0]?.(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(ignored()).toEqual(["altText:kept", "altText:new"]);
    expect(onPutBack).not.toHaveBeenCalled();
  });

  it("remembers the list as it was sent, as many as a site keeps (#2077)", async () => {
    const many = Array.from({ length: SITE_CHECK_IGNORED_MAX }, (_, index) => `altText:${index}`);
    const { check, answers, ignored } = answered(many);
    check.ignore("altText", "one-more");
    answers[0]?.(true);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await Promise.resolve();
    check.ignore("altText", "and-another");
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(false);
    // Back to what the first save sent: the oldest one dropped, as the site keeps no more.
    await vi.waitFor(() => expect(ignored()).toEqual([...many.slice(1), "altText:one-more"]));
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
      catalogue: () => CATALOGUE,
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
    const check = createSiteCheck(document, {
      catalogue: () => CATALOGUE,
      ignored: [],
      saveIgnored: async () => true,
    });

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
      catalogue: () => CATALOGUE,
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
      catalogue: () => CATALOGUE,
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
