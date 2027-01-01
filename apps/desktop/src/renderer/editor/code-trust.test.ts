import { allowListText, type NodeDoc, type SiteDoc } from "@webforge/model";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrustApi } from "../../shared/ipc/trust.js";
import { starterSite } from "../../shared/starter-site.js";
import { applyLook, lookChange } from "../clipboard/index.js";
import { sessionWith } from "../testing/fixtures.js";
import { toggleSelectedHidden } from "./bulk-layers.js";
import { type CodeAnswer, createCodeTrust } from "./code-trust.js";
import { currentPage, type EditorSession } from "./editor-session.js";
import { setLayerHidden } from "./layers.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const skimmer: NodeDoc = {
  type: "CustomCode",
  props: { id: "skim", code: "<script>skim()</script>" },
};

/** The starter site with code of its own: a script in Settings, an element, an allow-list. */
function siteWithCode(): SiteDoc {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return {
    ...site,
    code: { ...site.code, js: "go()" },
    settings: { ...site.settings, allowedExternalUrls: ["https://cdn.example.com/"] },
    pages: {
      ...site.pages,
      [site.homePageId]: { ...home, doc: { ...home.doc, content: [...home.doc.content, skimmer] } },
    },
  };
}

/** The starter site with `node` hidden on the home page, or as the Header's first section. */
function siteHiding(node: NodeDoc, where: "page" | "header" = "page"): SiteDoc {
  const site = starterSite();
  const hidden = { ...node, props: { ...node.props, hidden: true } };
  if (where === "header") return { ...site, layout: { ...site.layout, header: [hidden] } };
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  return {
    ...site,
    pages: {
      ...site.pages,
      [site.homePageId]: { ...home, doc: { ...home.doc, content: [...home.doc.content, hidden] } },
    },
  };
}

/** A piece as main is asked about it. */
type Asked = Parameters<TrustApi["trust"]>[1][number];
const siteCode = (text: string): Asked => ({ text, kind: "site" });
const component = (text: string): Asked => ({ text, kind: "component" });
/** A piece in the fake's record: a component's source apart from other code of the same text. */
const keyOf = ({ text, kind }: Asked) => (kind === "site" ? text : `${kind}:${text}`);

/** Main's trust calls, over a record that trusts `trusted`, by {@link keyOf}. */
function fakeTrust(trusted: Iterable<string> = []) {
  const kept = new Set(trusted);
  const api = {
    untrusted: vi.fn<TrustApi["untrusted"]>(async (_session, pieces) => ({
      status: "checked",
      untrusted: pieces.flatMap((piece, index) => (kept.has(keyOf(piece)) ? [] : [index])),
    })),
    trust: vi.fn<TrustApi["trust"]>(async (_session, pieces) => {
      for (const piece of pieces) kept.add(keyOf(piece));
      return { status: "trusted" };
    }),
  };
  return { api, kept };
}

/** What each test connected, disconnected after it. */
const connected: (() => void)[] = [];
afterEach(() => {
  for (const disconnect of connected.splice(0)) disconnect();
  vi.useRealTimers();
});

function setUp(site = siteWithCode(), trusted: Iterable<string> = []) {
  const session = sessionWith(site);
  const { api, kept } = fakeTrust(trusted);
  const review = vi.fn();
  const notify = vi.fn();
  const codeTrust = createCodeTrust({ api, session, sessionId: () => SESSION, review, notify });
  connected.push(codeTrust.connect());
  /** Answers the prompt with `answer` once it asks. */
  const answerWith = async (answer: CodeAnswer) => {
    await vi.waitFor(() => expect(codeTrust.question.getState().question).not.toBeNull());
    const asked = codeTrust.question.getState().question;
    asked?.answer(answer);
    return asked?.pieces ?? [];
  };
  /** What the next export would be asked about, answered with Cancel. */
  const asked = async () => {
    const deciding = codeTrust.confirm(session.history.document.getState());
    const pieces = await answerWith("cancel");
    await deciding;
    return pieces.map((piece) => piece.text);
  };
  return { session, api, kept, review, notify, codeTrust, answerWith, asked };
}

