import { CATALOGUE_RESOURCE, createCommandApi } from "@webforge/commands";
import { type ImageMeta, insertPage, type MediaId, newId } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { type ComponentLibrary, siteLibrary } from "@webforge/site-components";
import { EXTRA_LABEL, EXTRA_TYPE, extraLibrary } from "@webforge/site-components/testing";
import { describe, expect, it, vi } from "vitest";
import { componentsFor } from "../../shared/component-list.js";
import { RESOURCE_QUERY } from "../../shared/ipc/ai.js";
import { mediaImageUrl } from "../../shared/ipc/media.js";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession, textSessionKey } from "../editor/editor-session.js";
import { installStepNotices, linksLeftBy } from "../editor/lost-links-notice.js";
import { createSiteWideConfirm } from "../shell/confirm-site-wide.js";
import {
  ownDrawingsForTest,
  preferencesForTest,
  sessionWith,
  siteWideForTest,
} from "../testing/fixtures.js";
import { linkedSite } from "../testing/linked-site.js";
import { answerRequest, commandHost } from "./command-host.js";

/** No code is checked in these tests. */
const UNCHECKED = {
  published: () => false,
  checkComponent: async () => ({ status: "failed" as const }),
  linksLeft: () => undefined,
};

function setup(mode: "design" | "content" = "design", library: ComponentLibrary = siteLibrary) {
  const session = createEditorSession(() => library, starterSite());
  const siteWide = createSiteWideConfirm({ askFirst: () => true });
  const host = commandHost(session, { getState: () => ({ mode }) as never }, siteWide, UNCHECKED);
  return { session, siteWide, host, api: createCommandApi(host) };
}

const confirmation = {
  action: "Allow Claude to Change the Theme?",
  confirm: "Allow",
  destructive: false,
  affectedPages: 3,
  skippable: false,
};

