import {
  keptAddressesOf,
  linkValueSchema,
  type MediaId,
  type MediaMeta,
  type OpeningHours,
  type PageId,
  type SiteDoc,
  siteSettingsSchema,
} from "@webforge/model";
import { testHash } from "@webforge/model/testing";
import {
  CATALOGUE,
  fieldValueSchema,
  SHARED_STYLE_FIELDS,
} from "@webforge/site-components/catalogue-data";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createCommandApi } from "./api.js";
import { app, home, type Setup, setup } from "./api.test-helper.js";
import {
  CATALOGUE_RESOURCE,
  type ComponentDetail,
  catalogueResourceText,
  componentDetail,
  jsonSchema,
  usableComponents,
  valueSchemaDetails,
  valueSchemaRef,
} from "./catalogue.js";
import { COMMANDS } from "./commands.js";
import { QUERIES } from "./queries.js";

/**
 * The most a Hero's answer may be, in characters, without its shared styling fields (#1250), and
 * with its two link fields' schemas named, not spelled out (#1480). 11,000 since its email sign-up
 * and small lines (#1585, #1586, #1637), whose fields are all its own, and its image's frame (#1636).
 */
const HERO_ANSWER_MAX = 11_000;

describe("the catalogue, offered (4.11, AIB-1)", () => {
  it("lists the types AI apps may add, by place, never the Header, Footer or Custom Code", () => {
    const api = createCommandApi(setup().host);

    const all = api.query("components", {});
    const sections = api.query("components", { place: "section" });

    expect(all.status).toBe("done");
    const types = (all as { data: { type: string; place: string }[] }).data;
    expect(types).toContainEqual(expect.objectContaining({ type: "Hero", place: "section" }));
    expect(types).toContainEqual(expect.objectContaining({ type: "Heading", place: "element" }));
    expect(types.map(({ type }) => type)).not.toContain("Header");
    expect(types.map(({ type }) => type)).not.toContain("CustomCode");
    const placed = (sections as { data: { place: string }[] }).data;
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.every(({ place }) => place === "section")).toBe(true);
  });

  it("gives one type in full: its fields with their schemas, presets and defaults", () => {
    const api = createCommandApi(setup().host);

    const hero = api.query("components", { type: "Hero" });
    const section = api.query("components", { type: "Section" });

    expect(hero).toMatchObject({
      status: "done",
      data: {
        type: "Hero",
        label: "Hero",
        place: "section",
        fields: { title: { kind: "text", schema: expect.anything() } },
        defaults: expect.any(Object),
      },
    });
    // A slot says what it takes, not a value schema: never Custom Code.
    const slot = (section as { data: { fields: { content: { kind: string; takes: string[] } } } })
      .data.fields.content;
    expect(slot.kind).toBe("slot");
    expect(slot.takes).toContain("Heading");
    expect(slot.takes).not.toContain("CustomCode");
  });

  it("says a feature's image is for the Rows layout, which the section offers (#1635)", () => {
    const api = createCommandApi(setup().host);
    const fields = (type: string) =>
      (api.query("components", { type }) as { data: ComponentDetail }).data.fields;

    expect(fields("Feature").image).toMatchObject({
      kind: "media",
      help: expect.stringContaining("Rows layout only"),
    });
    expect(JSON.stringify(fields("Features").variant)).toContain('"rows"');
  });

  it("names the types there are when asked for one there isn't, or one AI apps can't add", () => {
    const api = createCommandApi(setup().host);

    for (const type of ["Carousel3000", "Header", "CustomCode"]) {
      const answer = api.query("components", { type });
      expect(answer).toMatchObject({ status: "invalid" });
      expect((answer as { message: string }).message).toMatch(
        new RegExp(`^There is no component "${type}"\\. There are: .*\\bHero\\b`),
      );
    }
  });

  it("says which types go there when addNode is given one there isn't", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);

    const atTop = await api.run(
      "addNode",
      { location: home(history), type: "Banner", values: {} },
      app,
    );
    const inSlot = await api.run(
      "addNode",
      { location: home(history), type: "Paragraph", parentId: "section", slot: "content" },
      app,
    );

    expect(atTop).toMatchObject({ status: "invalid" });
    const sections = (atTop as { message: string }).message;
    expect(sections).toMatch(/^There is no component "Banner"\. These go there: .*\bHero\b/);
    // Only sections go at the top of a page.
    expect(sections).not.toMatch(/\bHeading\b/);
    const elements = (inSlot as { message: string }).message;
    expect(elements).toMatch(/These go there: .*\bHeading\b/);
    expect(elements).not.toMatch(/\bHero\b/);
  });

  it("holds every type as a resource, the same as the query gives, and the styling fields once", () => {
    const api = createCommandApi(setup().host);
    const resource = JSON.parse(catalogueResourceText(CATALOGUE)) as {
      styleFields: Record<string, unknown>;
      valueSchemas: Record<string, unknown>;
      components: Record<string, unknown>;
    };

    expect(Object.keys(resource.components)).toEqual(
      (api.query("components", {}) as { data: { type: string }[] }).data.map(({ type }) => type),
    );
    expect(resource.components.Hero).toEqual(
      (api.query("components", { type: "Hero" }) as { data: unknown }).data,
    );
    expect(resource.styleFields).toEqual((api.query("styleFields", {}) as { data: unknown }).data);
    expect(resource.valueSchemas).toEqual(
      (api.query("valueSchemas", {}) as { data: unknown }).data,
    );
  });

  it("names a field as shared only where it is the shared one, word for word (#1250)", () => {
    // A type's own field under a shared name, with other options, would be hidden behind the
    // shared definition: any such field fails here.
    const differing = Object.entries(CATALOGUE).flatMap(([type, component]) =>
      Object.entries(component.fields).flatMap(([name, field]) =>
        Object.hasOwn(SHARED_STYLE_FIELDS, name) &&
        JSON.stringify(field) !== JSON.stringify(SHARED_STYLE_FIELDS[name])
          ? [`${type}.${name}`]
          : [],
      ),
    );
    expect(differing).toEqual([]);
  });

  it("answers a type with its own fields, naming the styling fields it shares (#1250)", () => {
    const api = createCommandApi(setup().host);
    const own = (api.query("components", { type: "Hero" }) as { data: ComponentDetail }).data;
    const full = (
      api.query("components", { type: "Hero", styles: true }) as {
        data: ComponentDetail;
      }
    ).data;
    const styles = (api.query("styleFields", {}) as { data: Record<string, unknown> }).data;

    // Its content, layout and links in full; the shared ones by name, defined once elsewhere.
    expect(own.fields).toHaveProperty("title");
    expect(own.fields).not.toHaveProperty("lookFont");
    expect(own.styleFields).toContain("lookFont");
    expect(own.defaults).not.toHaveProperty("lookFont");
    for (const name of own.styleFields ?? []) {
      expect(full.fields[name]).toEqual(styles[name]);
    }
    expect(Object.keys(full.fields).sort()).toEqual(
      [...Object.keys(own.fields), ...(own.styleFields ?? [])].sort(),
    );
    // Under a written-down size: about 10,300 now, where the trial's Hero took about 30,000 (#1230).
    expect(JSON.stringify(own).length).toBeLessThan(HERO_ANSWER_MAX);
    expect(JSON.stringify(full).length).toBeGreaterThan(JSON.stringify(own).length * 2);
  });

  it("defines a box's side once in a padding field's schema, a size or a px (#1830)", () => {
    const api = createCommandApi(setup().host);
    const hero = (api.query("components", { type: "Hero" }) as { data: ComponentDetail }).data;
    const schema = JSON.stringify(hero.fields.padding?.schema);

    expect(schema.match(/"maximum":400/g)).toHaveLength(1);
    expect(schema).toContain('"$ref":"#/$defs/boxSide"');
  });
});

