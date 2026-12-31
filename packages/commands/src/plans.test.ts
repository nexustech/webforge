import type { SiteDoc } from "@webforge/model";
import { testImage } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import { createCommandApi } from "./api.js";
import { app, content, home, setup } from "./api.test-helper.js";
import { COMMANDS } from "./commands.js";

/** The test site's About page's id. */
const aboutOf = (doc: SiteDoc) => {
  const page = Object.values(doc.pages).find((each) => each.title === "About");
  if (page === undefined) throw new Error("no About page");
  return page.id;
};

describe("a plan (4.12a, AIB-6)", () => {
  it("is one summary, one Allow and one undo step for everything in it", async () => {
    const { host, history, confirm } = setup();
    const api = createCommandApi(host);
    const before = history.document.getState();
    const about = aboutOf(before);

    const result = await api.run(
      "plan",
      {
        title: "Build the Rapidfix site",
        commands: [
          { name: "addPage", input: { title: "Services" } },
          { name: "removePage", input: { pageId: about } },
          { name: "addNode", input: { location: home(history), type: "Hero" } },
          {
            name: "editText",
            input: { location: home(history), nodeId: "heading", field: "text", text: "Rapidfix" },
          },
          { name: "updateSettings", input: { contact: { phone: "01234 567890" } } },
          { name: "setThemeTokens", input: { tokens: { radius: { box: "l" } } } },
        ],
      },
      app,
    );

    expect(result).toMatchObject({ status: "done", label: "AI (Claude): Build the Rapidfix site" });
    expect(confirm).toHaveBeenCalledOnce();
    const asked = confirm.mock.calls[0]?.[0];
    expect(asked?.action).toBe("Allow Claude to Make These Changes: Build the Rapidfix site?");
    // The Allow saves the plan's one version, named after it (S26).
    expect(asked?.version).toBe("Before Claude's changes: Build the Rapidfix site");
    expect(asked?.description).toContain("It adds the page “Services”.");
    expect(asked?.description).toContain("It deletes the page “About”.");
    expect(asked?.description).toContain("It changes the theme.");
    expect(asked?.description).toContain(
      "Sections and elements: 1 added, 1 changed, 0 moved, 0 removed.",
    );
    // What each would have asked on its own, the phone named from and to.
    expect(asked?.description).toContain("On their own, these would each have asked first:");
    expect(asked?.description).toContain("Allow Claude to Delete the Page “About”?");
    expect(asked?.description).toContain("Phone number: from no address to 01234 567890.");
    expect(asked?.description).toContain("Allow Claude to Change the Theme?");

    const after = history.document.getState();
    expect(history.state.getState().entries).toHaveLength(1);
    expect(after.pages[about]).toBeUndefined();
    expect(Object.values(after.pages).map(({ title }) => title)).toContain("Services");
    expect(after.settings.contact.phone).toBe("01234 567890");
    expect(content(history).map(({ type }) => type)).toContain("Hero");
    history.undo();
    expect(history.document.getState()).toEqual(before);
  });

  it("names a step's settings in one paragraph, as the rest of its question is (#3151)", async () => {
    const { host, confirm } = setup();
    const input = { general: { language: "fr" }, search: { includeSitemap: false } };
    await createCommandApi(host).run(
      "plan",
      { title: "In French", commands: [{ name: "updateSettings", input }] },
      app,
    );
    expect(confirm.mock.calls[0]?.[0].description).toContain(
      "Language: from English to French. Include a sitemap for search engines: from yes to no.",
    );
  });

  it("says once where its picture swaps cleared alt text: ten swaps, a short note (#1371)", async () => {
    const picture = (id: string) =>
      testImage(id, {
        fileName: `${id}.png`,
        mimeType: "image/png",
        width: 400,
        height: 100,
        alt: "",
      });
    const charcoal = picture("media-charcoal");
    const white = picture("media-white");
    const ids = Array.from({ length: 10 }, (_, index) => `logo-${index}`);
    const { host, history } = setup(true, (doc) => {
      doc.media[charcoal.id] = charcoal;
      doc.media[white.id] = white;
      doc.pages[doc.homePageId]?.doc.content.push(
        ...ids.map((id) => ({
          type: "Image",
          props: { id, image: { mediaId: charcoal.id, alt: "Webforge" } },
        })),
      );
    });
    const api = createCommandApi(host);
    const swap = (nodeId: string, mediaId: string) => ({
      name: "updateFields",
      input: { location: home(history), nodeId, values: { image: { mediaId } } },
    });

    const result = await api.run(
      "plan",
      {
        title: "Change every logo",
        commands: [
          ...ids.map((id) => swap(id, white.id)),
          // Swapped back and again: still named once.
          swap("logo-0", charcoal.id),
          swap("logo-0", white.id),
        ],
      },
      app,
    );

    expect(result).toMatchObject({ status: "done" });
    const note = "note" in result ? (result.note ?? "") : "";
    for (const id of ids) {
      expect(note.split(`element "${id}" ("image")`)).toHaveLength(2);
    }
    // One sentence of where, one of what to do: short however many swaps.
    expect(note.match(/Ask the person/g)).toHaveLength(1);
    expect(note.length).toBeLessThan(600);
  });

  it("names the pages it renames, moves and hides, which ask nothing on their own", async () => {
    const { host, history, confirm } = setup();
    const doc = history.document.getState();
    const about = aboutOf(doc);

    const result = await createCommandApi(host).run(
      "plan",
      {
        title: "Tidy the pages",
        commands: [
          { name: "renamePage", input: { pageId: about, title: "About us" } },
          { name: "movePage", input: { pageId: about, direction: "up" } },
          { name: "updatePageSettings", input: { pageId: about, description: "Who we are" } },
          { name: "updatePageSettings", input: { pageId: doc.homePageId, hideFromSearch: true } },
          {
            name: "updatePageSettings",
            input: { pageId: about, title: "Our story", hideFromNavigation: true },
          },
        ],
      },
      app,
    );

    expect(result).toMatchObject({ status: "done" });
    const description = confirm.mock.calls[0]?.[0].description;
    expect(description).toContain("It renames the page “About” to “About us”.");
    expect(description).toContain("It renames the page “About us” to “Our story”.");
    // One page moved is "the page", as plural() picks it (#1754).
    expect(description).toContain("It moves the page “About us”.");
    expect(description).toContain("It changes the Page Settings of “About us” and “Home”.");
    // The switches that decide whether a page is found, from and to, by its title after.
    expect(description).toContain("“Home”: Hide this page from search engines, from no to yes.");
    expect(description).toContain("“Our story”: Hide in menu, from no to yes.");
    expect(description).not.toContain("Sections and elements");
  });

  it("plans a 200-step build without copying the whole site at each step", async () => {
    const { host, history } = setup();
    const copies = vi.spyOn(globalThis, "structuredClone");

    const result = await createCommandApi(host).run(
      "plan",
      {
        title: "Write the heading",
        commands: Array.from({ length: 200 }, (_, at) => ({
          name: "editText",
          input: { location: home(history), nodeId: "heading", field: "text", text: `Draft ${at}` },
        })),
      },
      app,
    );

    expect(result).toMatchObject({ status: "done" });
    expect(copies).not.toHaveBeenCalled();
    expect(history.state.getState().entries).toHaveLength(1);
    copies.mockRestore();
  });

  it("changes nothing when one command can't be done, saying which, and asks nothing", async () => {
    const { host, history, confirm } = setup();
    const api = createCommandApi(host);
    const before = history.document.getState();

    const result = await api.run(
      "plan",
      {
        title: "Build it",
        commands: [
          { name: "addPage", input: { title: "Services" } },
          { name: "addNode", input: { location: home(history), type: "Carousel3000" } },
        ],
      },
      app,
    );

    expect(result).toMatchObject({ status: "invalid" });
    expect((result as { message: string }).message).toMatch(
      /^Command 2 \(addNode\): There is no component "Carousel3000"\..* Nothing changed\.$/,
    );
    expect(confirm).not.toHaveBeenCalled();
    expect(history.document.getState()).toBe(before);
  });

  it("plans each command against the site as the ones before it leave it", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);
    const about = aboutOf(history.document.getState());

    // The page is gone by the time the second command is planned.
    const result = await api.run(
      "plan",
      {
        title: "Tidy the pages",
        commands: [
          { name: "removePage", input: { pageId: about } },
          { name: "renamePage", input: { pageId: about, title: "About us" } },
        ],
      },
      app,
    );

    expect(result).toMatchObject({ status: "not-found" });
    expect((result as { message: string }).message).toMatch(/^Command 2 \(renamePage\): /);
  });

  it("changes nothing when the person says no, and holds no plan of its own", async () => {
    const declined = setup(false);
    const before = declined.history.document.getState();
    expect(
      await createCommandApi(declined.host).run(
        "plan",
        { title: "Build it", commands: [{ name: "addPage", input: { title: "Services" } }] },
        app,
      ),
    ).toMatchObject({ status: "declined" });
    expect(declined.history.document.getState()).toBe(before);

    const nested = await createCommandApi(setup().host).run(
      "plan",
      {
        title: "Plans in plans",
        commands: [{ name: "plan", input: { title: "Inner", commands: [] } }],
      },
      app,
    );
    expect(nested).toMatchObject({ status: "invalid" });
  });

  it("tells the window the pages it deletes, so one shown is replaced by the Home page", async () => {
    const { host, history } = setup();
    const about = aboutOf(history.document.getState());

    await createCommandApi(host).run(
      "plan",
      {
        title: "Fewer pages",
        commands: [{ name: "removePage", input: { pageId: about } }],
      },
      app,
    );

    expect(host.run).toHaveBeenCalledWith(
      "AI (Claude): Fewer pages",
      expect.any(Function),
      "remove",
      [about],
    );
  });
});