describe("commandHost (4.8)", () => {
  it("lists a site's own component by its type, name and place, and never gives its source (S19, C1)", () => {
    const SOURCE = "export default function SecretPriceCard() { return null; }";
    const card = {
      ...testComponent("pricecard0000000", { label: "Price card", place: "section" }),
      source: SOURCE,
    };
    const start = starterSite();
    start.components[card.id] = card;
    start.pages[start.homePageId]?.doc.content.push({
      type: card.type,
      props: { id: "card", text: "Cakes" },
    });
    const session = createEditorSession(componentsFor, start);
    const host = commandHost(
      session,
      { getState: () => ({ mode: "design" }) as never },
      createSiteWideConfirm({ askFirst: () => true }),
      UNCHECKED,
    );
    const api = createCommandApi(host);
    const home = { kind: "page" as const, pageId: start.homePageId };

    const listed = api.query("components", { place: "section" });
    expect(listed.status).toBe("done");
    expect(JSON.stringify(listed)).toContain(`"type":"${card.type}"`);
    expect(JSON.stringify(listed)).toContain('"label":"Price card"');
    // Whatever an AI app reads of the site: its outline, the page, the element, the type, the catalogue.
    const answers = [
      api.query("outline", {}),
      listed,
      api.query("components", { type: card.type }),
      api.query("pageTree", { location: home }),
      api.query("fields", { location: home, nodeId: "card" }),
      api.resource(CATALOGUE_RESOURCE.uri),
    ];
    for (const answer of answers) expect(JSON.stringify(answer)).not.toContain("SecretPriceCard");
    expect(JSON.stringify(answers[4])).toContain("Cakes");
  });

  it("moves a section of the site's own at the top of a page, and names it by its label (#2797)", async () => {
    const card = testComponent("pricecard0000000", { label: "Price card", place: "section" });
    const start = starterSite();
    start.components[card.id] = card;
    const content = start.pages[start.homePageId]?.doc.content;
    content?.push({ type: card.type, props: { id: "card" } });
    const session = createEditorSession(componentsFor, start);
    const host = commandHost(
      session,
      { getState: () => ({ mode: "design" }) as never },
      createSiteWideConfirm({ askFirst: () => true }),
      UNCHECKED,
    );
    const api = createCommandApi(host);
    const move = (parentId: string | null, slot: string | null) =>
      api.run(
        "moveNode",
        {
          location: { kind: "page", pageId: start.homePageId },
          nodeId: "card",
          parentId,
          slot,
          index: 0,
        },
        { app: "Claude" },
      );

    expect(await move("section-1", "content")).toEqual({
      status: "refused",
      message: "Price card can't go in Section's content.",
    });
    expect(await move(null, null)).toMatchObject({ status: "done" });
    const site = session.history.document.getState();
    expect(site.pages[site.homePageId]?.doc.content[0]?.props.id).toBe("card");
  });

  it("lists and adds the session's own components, not only Webforge's (#2158)", async () => {
    const { session, api } = setup("design", extraLibrary);
    const listed = api.query("components", { place: "element" });
    expect(JSON.stringify(listed)).toContain(EXTRA_LABEL);
    const home = { kind: "page" as const, pageId: session.history.document.getState().homePageId };
    const section = api.query("pageTree", { location: home });
    const sectionId =
      section.status === "done" ? (section.data as { id: string }[])[0]?.id : undefined;
    const added = await api.run(
      "addNode",
      { location: home, type: EXTRA_TYPE, parentId: sectionId, slot: "content" },
      { app: "Claude" },
    );
    expect(added).toMatchObject({ status: "done" });
  });

  it("shows the Home page when an AI app deletes the page shown, and undo shows it again (4.11)", async () => {
    const { session, siteWide, api } = setup();
    const home = session.history.document.getState().homePageId;
    // A page of the person's, shown.
    const other = newId("page");
    session.edit("insert", "Added page “Prices”", (draft) => insertPage(draft, other, "Prices"));
    session.showPage(other);

    const deleting = api.run("removePage", { pageId: other }, { app: "Claude" });
    // The person allows it, in the window's site-wide question (D7).
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    siteWide.answer(true);
    expect(await deleting).toMatchObject({ status: "done" });

    expect(session.ui.getState().pageId).toBe(home);
    session.history.undo();
    expect(session.ui.getState().pageId).toBe(other);
  });

  it("shows a new logo in the question by its thumbnail, and sets it once allowed (UA-8)", async () => {
    const site = starterSite();
    const logo: ImageMeta = {
      id: "media-logo" as MediaId,
      kind: "image",
      hash: "a".repeat(64),
      name: "logo",
      fileName: "logo.png",
      mimeType: "image/png",
      width: 400,
      height: 200,
      alt: "",
    };
    site.media[logo.id] = logo;
    const session = createEditorSession(() => siteLibrary, site);
    const siteWide = createSiteWideConfirm({ askFirst: () => true });
    const api = createCommandApi(
      commandHost(session, { getState: () => ({ mode: "design" }) as never }, siteWide, UNCHECKED),
    );

    const setting = api.run("updateSettings", { general: { logo: logo.id } }, { app: "Claude" });
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    expect(siteWide.current()?.pictures).toEqual([
      { label: "Logo", src: mediaImageUrl(logo, "thumbnail") },
    ]);
    siteWide.answer(true);

    expect(await setting).toMatchObject({ status: "done" });
    expect(session.history.document.getState().settings.general.logo).toBe(logo.id);
  });

  it("saves the plan's one version when the person allows it, named after the plan, and none if not (S26)", async () => {
    const { siteWide, api } = setup();
    const before = vi.fn();
    siteWide.setBeforeSiteWideAction(before);
    const plan = {
      title: "Build the site",
      commands: [{ name: "addPage", input: { title: "Menu" } }],
    };

    const declined = api.run("plan", plan, { app: "Claude" });
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    siteWide.answer(false);
    expect(await declined).toMatchObject({ status: "declined" });
    expect(before).not.toHaveBeenCalled();

    const allowed = api.run("plan", plan, { app: "Claude" });
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    siteWide.answer(true);
    expect(await allowed).toMatchObject({ status: "done" });
    expect(before).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ version: "Before Claude's changes: Build the site" }),
      { asked: true },
    );
  });

  it("makes an app's change to every page unasked, saving its version first, as main says (5.35)", async () => {
    const { session, siteWide, host } = setup();
    const before = vi.fn();
    siteWide.setBeforeSiteWideAction(before);
    const theme = {
      kind: "command",
      name: "setThemeTokens",
      input: { tokens: { spacing: "roomy" } },
      app: "Claude",
      appId: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      unasked: true,
    } as const;

    const done = await answerRequest(createCommandApi(host), theme);

    expect(done).toMatchObject({ status: "done", label: "AI (Claude): Changed the theme" });
    expect(siteWide.last()).toBeNull();
    // Version History's version, as before a change to every page that asks nothing (4.6).
    expect(before).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: "Allow Claude to Change the Theme?" }),
      { asked: false },
    );
    expect(session.history.state.getState().entries.at(-1)?.label).toBe(
      "AI (Claude): Changed the theme",
    );
  });

  it("offers a paired app's question to let it work without asking on this site, which allows the change too (UA-9)", async () => {
    const { siteWide, host } = setup();
    const letWork = vi.fn();
    const theme = {
      kind: "command",
      name: "setThemeTokens",
      input: { tokens: { spacing: "roomy" } },
      app: "Claude",
      appId: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
    } as const;

    const asking = answerRequest(createCommandApi(host), theme, undefined, undefined, letWork);
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    siteWide.current()?.allowAlways?.();
    siteWide.answer(true);
    expect(await asking).toMatchObject({ status: "done" });
    expect(letWork).toHaveBeenCalledExactlyOnceWith(
      "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
      "Claude",
    );

    // The assistant has no id of a paired app: its question offers nothing.
    const assistant = answerRequest(
      createCommandApi(host),
      { ...theme, appId: undefined, app: "Assistant" },
      undefined,
      undefined,
      letWork,
    );
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    expect(siteWide.current()?.allowAlways).toBeUndefined();
    siteWide.answer(false);
    await assistant;
  });

  it("keeps a renamed page's old address once the window's site has been published (#925)", async () => {
    const session = createEditorSession(() => siteLibrary, starterSite());
    let published = false;
    const host = commandHost(
      session,
      { getState: () => ({ mode: "design" }) as never },
      createSiteWideConfirm({ askFirst: () => true }),
      { ...UNCHECKED, published: () => published },
    );
    const api = createCommandApi(host);
    const page = newId("page");
    session.edit("insert", "Added page “Prices”", (draft) => insertPage(draft, page, "Prices"));
    const kept = () => session.history.document.getState().settings.search.keptAddresses;

    await api.run("renamePage", { pageId: page, title: "Price list" }, { app: "Claude" });
    expect(kept()).toBeUndefined();

    published = true;
    await api.run("renamePage", { pageId: page, title: "Our prices" }, { app: "Claude" });
    expect(kept()).toEqual([{ from: "price-list.html", page }]);
  });

  it("runs a command as the session's own edit, of its kind", () => {
    const { session, host } = setup();
    const added = vi.fn();
    session.onEntryAdded(added);
    const before = session.history.document.getState();
    host.run(
      "AI (Claude): Deleted Hero",
      (draft) => {
        draft.settings.general.name = "Rosa's";
      },
      "remove",
    );
    expect(session.history.document.getState().settings.general.name).toBe("Rosa's");
    expect(added).toHaveBeenCalledWith(
      expect.objectContaining({ label: "AI (Claude): Deleted Hero" }),
      "remove",
      false,
      before,
    );
  });

  it("tells the app, and the person, of the links its removal left behind (#2873)", async () => {
    const session = sessionWith(linkedSite());
    const show = vi.fn(() => "notice");
    const drawings = ownDrawingsForTest(session);
    installStepNotices(session, drawings, {
      show,
      dismiss: () => undefined,
      whenOff: (listener) => {
        listener();
        return () => undefined;
      },
    });
    const api = createCommandApi(
      commandHost(session, preferencesForTest(), siteWideForTest(), {
        published: () => false,
        checkComponent: async () => ({ status: "failed" }),
        linksLeft: linksLeftBy(drawings),
      }),
    );
    const location = { kind: "page", pageId: session.history.document.getState().homePageId };
    const removed = (nodeId: string) =>
      api.run("removeNode", { location, nodeId }, { app: "Claude" });

    const unlinked = await removed("team");
    expect(unlinked.status).toBe("done");
    expect(unlinked).not.toHaveProperty("note");
    expect(await removed("prices")).toMatchObject({
      status: "done",
      note: expect.stringMatching(
        /^This left 6 links on the website going to what was removed, from the menu, .*: runSiteCheck lists them\. Tell the person, or point them somewhere else\.$/,
      ),
    });
    expect(show).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        description: expect.stringContaining("6 links no longer go to the right place"),
      }),
    );
  });

  it("is editing while the person types in a text, or answers a question of their own", async () => {
    const { session, siteWide, host } = setup("content");
    expect(host.editing()).toBe(false);
    expect(host.mode()).toBe("content");

    const pageId = session.ui.getState().pageId;
    session.edit(
      "text",
      "Edited Heading text",
      (draft) => {
        draft.settings.general.name = "Typing";
      },
      { coalesceKey: textSessionKey(pageId, "heading", "text") },
    );
    expect(host.editing()).toBe(true);
    session.history.endSession(textSessionKey(pageId, "heading", "text"));
    expect(host.editing()).toBe(false);

    void siteWide.confirmSiteWide({
      action: "Delete page?",
      confirm: "Delete",
      destructive: false,
      affectedPages: 2,
      skippable: false,
    });
    expect(host.editing()).toBe(true);
    siteWide.answer(false);
    expect(host.editing()).toBe(false);

    // Answered yes, until the change has its version and is made (4.6).
    let saved: () => void = () => undefined;
    siteWide.setBeforeSiteWideAction(
      () =>
        new Promise<void>((resolve) => {
          saved = resolve;
        }),
    );
    const answered = siteWide.confirmSiteWide({
      action: "Delete page?",
      confirm: "Delete",
      destructive: false,
      affectedPages: 2,
      skippable: false,
    });
    siteWide.answer(true);
    expect(host.editing()).toBe(true);
    saved();
    await answered;
    expect(host.editing()).toBe(false);

    // A dialog changing the site live holds others' changes until it is done (3.13a).
    const release = session.hold();
    expect(host.editing()).toBe(true);
    release();
    release();
    expect(host.editing()).toBe(false);
  });

  it("asks in the window's site-wide question, and closes it when the time is up", async () => {
    const { siteWide, host } = setup();
    const allowed = host.confirm(confirmation, new AbortController().signal);
    expect(siteWide.current()).toEqual(confirmation);
    siteWide.answer(true);
    expect(await allowed).toBe(true);
    // Where a payment link goes now and would go is the question's description (S18).
    const repointed = {
      ...confirmation,
      description: "Payment link: from a.example to b.example.",
    };
    void host.confirm(repointed, new AbortController().signal);
    expect(siteWide.current()?.description).toBe(repointed.description);
    siteWide.answer(false);

    const timeout = new AbortController();
    const unanswered = host.confirm(confirmation, timeout.signal);
    timeout.abort();
    expect(await unanswered).toBe(false);
    expect(siteWide.current()).toBeNull();
  });

  it("leaves a question asked since alone when an earlier one's time is up", async () => {
    const { siteWide, host } = setup();
    const timeout = new AbortController();
    const first = host.confirm(confirmation, timeout.signal);
    const theirs = {
      action: "Delete page?",
      confirm: "Delete",
      destructive: false,
      affectedPages: 2,
      skippable: false,
    };
    void siteWide.confirmSiteWide(theirs);
    expect(await first).toBe(false);
    timeout.abort();
    expect(siteWide.current()).toBe(theirs);
  });
});