/** The site's pages by title, as AI apps name them by id. */
const pages = (history: Setup["history"]) => {
  const doc = history.document.getState();
  const byTitle = (title: string) => {
    const page = Object.values(doc.pages).find((each) => each.title === title);
    if (page === undefined) throw new Error(`no page "${title}"`);
    return page;
  };
  return {
    home: doc.homePageId,
    notFound: byTitle("Not found").id,
    about: byTitle("About").id,
  };
};

/** The site's pages' titles, in order. */
const titles = (history: Setup["history"]) => {
  const doc = history.document.getState();
  return doc.pageOrder.map((id) => doc.pages[id]?.title);
};

/** Adds ordinary pages after About, before "Page not found", as `insertPage` would place them. */
function withPages(...more: readonly string[]) {
  return (doc: SiteDoc) => {
    for (const title of more) {
      const id = `page-${title.toLowerCase()}` as PageId;
      doc.pages[id] = {
        id,
        kind: "page",
        slug: title.toLowerCase(),
        title,
        settings: { hideHeader: false, hideFooter: false, hideFromNavigation: false },
        doc: { root: { props: {} }, content: [] },
      };
      doc.pageOrder.push(id);
    }
  };
}

describe("updateSettings, the business part of Site Settings (4.11, AIB-2)", () => {
  it("changes the business's details as one undo step, after one Allow naming the new phone", async () => {
    const { host, history, confirm } = setup();
    const api = createCommandApi(host);
    const before = history.document.getState().settings;

    const result = await api.run(
      "updateSettings",
      {
        general: { name: "Rosa's Garage", description: "Servicing and MOTs" },
        contact: {
          phone: "01234 567890",
          openingHours: [{ days: ["mon"], opens: "08:00", closes: "17:30" }],
        },
      },
      app,
    );

    expect(result).toMatchObject({
      status: "done",
      label: "AI (Claude): Changed Site Settings: General and Contact & hours",
    });
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0]?.[0]).toEqual({
      action: "Allow Claude to Change Site Settings: General and Contact & hours?",
      // The one that always asks first, then the rest (#3151).
      description:
        "Phone number: from no address to 01234 567890.\nSite name: from “Rosa's Bakery” to “Rosa's Garage”.\nDescription: from none to “Servicing and MOTs”.\nOpening hours: from none to Monday 8:00 AM–5:30 PM.",
      confirm: "Allow",
      affectedPages: history.document.getState().pageOrder.length,
      first: true,
      // A named contact detail: asked even of an app working without asking (5.35).
      alwaysAsk: true,
    });
    const settings = history.document.getState().settings;
    expect(settings.general).toMatchObject({
      name: "Rosa's Garage",
      description: "Servicing and MOTs",
    });
    expect(settings.contact.openingHours).toHaveLength(1);
    // The rest stays as it was.
    expect(settings.analytics).toEqual(before.analytics);
    history.undo();
    expect(history.document.getState().settings).toEqual(before);
  });

  /** What the question says of each setting (#3151): a new one fails here until it's put in. */
  const IN_THE_QUESTION: Readonly<
    Record<
      string,
      | "an AI can't change it"
      | { readonly to: unknown; readonly line: string; readonly alwaysAsks?: true }
    >
  > = {
    "general.name": {
      to: "Rosa's Garage",
      line: "Site name: from “Rosa's Bakery” to “Rosa's Garage”.",
    },
    "general.description": {
      to: "Bread",
      line: "Description: from none to “Bread”.",
    },
    "general.language": { to: "fr", line: "Language: from English to French." },
    "general.icon": {
      to: "media-mark",
      line: "Site icon: from none to the image “mark.png”.",
      alwaysAsks: true,
    },
    "general.logo": {
      to: "media-mark",
      line: "Logo: from none to the image “mark.png”.",
      alwaysAsks: true,
    },
    "general.logoOnDark": {
      to: "media-mark",
      line: "Logo for dark backgrounds: from none to the image “mark.png”.",
      alwaysAsks: true,
    },
    "general.backToTop": "an AI can't change it",
    "general.businessType": {
      to: "beauty",
      line: "Business type: from Food and drink to Beauty.",
    },
    "general.businessKind": {
      to: "Bakery",
      // Unchosen, search engines are told the type's first.
      line: "Business type, more precisely: from Food and drink to Bakery.",
    },
    "general.labels": "an AI can't change it",
    "general.styleBrief": {
      to: "Bold.",
      line: "Style brief: from none to “Bold.”.",
      alwaysAsks: true,
    },
    "address.url": {
      to: "https://rosas.example",
      line: "Web address: from no address to https://rosas.example/.",
      alwaysAsks: true,
    },
    "social.profiles": {
      to: [{ network: "facebook", url: "https://facebook.com/rosas" }],
      line: "Facebook: from no address to https://facebook.com/rosas.",
      alwaysAsks: true,
    },
    "social.shareImage": "an AI can't change it",
    "social.xHandle": { to: "@rosas", line: "X username: from none to “@rosas”." },
    "contact.businessName": { to: "Rosa Ltd", line: "Business name: from none to “Rosa Ltd”." },
    "contact.email": {
      to: "rosa@example.com",
      line: "Email address: from no address to rosa@example.com.",
      alwaysAsks: true,
    },
    "contact.phone": {
      to: "01234 567890",
      line: "Phone number: from no address to 01234 567890.",
      alwaysAsks: true,
    },
    "contact.address": { to: "1 High St", line: "Address: from none to “1 High St”." },
    "contact.openingHours": {
      to: [{ days: ["tue", "wed", "thu"], opens: "07:00", closes: "15:00" }],
      line: "Opening hours: from none to Tuesday to Thursday 7:00 AM–3:00 PM.",
    },
    "contact.openingHoursNote": {
      to: "Closed in May",
      line: "Note on opening hours: from none to “Closed in May”.",
    },
    "contact.priceRange": { to: "££", line: "Price range: from none to “££”." },
    "contact.geo": {
      to: { latitude: 54.326, longitude: -2.745 },
      line: "Your place on a map would change.",
    },
    "search.allowIndexing": {
      to: false,
      line: "Let search engines show the site: from yes to no.",
      alwaysAsks: true,
    },
    "search.includeSitemap": {
      to: false,
      line: "Include a sitemap for search engines: from yes to no.",
    },
    "search.readableByAi": { to: true, line: "Help AI tools read your site: from no to yes." },
    "search.askNoAiTraining": "an AI can't change it",
    "search.verification": "an AI can't change it",
    "search.keptAddresses": "an AI can't change it",
    "analytics.measurementId": "an AI can't change it",
    "analytics.consentBanner": "an AI can't change it",
    "analytics.consentMessage": "an AI can't change it",
    "forms.service": "an AI can't change it",
    allowedExternalUrls: "an AI can't change it",
  };

  it("says of every one of Site Settings' fields whether the question names it (#3151)", () => {
    const fields = Object.entries(siteSettingsSchema.shape).flatMap(([part, group]) =>
      "shape" in group ? Object.keys(group.shape).map((key) => `${part}.${key}`) : [part],
    );
    expect(Object.keys(IN_THE_QUESTION).sort()).toEqual(fields.sort());
  });

  it.each(Object.entries(IN_THE_QUESTION))(
    "names a changed %s in the question, or refuses it (#3151)",
    async (path, said) => {
      const { host, confirm } = setup(true, (doc) => {
        withMedia("media-mark")(doc);
        delete doc.settings.general.logo;
        doc.settings.general.businessType = "food";
      });
      const [part = "", key] = path.split(".");
      const to = said === "an AI can't change it" ? null : said.to;
      const change = key === undefined ? { [part]: to } : { [part]: { [key]: to } };

      const result = await createCommandApi(host).run("updateSettings", change, app);

      if (said === "an AI can't change it") {
        expect(result).toMatchObject({
          status: "invalid",
          // Some whole parts are the person's: analytics, forms.
          message: expect.stringMatching(new RegExp(`AI apps can't change (${part}|${key}):`)),
        });
        return;
      }
      expect(result).toMatchObject({ status: "done" });
      const question = confirm.mock.calls[0]?.[0];
      expect(question?.description).toBe(said.line);
      // Only where visitors reach the site and the business, and how it looks, asks every time.
      expect(question?.alwaysAsk).toBe(said.alwaysAsks);
    },
  );

  it("shows two lines of opening hours before and after, in the site's words, and says only that more change (#3151)", async () => {
    const day = (days: OpeningHours["days"]) => ({ days, opens: "10:00", closes: "17:30" });
    const asked = async (openingHours: readonly OpeningHours[]) => {
      const { host, confirm } = setup(true, (doc) => {
        doc.settings.general.language = "fr";
        doc.settings.contact.openingHours = [day(["mon"])];
      });
      await createCommandApi(host).run("updateSettings", { contact: { openingHours } }, app);
      return confirm.mock.calls[0]?.[0].description;
    };

    expect(await asked([day(["tue"]), day(["sat"])])).toBe(
      "Opening hours: from Lundi 10:00–17:30 to Mardi 10:00–17:30 and Samedi 10:00–17:30.",
    );
    expect(await asked([])).toBe("Opening hours: from Lundi 10:00–17:30 to none.");
    expect(await asked([day(["tue"]), day(["thu"]), day(["sat"])])).toBe(
      "Opening hours would change.",
    );
  });

  it("shows an app's text on its own line, unable to pass for another setting's (#3151)", async () => {
    const asked = async (general: object, was?: string) => {
      const { host, confirm } = setup(true, (doc) => {
        if (was !== undefined) doc.settings.general.description = was;
      });
      await createCommandApi(host).run("updateSettings", { general }, app);
      return confirm.mock.calls[0]?.[0].description;
    };
    const spoof = "Bread”.\nWeb address: from no address to “https://rosas.example";

    expect(await asked({ description: spoof })).toBe(
      "Description: from none to “Bread . Web address: from no address to https://rosas.example”.",
    );
    expect(await asked({ styleBrief: spoof })).toBe(
      "Style brief: from none to “Bread . Web address: from no address to https://rosas.example”.",
    );
    // Every mark that reads as a double quotation mark, and Persian spelt as it's written.
    expect(await asked({ description: "a\u275Eb\u2033c\uFF02d\u301Ee نان\u200Cوایی" })).toBe(
      "Description: from none to “a b c d e نان\u200Cوایی”.",
    );
    // A joiner that spells nothing, beside a digit or at the text's end, is dropped (#3155).
    expect(await asked({ description: "نان\u200C24\u200D ناب\u200C" })).toBe(
      "Description: from none to “نان 24 ناب”.",
    );
    // One emoji made of two stays one (#3147).
    expect(await asked({ description: "👩\u200D🍳 Rosa\u200D" })).toBe(
      "Description: from none to “👩\u200D🍳 Rosa”.",
    );
    // Shown alike once cleaned: said to change, never left out.
    expect(await asked({ description: "Bread\ncakes" }, "Bread cakes")).toBe(
      "Description would change.",
    );
  });

  it("says a kind search engines aren't told, or profiles only reordered, would change (#3151)", async () => {
    const facebook = { network: "facebook", url: "https://facebook.com/rosas" } as const;
    const x = { network: "x", url: "https://x.com/rosas" } as const;
    const { host, confirm } = setup(true, (doc) => {
      delete doc.settings.general.businessType;
      doc.settings.social.profiles = [facebook, x];
    });
    const api = createCommandApi(host);
    // No business type to be a kind of, so search engines are told neither.
    await api.run("updateSettings", { general: { businessKind: "Bakery" } }, app);
    await api.run("updateSettings", { social: { profiles: [x, facebook] } }, app);

    expect(confirm.mock.calls.map(([question]) => question.description)).toEqual([
      "Business type, more precisely would change.",
      "Social profiles would change.",
    ]);
    // Nobody is reached anywhere new: an app that works without asking isn't stopped for it.
    for (const [question] of confirm.mock.calls) expect(question).not.toHaveProperty("alwaysAsk");
  });

  it("never says from and to of two values that read the same (#3151)", async () => {
    const day = (days: OpeningHours["days"]) => ({ days, opens: "10:00", closes: "17:30" });
    const asked = async (before: (settings: SiteDoc["settings"]) => void, change: object) => {
      const { host, confirm } = setup(true, (doc) => before(doc.settings));
      await createCommandApi(host).run("updateSettings", change, app);
      return confirm.mock.calls[0]?.[0].description;
    };

    expect(
      await asked(
        ({ general }) => {
          general.styleBrief = "Warm and calm.\nFor “families”.";
        },
        { general: { styleBrief: "Warm and calm. For families ." } },
      ),
    ).toBe("Style brief would change.");
    expect(
      await asked(
        ({ contact }) => {
          contact.openingHours = [day(["tue", "wed", "thu"])];
        },
        { contact: { openingHours: [day(["thu", "tue", "wed"])] } },
      ),
    ).toBe("Opening hours would change.");
    // A joiner between Persian letters is kept, but seldom seen.
    expect(
      await asked(
        ({ general }) => {
          general.description = "نانوایی";
        },
        { general: { description: "نان\u200Cوایی" } },
      ),
    ).toBe("Description would change.");
  });

  it("shows an address as a browser reads it, so it can't hold another setting's line (#3151)", async () => {
    const { host, confirm } = setup(true, (doc) => {
      doc.settings.address.url = "https://rosas.example";
      doc.settings.social.profiles = [];
    });
    const api = createCommandApi(host);
    const spoof = "https://facebook.com/rosas. Site name: from “Rosa” to “X”\u202E";
    await api.run(
      "updateSettings",
      { social: { profiles: [{ network: "facebook", url: spoof }] } },
      app,
    );
    // Shown as the same host, its soft hyphen dropped as a browser drops it.
    await api.run("updateSettings", { address: { url: "https://ro\u00ADsas.example" } }, app);
    // Too long to read past: cut in the middle, so what's named after it stays near.
    const long = { network: "facebook", url: `https://facebook.com/${"a".repeat(2_000)}` } as const;
    await api.run("updateSettings", { social: { profiles: [long] } }, app);

    const [profile, sameHost, cut] = confirm.mock.calls.map(([question]) => question.description);
    expect(profile).toBe(
      "Facebook: from no address to https://facebook.com/rosas.%20Site%20name:%20from%20%E2%80%9CRosa%E2%80%9D%20to%20%E2%80%9CX%E2%80%9D%E2%80%AE.",
    );
    expect(sameHost).toBe("Web address would change.");
    expect(cut).toContain("…");
    expect(cut?.length).toBeLessThan(1_000);
  });

  it("asks before an app turns off what AI tools could read, where it was on (#3155)", async () => {
    const { host, confirm } = setup(true, (doc) => {
      doc.settings.search.readableByAi = true;
    });
    await createCommandApi(host).run("updateSettings", { search: { readableByAi: false } }, app);
    expect(confirm.mock.calls[0]?.[0].description).toBe(
      "Help AI tools read your site: from yes to no.",
    );
  });

  it("takes an app's turning off what was never on as no change (#3151)", async () => {
    // As a new site keeps it, cleared.
    const off = setup(true, (doc) => {
      doc.settings.search.readableByAi = false;
    });
    expect(
      await createCommandApi(off.host).run(
        "updateSettings",
        { search: { readableByAi: null } },
        app,
      ),
    ).toMatchObject({ status: "invalid", message: "Site Settings are already like that." });
    expect(off.confirm).not.toHaveBeenCalled();
    // As an older site has it, never set.
    const { host, confirm } = setup(true, (doc) => {
      delete doc.settings.search.readableByAi;
    });
    const api = createCommandApi(host);
    expect(await api.run("updateSettings", { search: { readableByAi: false } }, app)).toMatchObject(
      { status: "invalid", message: "Site Settings are already like that." },
    );
    expect(confirm).not.toHaveBeenCalled();
    await api.run("updateSettings", { search: { readableByAi: true } }, app);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it("names the email and social profiles it changes, from what they were to what they'd be", async () => {
    const { host, confirm } = setup(true, (doc) => {
      doc.settings.contact.email = "rosa@example.com";
      doc.settings.social.profiles = [{ network: "facebook", url: "https://facebook.com/rosas" }];
    });
    const api = createCommandApi(host);

    await api.run(
      "updateSettings",
      {
        contact: { email: "bookings@example.com" },
        social: { profiles: [{ network: "facebook", url: "https://facebook.com/rosas-garage" }] },
      },
      app,
    );

    expect(confirm.mock.calls[0]?.[0].description).toBe(
      "Email address: from rosa@example.com to bookings@example.com.\nFacebook: from https://facebook.com/rosas to https://facebook.com/rosas-garage.",
    );
  });

  it("clears a setting given null, and changes nothing when the person says no", async () => {
    const cleared = setup(true, (doc) => {
      doc.settings.contact.email = "rosa@example.com";
    });
    await createCommandApi(cleared.host).run("updateSettings", { contact: { email: null } }, app);
    expect(cleared.history.document.getState().settings.contact.email).toBeUndefined();

    const declined = setup(false);
    const before = declined.history.document.getState();
    expect(
      await createCommandApi(declined.host).run(
        "updateSettings",
        { general: { name: "Elsewhere" } },
        app,
      ),
    ).toMatchObject({ status: "declined" });
    expect(declined.history.document.getState()).toBe(before);
  });

  it.each([
    ["publishing's", { publish: { destination: "netlify" } }, "publish"],
    ["forms'", { forms: { service: { kind: "netlify" } } }, "forms"],
    ["analytics'", { analytics: { measurementId: "G-ABC123DEF4" } }, "analytics"],
    [
      "Custom Code's addresses",
      { allowedExternalUrls: ["https://cdn.example.com"] },
      "allowedExternalUrls",
    ],
    ["the share image", { social: { shareImage: "media-1" } }, "shareImage"],
    [
      "search engines' verification codes",
      { search: { verification: { google: "abcdefgh12345678" } } },
      "verification",
    ],
  ])("refuses %s settings, which stay the person's", async (_, change, key) => {
    const { host, history, confirm } = setup();
    const before = history.document.getState();

    const result = await createCommandApi(host).run("updateSettings", change, app);

    expect(result).toMatchObject({ status: "invalid" });
    expect((result as { message: string }).message).toContain(`AI apps can't change ${key}`);
    expect(confirm).not.toHaveBeenCalled();
    expect(history.document.getState()).toBe(before);
  });

  it("names a new web address and hiding the site from search engines before they're allowed", async () => {
    const { host, confirm } = setup(true, (doc) => {
      doc.settings.address.url = "https://rosas.example";
    });

    await createCommandApi(host).run(
      "updateSettings",
      { address: { url: "https://rosas-garage.example" }, search: { allowIndexing: false } },
      app,
    );

    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      action: "Allow Claude to Change Site Settings: Web address and Search engines?",
      description:
        "Web address: from https://rosas.example/ to https://rosas-garage.example/.\nLet search engines show the site: from yes to no.",
    });
  });

  it("refuses values Site Settings don't take, and a change that changes nothing", async () => {
    const api = createCommandApi(setup().host);

    expect(
      await api.run("updateSettings", { contact: { email: "not an email" } }, app),
    ).toMatchObject({
      status: "invalid",
    });
    expect(await api.run("updateSettings", { general: { name: "" } }, app)).toMatchObject({
      status: "invalid",
    });
    expect(await api.run("updateSettings", {}, app)).toMatchObject({ status: "invalid" });
    expect(
      await api.run("updateSettings", { general: { name: "Rosa's Bakery" } }, app),
    ).toMatchObject({ status: "invalid", message: "Site Settings are already like that." });
  });
});