describe("each command's part of a plan's summary (#981)", () => {
  it("is its own, so a command without one can't be a step", () => {
    // Code is checked before it's planned, which a plan has no time for (#2169).
    const none = Object.entries(COMMANDS).filter(([, command]) => !("summarize" in command));
    expect(none.map(([name]) => name).sort()).toEqual(["changeComponent", "createComponent"]);
    // One written without it doesn't compile: define.test.ts.
  });
});

describe("a plan in Content mode (4.12a, §5.10)", () => {
  it("runs when every command in it is content, and is refused whole when one isn't", async () => {
    const allowed = setup();
    allowed.host.mode = () => "content";
    expect(
      await createCommandApi(allowed.host).run(
        "plan",
        {
          title: "New words",
          commands: [
            {
              name: "editText",
              input: {
                location: home(allowed.history),
                nodeId: "heading",
                field: "text",
                text: "Hello",
              },
            },
            { name: "updateSettings", input: { general: { name: "Rapidfix" } } },
          ],
        },
        app,
      ),
    ).toMatchObject({ status: "done" });

    const refused = setup();
    refused.host.mode = () => "content";
    const before = refused.history.document.getState();
    expect(
      await createCommandApi(refused.host).run(
        "plan",
        {
          title: "New words and a section",
          commands: [
            {
              name: "editText",
              input: {
                location: home(refused.history),
                nodeId: "heading",
                field: "text",
                text: "Hello",
              },
            },
            { name: "addNode", input: { location: home(refused.history), type: "Hero" } },
          ],
        },
        app,
      ),
    ).toMatchObject({ status: "refused" });
    expect(refused.history.document.getState()).toBe(before);
  });
});