describe("answerRequest (4.8)", () => {
  it("answers a query and a command for the app that asked", async () => {
    const { api, session, siteWide } = setup();
    const outline = await answerRequest(api, { kind: "query", name: "outline", input: {} });
    expect(outline).toMatchObject({ status: "done", data: { name: "My site" } });
    const adding = answerRequest(api, {
      kind: "command",
      name: "addPage",
      input: { title: "Menu" },
      app: "Claude",
    });
    // A new page's menu entry changes every page, so the person is asked first (D7, 4.9).
    await vi.waitFor(() => expect(siteWide.current()).not.toBeNull());
    siteWide.answer(true);
    const page = await adding;
    expect(page).toMatchObject({ status: "done", label: "AI (Claude): Added page “Menu”" });
    expect(session.history.state.getState().entries.at(-1)?.label).toBe(
      "AI (Claude): Added page “Menu”",
    );
  });
});

describe("the catalogue resource (AIB-1)", () => {
  it("answers with the site's own list of components (#2158)", async () => {
    const { api } = setup("design", extraLibrary);

    const answer = await answerRequest(api, {
      kind: "query",
      name: RESOURCE_QUERY,
      input: { uri: CATALOGUE_RESOURCE.uri },
    });

    expect(answer.status).toBe("done");
    const text = answer.status === "done" && "data" in answer ? String(answer.data) : "";
    expect(JSON.parse(text).components[EXTRA_TYPE]).toMatchObject({ label: EXTRA_LABEL });
  });

  it("answers a resource it doesn't have as not found", async () => {
    const { api } = setup();

    const answer = await answerRequest(api, {
      kind: "query",
      name: RESOURCE_QUERY,
      input: { uri: "webforge://site" },
    });

    expect(answer.status).toBe("not-found");
  });
});

describe("what the person told the assistant (#3075)", () => {
  it("goes with a command to the check for made-up details", async () => {
    const { session, api } = setup();
    const { homePageId } = session.history.document.getState();
    const marks = async (told?: string[]) => {
      const response = await answerRequest(api, {
        kind: "command",
        name: "addNode",
        input: {
          location: { kind: "page", pageId: homePageId },
          type: "Hero",
          values: { title: "From £850" },
        },
        app: "Assistant",
        ...(told === undefined ? {} : { told }),
      });
      if (response.status !== "done" || !("label" in response)) throw new Error(response.status);
      const nodes = session.history.document.getState().pages[homePageId]?.doc.content ?? [];
      const props = nodes.find((node) => node.props.id === response.id)?.props;
      session.history.undo();
      return props?.examples;
    };
    expect(await marks(["amount:850.00"])).toBeUndefined();
    expect(await marks()).toEqual({ title: true });
  });
});