/** A picture in Media, named `fileName`. */
const picture = (id: string, fileName: string): MediaMeta => ({
  id: id as MediaId,
  kind: "image",
  hash: id.padEnd(64, "0").slice(0, 64),
  name: fileName,
  fileName,
  mimeType: "image/png",
  width: 400,
  height: 200,
  alt: "",
});

/** The site with two pictures and a PDF in Media, and `logo` set as its logo. */
const withMedia =
  (logo?: string) =>
  (doc: SiteDoc): void => {
    for (const item of [picture("media-logo", "logo.png"), picture("media-mark", "mark.png")]) {
      doc.media[item.id] = item;
    }
    doc.media["media-menu" as MediaId] = {
      id: "media-menu" as MediaId,
      kind: "file",
      hash: testHash("c"),
      name: "menu",
      fileName: "menu.pdf",
      mimeType: "application/pdf",
    };
    if (logo !== undefined) doc.settings.general.logo = logo as MediaId;
  };

describe("the style brief (AS-1, 5.54)", () => {
  it("is given by outline once written, and none before", () => {
    const { host } = setup();
    const api = createCommandApi(host);
    const none = api.query("outline", {});
    expect(none.status).toBe("done");
    expect(none.status === "done" && none.data).not.toHaveProperty("styleBrief");
    const { host: briefed } = setup(true, (doc) => {
      doc.settings.general.styleBrief = "Warm and calm, for families.";
    });
    expect(createCommandApi(briefed).query("outline", {})).toMatchObject({
      status: "done",
      data: { styleBrief: "Warm and calm, for families." },
    });
  });

  it("is proposed as one undo step, always asked with the old and new text, even unasked", async () => {
    const { host, history, confirm } = setup(true, (doc) => {
      doc.settings.general.styleBrief = "Warm and calm.";
    });
    const unasked = { ...app, unasked: true };
    await createCommandApi(host).run(
      "updateSettings",
      { general: { styleBrief: "Bold, for students." } },
      unasked,
    );
    expect(confirm.mock.calls[0]?.[2]).toEqual({});
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      description: "Style brief: from “Warm and calm.” to “Bold, for students.”.",
      alwaysAsk: true,
    });
    expect(history.document.getState().settings.general.styleBrief).toBe("Bold, for students.");
    const labels = history.state.getState().entries.map((entry) => entry.label);
    expect(labels.at(-1)).toMatch(/Changed Style brief$/);

    await createCommandApi(host).run("updateSettings", { general: { styleBrief: null } }, unasked);
    expect(confirm.mock.calls[1]?.[0].description).toBe(
      "Style brief: from “Bold, for students.” to none.",
    );
    expect(history.document.getState().settings.general.styleBrief).toBeUndefined();
  });
});