describe("a long plan's question (S30, #795)", () => {
  it("says a change to Site Settings first, set apart, and cuts long lists and titles short", async () => {
    const { host, confirm } = setup();
    const pages = Array.from({ length: 150 }, (_, at) => ({
      name: "addPage",
      input: { title: at === 0 ? `Services ${"x".repeat(150)}` : `Service ${at}` },
    }));

    await createCommandApi(host).run(
      "plan",
      {
        title: "Add service pages",
        commands: [
          ...pages.slice(0, 75),
          // Buried in the middle of the plan.
          { name: "updateSettings", input: { contact: { phone: "09999 999999" } } },
          ...pages.slice(75),
        ],
      },
      app,
    );

    const description = confirm.mock.calls[0]?.[0].description ?? "";
    const [first, ...rest] = description.split("\n\n");
    expect(first).toMatch(
      /^Check these first: .* Allow Claude to Change Site Settings: Contact & hours\? Phone number: from no address to 09999 999999\.$/,
    );
    expect(rest.join(" ")).not.toContain("09999");
    // 150 pages: ten named, the rest counted, and the long title cut short.
    expect(description).toContain("and 140 more.");
    expect(description).toContain(`“Services ${"x".repeat(50)}…”`);
    expect(description).not.toContain("Service 11");
  });

  it("counts one more in the singular: a page, a question (B10)", async () => {
    const { host, history, confirm } = setup();
    const api = createCommandApi(host);
    // Eleven more pages than the site had, to rename and hide in the plan.
    for (let at = 0; at < 11; at += 1) {
      await api.run("addPage", { title: `Service ${at}` }, app);
    }
    const added = Object.values(history.document.getState().pages).filter(({ title }) =>
      title.startsWith("Service "),
    );
    expect(added).toHaveLength(11);
    confirm.mockClear();

    await api.run(
      "plan",
      {
        title: "Tidy the services",
        commands: [
          ...added.map(({ id }, at) => ({
            name: "updatePageSettings",
            input: { pageId: id, title: `Repair ${at}`, hideFromNavigation: true },
          })),
          // Eleven changes to the Header, each of which would have asked on its own.
          ...Array.from({ length: 11 }, (_, at) => ({
            name: "editText",
            input: {
              location: { kind: "layout", part: "header" },
              nodeId: "header",
              field: "siteName",
              text: `Rosa's ${at}`,
            },
          })),
        ],
      },
      app,
    );

    const description = confirm.mock.calls[0]?.[0].description ?? "";
    expect(description).toContain("It renames 1 more page.");
    expect(description).toContain("It hides or shows 1 more page.");
    expect(description).toContain("And 1 more question like these.");
  });

  it("counts one more page in a list in the singular, and names one page added as one (#1754)", async () => {
    const { host, confirm } = setup();
    const pages = (count: number) =>
      Array.from({ length: count }, (_, at) => ({
        name: "addPage",
        input: { title: `Service ${at}` },
      }));
    const api = createCommandApi(host);

    await api.run("plan", { title: "Add the services", commands: pages(11) }, app);
    expect(confirm.mock.calls[0]?.[0].description ?? "").toContain("and 1 more.");

    confirm.mockClear();
    await api.run("plan", { title: "Add one", commands: pages(1) }, app);
    expect(confirm.mock.calls[0]?.[0].description ?? "").toContain("It adds the page “Service 0”.");
  });

  it("never cuts a title inside an emoji", async () => {
    const { host, confirm } = setup();
    // The emoji's two UTF-16 halves straddle where a cut by code units would fall.
    const title = `${"x".repeat(58)}\u{1F35E}${"y".repeat(20)}`;

    await createCommandApi(host).run(
      "plan",
      { title: "Bread", commands: [{ name: "addPage", input: { title } }] },
      app,
    );

    const description = confirm.mock.calls[0]?.[0].description ?? "";
    expect(description).toContain(`“${"x".repeat(58)}\u{1F35E}…”`);
    // No half of a character left anywhere.
    expect(description.isWellFormed()).toBe(true);
  });
});