/** Writes `text` in Settings' Custom Code part `part`, as its field says it does. */
function write(session: EditorSession, part: "js" | "head" | "bodyEnd", text: string) {
  const before = session.history.document.getState().code[part];
  session.edit("props", "Changed Custom Code", (draft) => {
    draft.code[part] = text;
  });
  session.codeWritten(before, text);
}

describe("the code trust step (#649)", () => {
  it("goes on without asking when the owner trusts all of the site's code", async () => {
    const { codeTrust, session } = setUp(siteWithCode(), [
      "go()",
      "<script>skim()</script>",
      "https://cdn.example.com/",
    ]);

    const decision = await codeTrust.confirm(session.history.document.getState());

    expect(decision).toMatchObject({ go: true, allowListConfirmed: true });
    expect(codeTrust.question.getState().question).toBeNull();
  });

  it("asks about what isn't trusted, and Keep the code trusts it from now on", async () => {
    const { codeTrust, session, api, kept, answerWith } = setUp(siteWithCode(), ["go()"]);

    const deciding = codeTrust.confirm(session.history.document.getState());
    const pieces = await answerWith("keep");

    expect(pieces.map((piece) => piece.kind)).toEqual(["element", "allowList"]);
    expect(await deciding).toMatchObject({ go: true, allowListConfirmed: true });
    expect(api.trust).toHaveBeenCalledWith(SESSION, [
      siteCode("<script>skim()</script>"),
      siteCode("https://cdn.example.com/"),
    ]);
    expect(kept.has("<script>skim()</script>")).toBe(true);
  });

  it("Leave it out goes on without that code this time, its allowed addresses unconfirmed", async () => {
    const { codeTrust, session, api, answerWith } = setUp(siteWithCode(), ["go()"]);

    const deciding = codeTrust.confirm(session.history.document.getState());
    await answerWith("leave");
    const decision = await deciding;

    expect(decision.go).toBe(true);
    if (!decision.go) return;
    expect(decision.keeps("go()", "site")).toBe(true);
    expect(decision.keeps("<script>skim()</script>", "site")).toBe(false);
    // Another kind of the same text wasn't asked about, so it isn't left out for it.
    expect(decision.keeps("<script>skim()</script>", "component")).toBe(true);
    expect(decision.allowListConfirmed).toBe(false);
    expect(api.trust).not.toHaveBeenCalled();
  });

  it("asks about the code of one of the site's own components, by its name (C5, #2163)", async () => {
    const card = testComponent("pricecard0000000", { label: "Price card" });
    const site = testSite([testNode(card.type, "card")], {
      components: { [card.id]: { ...card, source: "card()" } },
    });
    const { codeTrust, api, answerWith } = setUp(site);

    const deciding = codeTrust.confirm(site);
    const pieces = await answerWith("keep");

    expect(pieces).toEqual([
      {
        kind: "component",
        name: "Price card",
        place: "element",
        on: site.homePageId,
        nodeId: "card",
        text: "card()",
      },
    ]);
    expect(await deciding).toMatchObject({ go: true });
    expect(api.trust).toHaveBeenCalledWith(SESSION, [component("card()")]);
  });

  it("Review shows the first piece and stops; closing the prompt stops too", async () => {
    const { codeTrust, session, review, answerWith } = setUp();

    const reviewing = codeTrust.confirm(session.history.document.getState());
    await answerWith("review");
    expect(await reviewing).toEqual({ go: false });
    expect(review).toHaveBeenCalledWith({ kind: "code", part: "js", text: "go()" });

    const closing = codeTrust.confirm(session.history.document.getState());
    await answerWith("cancel");
    expect(await closing).toEqual({ go: false });
  });

  it("stops, and says so, when trusting fails", async () => {
    const { codeTrust, session, api, notify, answerWith } = setUp();
    api.trust.mockResolvedValueOnce({ status: "failed", reason: "unknown" });

    const deciding = codeTrust.confirm(session.history.document.getState());
    await answerWith("keep");

    expect(await deciding).toEqual({ go: false });
    expect(notify).toHaveBeenCalledWith("trust-failed");
  });

  it("follows whether the site's allowed addresses are confirmed, for Site Check", async () => {
    const { codeTrust, session, kept } = setUp(siteWithCode());
    await Promise.resolve();
    expect(codeTrust.allowListConfirmed.getState()).toBe(false);

    kept.add("https://cdn.example.com/\nhttps://fonts.example.com/");
    vi.useFakeTimers();
    session.edit("insert", "Imported settings", (draft) => {
      draft.settings.allowedExternalUrls.push("https://fonts.example.com/");
    });
    await vi.advanceTimersByTimeAsync(400);
    vi.useRealTimers();
    await vi.waitFor(() => expect(codeTrust.allowListConfirmed.getState()).toBe(true));
  });

  /** The allowed addresses changed to `url`'s, and the check that follows started. */
  async function changeAllowList(session: EditorSession, url: string) {
    session.edit("insert", "Imported settings", (draft) => {
      draft.settings.allowedExternalUrls = [url];
    });
    await vi.advanceTimersByTimeAsync(400);
  }
  type Checked = Awaited<ReturnType<TrustApi["untrusted"]>>;

  it("keeps the latest check's answer: one a later check overtook sets nothing (#2499)", async () => {
    const { codeTrust, session, api } = setUp(siteWithCode());
    await Promise.resolve();
    const first = Promise.withResolvers<Checked>();
    const second = Promise.withResolvers<Checked>();
    api.untrusted.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.useFakeTimers();
    await changeAllowList(session, "https://one.example.com/");
    await changeAllowList(session, "https://two.example.com/");
    vi.useRealTimers();
    expect(api.untrusted).toHaveBeenCalledTimes(3);

    // The later check says the addresses are confirmed; the earlier, that they aren't.
    second.resolve({ status: "checked", untrusted: [] });
    await vi.waitFor(() => expect(codeTrust.allowListConfirmed.getState()).toBe(true));
    first.resolve({ status: "checked", untrusted: [0] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(codeTrust.allowListConfirmed.getState()).toBe(true);
  });

  it("sets nothing from a check that answers after the site closed (#2499)", async () => {
    const { codeTrust, session, api } = setUp(siteWithCode());
    await Promise.resolve();
    const held = Promise.withResolvers<Checked>();
    api.untrusted.mockReturnValueOnce(held.promise);
    vi.useFakeTimers();
    await changeAllowList(session, "https://one.example.com/");
    vi.useRealTimers();
    for (const disconnect of connected.splice(0)) disconnect();

    held.resolve({ status: "checked", untrusted: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(codeTrust.allowListConfirmed.getState()).toBe(false);
  });
});

describe("what the owner writes (#649)", () => {
  it("is trusted once they stop, never the steps on the way", async () => {
    const { session, api } = setUp(starterSite());
    vi.useFakeTimers();
    for (const js of ["m", "mi", "mine()"]) write(session, "js", js);
    expect(api.trust).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);

    expect(api.trust).toHaveBeenCalledOnce();
    expect(api.trust).toHaveBeenCalledWith(SESSION, [siteCode("mine()")]);
  });

  it("is trusted before an export asks, so it's never asked about", async () => {
    const { session, api, codeTrust } = setUp(starterSite());
    write(session, "js", "mine()");

    expect(await codeTrust.confirm(session.history.document.getState())).toMatchObject({
      go: true,
    });
    expect(api.trust).toHaveBeenCalledWith(SESSION, [siteCode("mine()")]);
    expect(codeTrust.question.getState().question).toBeNull();
  });

  it("stays trusted as they change code they trust", async () => {
    const site = starterSite();
    const { session, api } = setUp({ ...site, code: { ...site.code, js: "go()" } }, ["go()"]);
    vi.useFakeTimers();
    for (const js of ["go(1)", "go(12)"]) write(session, "js", js);
    await vi.advanceTimersByTimeAsync(1000);

    expect(api.trust).toHaveBeenCalledWith(SESSION, [siteCode("go(12)")]);
  });

  it("leaves code they changed but haven't confirmed to the prompt, whole", async () => {
    const { session, api, asked } = setUp(siteWithCode(), ["<script>skim()</script>"]);
    vi.useFakeTimers();
    // A fix to a line of the file's script, and an address added to its list.
    for (const js of ["go(1)", "go(12)"]) write(session, "js", js);
    const before = allowListText(session.history.document.getState().settings.allowedExternalUrls);
    session.edit("props", "Changed Custom Code", (draft) => {
      draft.settings.allowedExternalUrls.push("https://mine.example.com/");
    });
    session.codeWritten(
      before,
      allowListText(session.history.document.getState().settings.allowedExternalUrls),
    );
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();

    expect(api.trust).not.toHaveBeenCalled();
    expect(await asked()).toEqual([
      "go(12)",
      "https://cdn.example.com/\nhttps://mine.example.com/",
    ]);
  });

  it("is trusted when the window's areas disconnect just after it's written", async () => {
    const { session, api } = setUp(starterSite());
    vi.useFakeTimers();
    write(session, "js", "mine()");
    for (const disconnect of connected.splice(0)) disconnect();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.trust).toHaveBeenCalledWith(SESSION, [siteCode("mine()")]);
  });

  it("isn't followed once the window's areas disconnect", async () => {
    const { session, api } = setUp(starterSite());
    for (const disconnect of connected.splice(0)) disconnect();
    vi.useFakeTimers();
    write(session, "js", "mine()");
    await vi.advanceTimersByTimeAsync(1000);

    expect(api.trust).not.toHaveBeenCalled();
  });
});

describe("what trusts no code (#649)", () => {
  /** After `act`, nothing was trusted, and the next export asks about the skimmer. */
  async function asksAfter(site: SiteDoc, act: (session: EditorSession) => void) {
    const { session, api, asked } = setUp(site);
    vi.useFakeTimers();
    act(session);
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();

    expect(api.trust).not.toHaveBeenCalled();
    expect(await asked()).toContain("<script>skim()</script>");
  }

  it("a paste, an Undo and a Redo", async () => {
    await asksAfter(starterSite(), (session) => {
      session.edit("insert", "Pasted Custom Code", (draft) => {
        draft.pages[draft.homePageId]?.doc.content.push(skimmer);
      });
      session.history.undo();
      session.history.redo();
      expect(currentPage(session)?.doc.content).toContainEqual(skimmer);
    });
  });

  it("showing a hidden Custom Code element in Layers", async () => {
    await asksAfter(siteHiding(skimmer), (session) => setLayerHidden(session, "skim", false));
  });

  it("showing several at once", async () => {
    await asksAfter(siteHiding(skimmer), (session) => {
      session.selectElements(["skim"]);
      toggleSelectedHidden(session);
    });
  });

  it("showing the Header with its eye", async () => {
    await asksAfter(siteHiding(skimmer, "header"), (session) =>
      setLayerHidden(session, "skim", false),
    );
  });

  it("Apply Look to Every, which gives the look alone", async () => {
    const site = siteWithCode();
    const mine: NodeDoc = {
      type: "CustomCode",
      props: { id: "mine", code: "<p>Mine</p>", lookOpacity: "50" },
    };
    site.pages[site.homePageId]?.doc.content.push(mine);
    await asksAfter(site, (session) => {
      session.select("mine");
      const change = lookChange(session, "site");
      expect(change?.targets.map((each) => each.node.props.id)).toEqual(["skim"]);
      if (change !== undefined) expect(applyLook(session, change)).toBe(true);
      const skim = currentPage(session)?.doc.content.find((each) => each.props.id === "skim");
      expect(skim?.props).toMatchObject({ code: "<script>skim()</script>", lookOpacity: "50" });
    });
  });
});

describe("the code a build leaves out, for Site Check's page sizes (#2286)", () => {
  it("gives the pieces that aren't trusted, asking the person nothing", async () => {
    const { codeTrust, session } = setUp(siteWithCode(), ["go()"]);
    const pieces = await codeTrust.untrustedPieces(session.history.document.getState());
    expect(pieces?.map((piece) => piece.text)).toContain("<script>skim()</script>");
    expect(pieces?.map((piece) => piece.text)).not.toContain("go()");
    expect(codeTrust.question.getState().question).toBeNull();
  });

  it("waits for what the owner wrote just now to be trusted, asking them nothing", async () => {
    const { codeTrust, session } = setUp(starterSite());
    write(session, "js", "mine()");
    await codeTrust.writtenTrusted();
    await expect(codeTrust.untrustedPieces(session.history.document.getState())).resolves.toEqual(
      [],
    );
    expect(codeTrust.question.getState().question).toBeNull();
  });

  it("gives nothing when main can't say", async () => {
    const { codeTrust, session, api } = setUp();
    api.untrusted.mockRejectedValue(new Error("IPC failed"));
    await expect(
      codeTrust.untrustedPieces(session.history.document.getState()),
    ).resolves.toBeUndefined();
  });
});

describe("the code trust step and the site's CSS (#975)", () => {
  const TRACKER = 'body { background: image-set("https://tracker.example/p.png" 1x); }';
  /** The starter site with `css` as its stylesheet, as a file from elsewhere has it. */
  const siteWithCss = (css: string): SiteDoc => {
    const site = starterSite();
    return { ...site, code: { ...site.code, css } };
  };

  it("asks about CSS from elsewhere that loads files, and Leave it out builds without it", async () => {
    const { codeTrust, session, answerWith } = setUp(siteWithCss(TRACKER));

    const deciding = codeTrust.confirm(session.history.document.getState());
    const pieces = await answerWith("leave");
    const decision = await deciding;

    expect(pieces).toEqual([{ kind: "code", part: "css", text: TRACKER }]);
    if (!decision.go) throw new Error("stopped");
    expect(decision.keeps(TRACKER, "site")).toBe(false);
  });

  it("never asks about CSS that only changes how the site looks", async () => {
    const { codeTrust, session } = setUp(siteWithCss(".hero { color: red; padding: 2rem; }"));

    expect(await codeTrust.confirm(session.history.document.getState())).toMatchObject({
      go: true,
    });
    expect(codeTrust.question.getState().question).toBeNull();
  });
});

describe("the code of the site's own components (C7, #2165)", () => {
  const card = testComponent("card000000000000", { label: "Price card" });
  const other = { ...testComponent("other00000000000"), source: "other()" };
  const withOwn = (): SiteDoc => ({
    ...starterSite(),
    components: { [card.id]: card, [other.id]: other },
  });
  const untrusted = ({ codeTrust }: ReturnType<typeof setUp>) => [
    ...codeTrust.untrustedComponents.getState(),
  ];

  it("follows which aren't trusted, as the site changes and code is kept", async () => {
    const window = setUp(withOwn(), [keyOf(component(other.source))]);
    await vi.waitFor(() => expect(untrusted(window)).toEqual([card.id]));
    // The same answer again is no change, which would draw the Add panel for nothing.
    const said = window.codeTrust.untrustedComponents.getState();
    const asked = window.api.untrusted.mock.calls.length;
    window.session.edit("props", "Changed", (draft) => {
      const own = draft.components[card.id];
      if (own !== undefined) own.kept = true;
    });
    await vi.waitFor(() => expect(window.api.untrusted.mock.calls.length).toBeGreaterThan(asked));
    await window.api.untrusted.mock.results.at(-1)?.value;
    await Promise.resolve();
    expect(window.codeTrust.untrustedComponents.getState()).toBe(said);
    expect(await window.codeTrust.trustSource(card.source)).toBe(true);
    await vi.waitFor(() => expect(untrusted(window)).toEqual([]));
    window.session.edit("props", "Changed", (draft) => {
      const own = draft.components[card.id];
      if (own !== undefined) own.source = "changed()";
    });
    await vi.waitFor(() => expect(untrusted(window)).toEqual([card.id]));
  });

  it("keeps a component's code and the same text as Custom Code apart (#2165)", async () => {
    const shared = "<script>both()</script>";
    const doc = {
      ...withOwn(),
      components: { [card.id]: { ...card, source: shared } },
      code: { ...starterSite().code, js: shared },
    };
    const window = setUp(doc, [shared]);
    // The site's own script of that text is trusted, and the component isn't.
    await vi.waitFor(() => expect(untrusted(window)).toEqual([card.id]));
    const { codeTrust, session, asked } = setUp(doc);
    expect(await codeTrust.trustSource(shared)).toBe(true);
    // The component is, and the script is still asked about.
    expect(await asked()).toEqual([shared]);
    expect(session.history.document.getState().code.js).toBe(shared);
  });

  it("asks about one alone, and trusts its code only on Keep the Code", async () => {
    const { codeTrust, api } = setUp(withOwn());
    const question = () => codeTrust.componentQuestion.getState().question;
    const refused = codeTrust.confirmComponent(card.id);
    expect(question()?.name).toBe("Price card");
    question()?.answer(false);
    expect(await refused).toBe(false);
    expect(api.trust).not.toHaveBeenCalled();
    const kept = codeTrust.confirmComponent(card.id);
    question()?.answer(true);
    expect(await kept).toBe(true);
    expect(api.trust).toHaveBeenCalledExactlyOnceWith(SESSION, [component(card.source)]);
    expect(question()).toBeNull();
  });

  it("trusts nothing of one that changed, or went, while the question was open", async () => {
    const { codeTrust, api, session, notify } = setUp(withOwn());
    for (const change of ["changed", "gone"] as const) {
      const asking = codeTrust.confirmComponent(card.id);
      session.edit("props", "Changed", (draft) => {
        const own = draft.components[card.id];
        if (change === "gone") delete draft.components[card.id];
        else if (own !== undefined) own.source = "changed()";
      });
      codeTrust.componentQuestion.getState().question?.answer(true);
      expect(await asking).toBe(false);
      expect(notify).toHaveBeenLastCalledWith("code-changed");
    }
    expect(api.trust).not.toHaveBeenCalled();
  });

  it("asks by its name with nothing in it that turns or hides the question's words", async () => {
    const { codeTrust, session } = setUp(withOwn());
    session.edit("props", "Renamed", (draft) => {
      const own = draft.components[card.id];
      if (own !== undefined) own.descriptor.label = "Price\n\u202Ecard";
    });
    const asking = codeTrust.confirmComponent(card.id);
    const { question } = codeTrust.componentQuestion.getState();
    expect(question?.name).toBe("Price card");
    question?.answer(false);
    expect(await asking).toBe(false);
  });

  /** `site` with the card on its home page. */
  const siteWith = (site: SiteDoc): SiteDoc => {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    const content = [...home.doc.content, testNode(card.type, "own")];
    return {
      ...site,
      pages: { ...site.pages, [home.id]: { ...home, doc: { ...home.doc, content } } },
    };
  };

  describe("one an AI wrote while the site is open (C12, #2170)", () => {
    /** The window, with `card` written by an AI and on the home page. */
    const written = () => {
      const made = setUp(siteWith(withOwn()));
      made.session.writtenCode.add({ component: card, losing: [], by: { app: "Assistant" } });
      const draft = () => made.codeTrust.draftQuestion.getState().question;
      return { ...made, draft };
    };

    it("is reviewed, in place of the question for any other", async () => {
      const { codeTrust, draft } = written();
      const asking = codeTrust.confirmComponent(card.id);
      expect(draft()?.id).toBe(card.id);
      expect(codeTrust.componentQuestion.getState().question).toBeNull();
      draft()?.answer(true);
      expect(await asking).toBe(true);
    });

    it("is reviewed from the export prompt's Review too, and no other component is", async () => {
      for (const isWritten of [true, false]) {
        const { codeTrust, session, review, draft, answerWith } = written();
        if (!isWritten) {
          session.edit("props", "Changed", (site) => {
            const own = site.components[card.id];
            if (own !== undefined) own.source = "somebody else's";
          });
        }
        const deciding = codeTrust.confirm(session.history.document.getState());
        await answerWith("review");
        await deciding;
        expect(review).toHaveBeenCalledOnce();
        expect(draft()?.id).toBe(isWritten ? card.id : undefined);
      }
    });

    it("isn't asked about once the site is closed", async () => {
      const { codeTrust, draft } = written();
      const asking = codeTrust.confirmComponent(card.id);
      for (const disconnect of connected.splice(0)) disconnect();
      expect(await asking).toBe(false);
      expect(draft()).toBeNull();
    });
  });

  it("says which sources aren't trusted, and nothing when main can't", async () => {
    const { codeTrust, api } = setUp(withOwn(), [keyOf(component("mine"))]);
    expect(await codeTrust.untrustedSources(["mine", "theirs"])).toEqual(new Set(["theirs"]));
    api.untrusted.mockRejectedValueOnce(new Error("gone"));
    expect(await codeTrust.untrustedSources(["mine"])).toBeUndefined();
  });

  it("says when its code couldn't be trusted", async () => {
    const { codeTrust, api, notify } = setUp(withOwn());
    api.trust.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    const asking = codeTrust.confirmComponent(card.id);
    codeTrust.componentQuestion.getState().question?.answer(true);
    expect(await asking).toBe(false);
    expect(notify).toHaveBeenCalledExactlyOnceWith("trust-failed");
  });
});