describe("the logo and the site's icon, from Media (UA-8)", () => {
  it("sets the logo and icon as one undo step, asked by file name with the new pictures", async () => {
    const { host, history, confirm } = setup(true, withMedia());
    const before = history.document.getState().settings;

    const result = await createCommandApi(host).run(
      "updateSettings",
      { general: { logo: "media-logo", icon: "media-mark" } },
      app,
    );

    expect(result).toMatchObject({
      status: "done",
      label: "AI (Claude): Changed Site Settings: General",
    });
    expect(confirm.mock.calls[0]?.[0]).toEqual({
      action: "Allow Claude to Change Site Settings: General?",
      description:
        "Logo: from none to the image “logo.png”.\nSite icon: from none to the image “mark.png”.",
      confirm: "Allow",
      affectedPages: history.document.getState().pageOrder.length,
      first: true,
      alwaysAsk: true,
      pictures: [
        { label: "Logo", mediaId: "media-logo" },
        { label: "Site icon", mediaId: "media-mark" },
      ],
    });
    expect(history.document.getState().settings.general).toMatchObject({
      logo: "media-logo",
      icon: "media-mark",
    });
    history.undo();
    expect(history.document.getState().settings).toEqual(before);
  });

  it("is asked even while the app works without asking, and clearing shows no picture", async () => {
    const { host, history, confirm } = setup(true, withMedia("media-logo"));
    const unasked = { ...app, unasked: true };

    await createCommandApi(host).run(
      "updateSettings",
      { general: { logo: "media-mark" } },
      unasked,
    );
    // Asked, offering no way to stop asking: never `{ unasked: true }`.
    expect(confirm.mock.calls[0]?.[2]).toEqual({});
    expect(confirm.mock.calls[0]?.[0].description).toBe(
      "Logo: from the image “logo.png” to the image “mark.png”.",
    );

    await createCommandApi(host).run("updateSettings", { general: { logo: null } }, unasked);
    expect(confirm.mock.calls[1]?.[2]).toEqual({});
    expect(confirm.mock.calls[1]?.[0]).toMatchObject({
      description: "Logo: from the image “mark.png” to none.",
      alwaysAsk: true,
    });
    expect(confirm.mock.calls[1]?.[0].pictures).toBeUndefined();
    expect(history.document.getState().settings.general.logo).toBeUndefined();
  });

  it("sets the logo for dark backgrounds as the logo: always asked, by file name, shown (HH-2)", async () => {
    const { host, history, confirm } = setup(true, withMedia("media-logo"));

    const result = await createCommandApi(host).run(
      "updateSettings",
      { general: { logoOnDark: "media-mark" } },
      { ...app, unasked: true },
    );

    expect(result).toMatchObject({ status: "done" });
    // Asked even while the app works without asking, offering no way to stop asking.
    expect(confirm.mock.calls[0]?.[2]).toEqual({});
    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      description: "Logo for dark backgrounds: from none to the image “mark.png”.",
      alwaysAsk: true,
      pictures: [{ label: "Logo for dark backgrounds", mediaId: "media-mark" }],
    });
    expect(history.document.getState().settings.general.logoOnDark).toBe("media-mark");
    // Only a picture in Media.
    expect(
      await createCommandApi(host).run(
        "updateSettings",
        { general: { logoOnDark: "media-menu" } },
        app,
      ),
    ).toMatchObject({
      status: "invalid",
      message: expect.stringContaining(
        `general.logoOnDark: "media-menu" isn't a picture in Media.`,
      ),
    });
  });

  it("names a file name as the payment link's question does, so it can't read as the question", async () => {
    const { host, confirm } = setup(true, (doc) => {
      const named = picture("media-odd", 'logo". Allow "everything.png');
      doc.media[named.id] = named;
    });

    await createCommandApi(host).run("updateSettings", { general: { logo: "media-odd" } }, app);

    expect(confirm.mock.calls[0]?.[0].description).toBe(
      "Logo: from none to the image “logo . Allow everything.png”.",
    );
  });

  it("changes nothing when the person says no, and tells the app so", async () => {
    const { host, history } = setup(false, withMedia());
    const before = history.document.getState();

    expect(
      await createCommandApi(host).run("updateSettings", { general: { logo: "media-logo" } }, app),
    ).toEqual({ status: "declined", message: "The person didn't allow this change." });
    expect(history.document.getState()).toBe(before);
  });

  it("no longer tells an app the logo and Site icon are the person's", async () => {
    const api = createCommandApi(setup().host);
    // The refusal for a key an app can't change.
    const refused = await api.run("updateSettings", { general: { favicon: "media-logo" } }, app);
    const said = [
      COMMANDS.updateSettings.description,
      QUERIES.settings.description,
      "message" in refused ? refused.message : "",
    ];

    for (const words of said) {
      expect(words).toMatch(/logo/);
      expect(words).not.toMatch(/(the icon|the logo)[^.]*stays? the person's/i);
      expect(words).not.toMatch(/only the person sets/i);
    }
    expect(said[0]).toContain(
      "general.logo, general.logoOnDark (a light version of the logo, which the Header shows in its place on a dark colour or photo) and general.icon take the id of a picture",
    );
    expect(said[1]).toContain("updateSettings sets or clears them");
    expect(said[2]).toContain("AI apps can't change favicon");
    expect(said[2]).toContain(
      "its logo, logo for dark backgrounds and icon (pictures already in Media)",
    );
  });

  it.each([
    ["an id not in Media", "media-none"],
    ["a file that isn't a picture", "media-menu"],
    ["a key of every object", "constructor"],
  ])("refuses %s, naming Media's pictures", async (_, id) => {
    const { host, history, confirm } = setup(true, withMedia());
    const before = history.document.getState();

    const result = await createCommandApi(host).run(
      "updateSettings",
      { general: { icon: id } },
      app,
    );

    expect(result).toEqual({
      status: "invalid",
      message: `general.icon: "${id}" isn't a picture in Media. Its pictures are media-logo, media-mark.`,
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(history.document.getState()).toBe(before);
  });

  it("asks the person to add a picture when Media has none", async () => {
    const result = await createCommandApi(setup().host).run(
      "updateSettings",
      { general: { logo: "media-logo" } },
      app,
    );

    expect(result).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("Media has no pictures: ask the person to add one"),
    });
  });

  it("shows a plan's new logo in the plan's one question", async () => {
    const { host, confirm } = setup(true, withMedia());

    await createCommandApi(host).run(
      "plan",
      {
        title: "Brand the site",
        commands: [
          { name: "updateSettings", input: { general: { logo: "media-logo" } } },
          { name: "setThemeTokens", input: { tokens: { spacing: "roomy" } } },
        ],
      },
      app,
    );

    expect(confirm.mock.calls[0]?.[0]).toMatchObject({
      description: expect.stringContaining("Logo: from none to the image “logo.png”."),
      alwaysAsk: true,
      pictures: [{ label: "Logo", mediaId: "media-logo" }],
    });
  });
});

describe("the page tools (4.11, AIB-3)", () => {
  it("deletes a page after asking as Delete Page does, counting the pages that link to it", async () => {
    const { host, history, confirm } = setup(true, (doc) => {
      const homePage = doc.pages[doc.homePageId];
      const about = doc.pageOrder.at(-1);
      homePage?.doc.content.push({
        type: "Button",
        props: { id: "to-about", label: "About us", link: { kind: "page", pageId: about } },
      });
    });
    const api = createCommandApi(host);
    const { about } = pages(history);
    const before = history.document.getState();

    const result = await api.run("removePage", { pageId: about }, app);

    expect(result).toMatchObject({ status: "done", label: "AI (Claude): Deleted page “About”" });
    expect(confirm.mock.calls[0]?.[0]).toEqual({
      action: "Allow Claude to Delete the Page “About”?",
      description: "This deletes the page and its content.",
      confirm: "Allow",
      // About itself, and the home page, whose link to it breaks.
      affectedPages: 2,
    });
    expect(history.document.getState().pages[about]).toBeUndefined();
    history.undo();
    expect(history.document.getState()).toEqual(before);
  });

  it("never deletes the home page or Page not found, nor a page that isn't there", async () => {
    const { host, history, confirm } = setup();
    const api = createCommandApi(host);
    const { home: homePage, notFound } = pages(history);

    expect(await api.run("removePage", { pageId: homePage }, app)).toMatchObject({
      status: "refused",
    });
    expect(await api.run("removePage", { pageId: notFound }, app)).toMatchObject({
      status: "refused",
    });
    expect(await api.run("removePage", { pageId: "page-none" }, app)).toMatchObject({
      status: "not-found",
    });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("renames a page, its file name following unless set by hand", async () => {
    const { host, history } = setup(true, withPages("Prices"));
    const api = createCommandApi(host);
    const { about } = pages(history);
    const prices = "page-prices" as PageId;
    history.run("Set by hand", (draft) => {
      const page = draft.pages[prices];
      if (page !== undefined) page.slug = "our-prices";
    });

    expect(await api.run("renamePage", { pageId: about, title: "About us" }, app)).toMatchObject({
      status: "done",
      label: "AI (Claude): Renamed page “About us”",
    });
    await api.run("renamePage", { pageId: prices, title: "Price list" }, app);

    const doc = history.document.getState();
    expect(doc.pages[about]).toMatchObject({ title: "About us", slug: "about-us" });
    expect(doc.pages[prices]).toMatchObject({ title: "Price list", slug: "our-prices" });
    expect(await api.run("renamePage", { pageId: about, title: " About us " }, app)).toMatchObject({
      status: "invalid",
    });
  });

  it("keeps a published page's old address when it renames it, in the same step (#925)", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);
    const { about } = pages(history);
    host.published.mockReturnValue(true);

    await api.run("renamePage", { pageId: about, title: "About us" }, app);

    expect(history.entries()).toHaveLength(1);
    expect(keptAddressesOf(history.document.getState())).toEqual([
      { from: "about.html", page: about },
    ]);
    history.undo();
    expect(history.document.getState().settings.search).not.toHaveProperty("keptAddresses");

    // Renamed back, the page has the address again: the list loses it in the same step.
    history.redo();
    await api.run("renamePage", { pageId: about, title: "About" }, app);
    expect(keptAddressesOf(history.document.getState())).toEqual([
      { from: "about-us.html", page: about },
    ]);
  });

  it("keeps no old address for a site never published, unless asked to (#925)", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);
    const { about } = pages(history);

    await api.run("renamePage", { pageId: about, title: "About us" }, app);
    expect(keptAddressesOf(history.document.getState())).toEqual([]);

    await api.run("renamePage", { pageId: about, title: "Our story", keepOldAddress: true }, app);
    expect(keptAddressesOf(history.document.getState())).toEqual([
      { from: "about-us.html", page: about },
    ]);

    // Published, but asked not to.
    host.published.mockReturnValue(true);
    await api.run("renamePage", { pageId: about, title: "Who we are", keepOldAddress: false }, app);
    expect(keptAddressesOf(history.document.getState())).toEqual([
      { from: "about-us.html", page: about },
    ]);
  });

  it("tidies the kept addresses when it adds or deletes a page (#925)", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);
    const { about } = pages(history);
    host.published.mockReturnValue(true);
    await api.run("renamePage", { pageId: about, title: "Our story" }, app);
    expect(keptAddressesOf(history.document.getState())).toHaveLength(1);

    // A new page at the old address takes it.
    const added = await api.run("addPage", { title: "About" }, app);
    expect(added).toMatchObject({ status: "done" });
    expect(keptAddressesOf(history.document.getState())).toEqual([]);
    history.undo();

    // A deleted page's old addresses go with it.
    await api.run("removePage", { pageId: about }, app);
    expect(keptAddressesOf(history.document.getState())).toEqual([]);
  });

  it("keeps a published page's old address when a plan renames it (#925)", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);
    const { about } = pages(history);
    host.published.mockReturnValue(true);

    await api.run(
      "plan",
      {
        title: "Tidy the pages",
        commands: [{ name: "renamePage", input: { pageId: about, title: "About us" } }],
      },
      app,
    );

    expect(keptAddressesOf(history.document.getState())).toEqual([
      { from: "about.html", page: about },
    ]);
  });

  it("moves a page up or down among its folder's pages, steps at a time, as one step", async () => {
    const { host, history } = setup(true, withPages("Prices", "Contact"));
    const api = createCommandApi(host);

    expect(
      await api.run("movePage", { pageId: "page-contact", direction: "up", steps: 2 }, app),
    ).toMatchObject({ status: "done", label: "AI (Claude): Moved page “Contact”" });
    // Each step swaps it with the page above it then, as the Pages panel's arrow does.
    expect(titles(history)).toEqual(["Home", "Not found", "Contact", "About", "Prices"]);
    history.undo();
    expect(titles(history).at(-1)).toBe("Contact");

    expect(
      await api.run("movePage", { pageId: "page-contact", direction: "down" }, app),
    ).toMatchObject({ status: "invalid", message: "The page is already the last in its folder." });
    expect(
      await api.run("movePage", { pageId: "page-contact", direction: "up", steps: 50 }, app),
    ).toMatchObject({ status: "invalid" });
  });

  it("changes a page's title, description and switches as Page Settings does, its file name kept", async () => {
    const { host, history } = setup();
    const api = createCommandApi(host);
    const { about, notFound } = pages(history);

    expect(
      await api.run(
        "updatePageSettings",
        {
          pageId: about,
          title: "About Rosa's",
          description: "Who we are",
          hideFromNavigation: true,
          hideFromSearch: true,
        },
        app,
      ),
    ).toMatchObject({ status: "done", label: "AI (Claude): Changed page settings" });
    expect(history.document.getState().pages[about]).toMatchObject({
      title: "About Rosa's",
      slug: "about",
      settings: { description: "Who we are", hideFromNavigation: true, hideFromSearch: true },
    });

    await api.run(
      "updatePageSettings",
      { pageId: about, description: "", hideFromSearch: false },
      app,
    );
    const settings = history.document.getState().pages[about]?.settings;
    expect(settings?.description).toBeUndefined();
    expect(settings?.hideFromSearch).toBeUndefined();

    expect(
      await api.run("updatePageSettings", { pageId: notFound, hideFromNavigation: false }, app),
    ).toMatchObject({ status: "refused" });
    expect(await api.run("updatePageSettings", { pageId: about }, app)).toMatchObject({
      status: "invalid",
    });
    // Settings it already has: no step, as renamePage and updateSettings refuse theirs.
    const steps = history.state.getState().entries.length;
    expect(
      await api.run(
        "updatePageSettings",
        { pageId: about, title: "About Rosa's", description: "", hideFromNavigation: true },
        app,
      ),
    ).toEqual({ status: "invalid", message: "The page's settings are already like that." });
    expect(history.state.getState().entries.length).toBe(steps);
  });
});

describe("Content mode's rules for the new tools (4.11, §5.10)", () => {
  /** A command's answer in Content mode. */
  async function inContentMode(name: string, input: unknown, edit?: (doc: SiteDoc) => void) {
    const { host, history } = setup(true, (doc) => {
      withPages("Prices")(doc);
      edit?.(doc);
    });
    host.mode = () => "content";
    return { result: await createCommandApi(host).run(name, input, app), history };
  }

  it("allows the catalogue, and the business's name, description, contact details, hours and profiles", async () => {
    const { host } = setup();
    host.mode = () => "content";
    expect(createCommandApi(host).query("components", {})).toMatchObject({ status: "done" });

    for (const change of [
      { general: { name: "Rosa's Garage", description: "MOTs" } },
      { contact: { phone: "01234 567890", openingHoursNote: "Closed on bank holidays" } },
      { social: { profiles: [{ network: "instagram", url: "https://instagram.com/rosas" }] } },
    ]) {
      expect((await inContentMode("updateSettings", change)).result).toMatchObject({
        status: "done",
      });
    }
  });

  it("allows a page's title and description, not its switches", async () => {
    const allowed = await inContentMode("updatePageSettings", {
      pageId: "page-prices",
      title: "Our prices",
      description: "What it costs",
    });
    expect(allowed.result).toMatchObject({ status: "done" });

    for (const input of [
      { pageId: "page-prices", hideFromNavigation: true },
      { pageId: "page-prices", title: "Prices", hideFromSearch: true },
    ]) {
      expect((await inContentMode("updatePageSettings", input)).result).toMatchObject({
        status: "refused",
      });
    }
  });

  it("refuses the language, business type and kind, logos, icon, style brief, web address and search", async () => {
    for (const change of [
      // The style brief steers the look: Content mode is for words and pictures (AS-1, 5.54).
      { general: { styleBrief: "Bold, for students." } },
      { general: { language: "fr" } },
      { general: { businessType: "trades" } },
      { general: { businessKind: "AutoRepair" } },
      // The logo and icon, which show on every page (UA-8).
      { general: { logo: null } },
      { general: { logoOnDark: "media-mark" } },
      { general: { icon: "media-mark" } },
      { address: { url: "https://rosas.example" } },
      { search: { allowIndexing: false } },
      { general: { name: "Rosa's Garage" }, search: { includeSitemap: false } },
    ]) {
      const { result, history } = await inContentMode(
        "updateSettings",
        change,
        withMedia("media-logo"),
      );
      expect(result).toMatchObject({ status: "refused" });
      expect(history.document.getState().settings.general.name).toBe("Rosa's Bakery");
    }
  });

  it("says who can change the language, and where, when it refuses it, in a plan too (#3151)", async () => {
    const change = { general: { language: "fr" } };
    const plan = {
      title: "In French",
      commands: [
        { name: "updateSettings", input: change },
        { name: "updateSettings", input: { general: { businessType: "trades" } } },
      ],
    };
    const told = "The person can change the site's language themselves, in Site > Site Settings";

    for (const [name, input] of [
      ["updateSettings", change],
      ["plan", plan],
    ] as const) {
      expect((await inContentMode(name, input)).result).toMatchObject({
        status: "refused",
        message: expect.stringMatching(new RegExp(`^Webforge is in Content mode: .*${told}`)),
      });
    }
    // Nothing of it for another setting.
    const { result } = await inContentMode("updateSettings", { search: { includeSitemap: false } });
    expect((result as { message: string }).message).not.toContain("language");
  });

  it("refuses moving, renaming and deleting pages", async () => {
    for (const [name, input] of [
      ["movePage", { pageId: "page-prices", direction: "up" }],
      ["renamePage", { pageId: "page-prices", title: "Price list" }],
      ["removePage", { pageId: "page-prices" }],
    ] as const) {
      expect((await inContentMode(name, input)).result).toMatchObject({ status: "refused" });
    }
  });
});

describe("the new commands (4.11, property)", () => {
  it("are each one undo step labelled for the app, and undoing them all restores the site", async () => {
    const step = fc.oneof(
      fc.record({
        name: fc.constant("addPage"),
        title: fc.string({ minLength: 1, maxLength: 12 }),
      }),
      fc.record({ name: fc.constant("removePage"), at: fc.nat(8) }),
      fc.record({
        name: fc.constant("renamePage"),
        at: fc.nat(8),
        title: fc.string({ minLength: 1, maxLength: 12 }),
      }),
      fc.record({
        name: fc.constant("movePage"),
        at: fc.nat(8),
        direction: fc.constantFrom("up", "down"),
        steps: fc.integer({ min: 1, max: 3 }),
      }),
      fc.record({
        name: fc.constant("updatePageSettings"),
        at: fc.nat(8),
        description: fc.string({ maxLength: 20 }),
        hideFromSearch: fc.boolean(),
      }),
      fc.record({
        name: fc.constant("updateSettings"),
        siteName: fc.string({ minLength: 1, maxLength: 20 }),
      }),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 10 }), async (steps) => {
        const { history, host } = setup(true, withPages("Prices", "Contact"));
        const api = createCommandApi(host);
        const states = [history.document.getState()];
        for (const each of steps) {
          const order = history.document.getState().pageOrder;
          const pageId = "at" in each ? order[each.at % order.length] : undefined;
          const {
            name,
            at: _at,
            siteName,
            ...rest
          } = each as typeof each & {
            at?: number;
            siteName?: string;
          };
          const input =
            name === "updateSettings"
              ? { general: { name: siteName } }
              : pageId === undefined
                ? rest
                : { pageId, ...rest };
          const result = await api.run(name, input, app);
          const entries = history.state.getState().entries;
          const now = history.document.getState();
          if (result.status === "done" && now !== states.at(-1)) {
            expect(entries.length).toBe(states.length);
            expect(entries.at(-1)?.label).toBe(result.label);
            expect(result.label.startsWith("AI (Claude): ")).toBe(true);
            states.push(now);
          } else {
            // Refused (the home page, "Page not found", the end of a folder…): no step.
            expect(entries.length).toBe(states.length - 1);
            expect(now).toBe(states.at(-1));
          }
        }
        for (let at = states.length - 1; at > 0; at--) {
          history.undo();
          expect(history.document.getState()).toEqual(states[at - 1]);
        }
      }),
      { numRuns: 60 },
    );
  });
});

describe("a link's value, checked as before (#1480)", () => {
  it("refuses a link that isn't one, in the same words", async () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const location = home(history);
    const set = async (buttonLink: unknown) =>
      api.run("updateFields", { location, nodeId: "hero", values: { buttonLink } }, app);

    expect({
      noKind: await set({ href: "https://example.com" }),
      badEmail: await set({ kind: "email", address: "not an address" }),
      badUrl: await set({ kind: "url", href: "javascript:alert(1)" }),
    }).toMatchInlineSnapshot(`
      {
        "badEmail": {
          "message": ""buttonLink" isn't a valid link: ✖ Invalid email address
        → at address",
          "status": "invalid",
        },
        "badUrl": {
          "message": ""buttonLink" isn't a valid link: ✖ Invalid URL
        → at href",
          "status": "invalid",
        },
        "noKind": {
          "message": ""buttonLink" isn't a valid link: ✖ Invalid discriminator value. Expected 'page' | 'email' | 'phone' | 'url' | 'file' | 'list'
        → at kind",
          "status": "invalid",
        },
      }
    `);
    expect((await set({ kind: "phone", number: "+44 20 7946 0000" })).status).toBe("done");
  });
});

describe("a link's value schema, defined once (#1480)", () => {
  const LINK = { $ref: valueSchemaRef("link") };
  /** Text only a link's schema holds: its email branch. */
  const LINK_BODY = '"const":"email"';

  it("names it in every link field's schema, and spells it out in no answer", () => {
    const { history, host } = setup();
    const api = createCommandApi(host);
    const hero = (api.query("components", { type: "Hero" }) as { data: ComponentDetail }).data;
    const fields = api.query("fields", { location: home(history), nodeId: "hero" });

    expect(hero.fields.buttonLink?.schema).toMatchObject(LINK);
    expect(hero.fields.secondButtonLink?.schema).toMatchObject(LINK);
    expect(JSON.stringify(fields)).toContain(JSON.stringify(LINK.$ref));
    expect(JSON.stringify(fields)).not.toContain(LINK_BODY);
    for (const [type] of usableComponents(CATALOGUE)) {
      expect(
        JSON.stringify(componentDetail(CATALOGUE, type, { styles: true })),
        type,
      ).not.toContain(LINK_BODY);
    }
  });

  it("names it however a field holds it: in a list's items, optional, nullable or defaulted", () => {
    const listed = jsonSchema(
      fieldValueSchema({ kind: "list", fields: { link: { kind: "link" } } }),
    );
    const wrapped = jsonSchema(
      z.strictObject({
        optional: linkValueSchema.optional(),
        nullable: linkValueSchema.nullable(),
        defaulted: linkValueSchema.default({ kind: "url", href: "https://example.com" }),
      }),
    );

    expect(listed).toMatchObject({ items: { properties: { link: LINK } } });
    expect(wrapped).toMatchObject({
      properties: {
        optional: LINK,
        nullable: { anyOf: [LINK, { type: "null" }] },
        defaulted: { ...LINK, default: { kind: "url", href: "https://example.com" } },
      },
    });
    expect(JSON.stringify([listed, wrapped])).not.toContain(LINK_BODY);
  });

  it("keeps what a field says of itself beside the reference", () => {
    const home = { kind: "url", href: "https://example.com" };
    const described = linkValueSchema
      .describe("Where the button goes")
      .meta({ title: "Button", default: home, examples: [home], deprecated: true });

    expect(jsonSchema(described)).toEqual({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      ...LINK,
      description: "Where the button goes",
      title: "Button",
      default: home,
      examples: [home],
      deprecated: true,
    });
  });

  it("defines it once, where the reference points, as the link schema itself", () => {
    const resource = JSON.parse(catalogueResourceText(CATALOGUE)) as unknown;
    const [uri, pointer] = LINK.$ref.split("#");
    const resolved = (pointer ?? "")
      .split("/")
      .slice(1)
      .reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], resource);
    const defined = valueSchemaDetails().link;

    expect(uri).toBe(CATALOGUE_RESOURCE.uri);
    expect(resolved).toEqual(defined);
    expect(defined).toEqual(z.toJSONSchema(linkValueSchema, { unrepresentable: "any" }));
  });
});
