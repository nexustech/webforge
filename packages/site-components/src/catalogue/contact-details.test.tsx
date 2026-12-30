import { t } from "@webforge/i18n/components";
import type { BindableSetting, NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteNode } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";
import type { RenderContext } from "../schema.js";
import { siteLibrary } from "./index.js";

const section = (props: Record<string, unknown> = {}): NodeDoc => ({
  type: "ContactDetails",
  props: { id: "contact", ...siteLibrary.components.ContactDetails?.defaults, ...props },
});

const SETTINGS: Partial<Record<BindableSetting, string>> = {
  "contact.address": "1 High Street\nHightown",
  "contact.phone": "+44 1234 567890",
  "contact.email": "hello@rosas.example",
  "contact.openingHoursNote": "Closed on bank holidays.",
};

/** The export's context: links resolved, the site's settings and hours, no hints. */
const exported = (
  settings: Partial<Record<BindableSetting, string>> = SETTINGS,
  openingHours: RenderContext["openingHours"] = [
    { days: ["tue", "wed", "thu", "fri"], opens: "07:00", closes: "15:00" },
  ],
): RenderContext => ({
  ...EDITOR_RENDER_CONTEXT,
  href: (link) =>
    link.kind === "phone"
      ? `tel:${link.number}`
      : link.kind === "email"
        ? `mailto:${link.address}`
        : "#",
  setting: (key) => settings[key],
  openingHours,
});

const html = (node: NodeDoc, context: RenderContext = exported()) =>
  renderNodesToHtml([node], siteLibrary, context);

describe("Opening hours and contact (2.8)", () => {
  it("lists the opening hours and their note from Site Settings", () => {
    const drawn = html(section());

    expect(drawn).toContain('class="site-contact');
    expect(drawn).toContain(t("siteText.openingHours"));
    expect(drawn).toContain(
      '<dt class="font-medium">Tuesday to Friday</dt><dd><time dateTime="07:00">07:00</time>–<time dateTime="15:00">15:00</time></dd>',
    );
    expect(drawn).toContain("Closed on bank holidays.");
  });

  it("gives the address, and the phone number and email address as links", () => {
    const drawn = html(section());

    expect(drawn).toContain("<address");
    expect(drawn).toContain("1 High Street<br/>Hightown");
    expect(drawn).toContain('<a class="link" href="tel:+44 1234 567890">+44 1234 567890</a>');
    expect(drawn).toContain(
      '<a class="link" href="mailto:hello@rosas.example">hello@rosas.example</a>',
    );
  });

  it("follows Site Settings: the same section shows what they hold now", () => {
    const now = html(section(), exported({ ...SETTINGS, "contact.phone": "+44 1111 222333" }));

    expect(now).toContain("+44 1111 222333");
    expect(now).not.toContain("+44 1234 567890");
  });

  it("leaves out of the export what Site Settings don't have", () => {
    const drawn = html(section(), exported({ "contact.email": "hello@rosas.example" }, []));

    // No hours and no note: no hours at all.
    expect(drawn).not.toContain(t("siteText.openingHours"));
    expect(drawn).not.toContain(t("siteText.phone"));
    expect(drawn).not.toContain(t("siteText.address"));
    expect(drawn).toContain("hello@rosas.example");
  });

  it("shows on the canvas where to fill in what's empty", () => {
    const canvas: RenderContext = {
      ...exported({}, []),
      emptySetting: (key) => <em>{`hint:${key}`}</em>,
    };
    const drawn = html(section(), canvas);

    for (const key of [
      "contact.address",
      "contact.phone",
      "contact.email",
      "contact.openingHoursNote",
    ]) {
      expect(drawn).toContain(`hint:${key}`);
    }
  });

  it("asks for a note on opening hours only while there are no hours (#3062)", () => {
    const hint = "hint:contact.openingHoursNote";
    const canvas = (settings: Partial<Record<BindableSetting, string>>, isOpen: boolean) => ({
      ...exported(settings, isOpen ? exported().openingHours : []),
      emptySetting: (key: BindableSetting) => `hint:${key}`,
    });
    expect(html(section(), canvas({}, true))).not.toContain(hint);
    expect(html(section(), canvas({}, false))).toContain(hint);
    expect(html(section(), canvas(SETTINGS, true))).toContain("Closed on bank holidays.");
    // The export has neither the hint nor an empty line for it.
    expect(html(section(), exported({}))).not.toContain(hint);
    expect(html(section(), exported({}))).not.toContain("text-sm");
  });

  it("hides either part, and puts them side by side or one above the other", () => {
    expect(html(section({ showHours: false }))).not.toContain(t("siteText.openingHours"));
    expect(html(section({ showContact: false }))).not.toContain("<address");
    expect(html(section())).toContain("md:grid-cols-2");
    expect(html(section({ variant: "stacked" }))).not.toContain("md:grid-cols-2");
    // One part alone needs no columns.
    expect(html(section({ showHours: false }))).not.toContain("md:grid-cols-2");
  });

  /** The section in a column of the Footer, where it draws without its frame (5.39). */
  const inFooter = siteNode("Footer", {
    variant: "columns",
    columns: [siteNode("FooterColumn", { content: [section()] })],
  });
  const HOURS_TITLE = t("siteText.openingHours");
  const CONTACT_TITLE = t("siteText.contactUs");
  const hours = exported().openingHours;
  const places = [
    ["side by side", section(), true],
    ["one above the other", section({ variant: "stacked" }), false],
    ["in a Footer column", inFooter, false],
  ] as const;
  const { "contact.openingHoursNote": _note, ...contactOnly } = SETTINGS;
  // What Site Settings hold, and the parts that have something to say then.
  const filled = [
    ["only hours", exported({}, hours), [HOURS_TITLE]],
    [
      "only the note on hours",
      exported({ "contact.openingHoursNote": "Shut." }, []),
      [HOURS_TITLE],
    ],
    ["only contact details", exported(contactOnly, []), [CONTACT_TITLE]],
    ["an address alone", exported({ "contact.address": "1 High Street" }, []), [CONTACT_TITLE]],
    ["a phone number alone", exported({ "contact.phone": "+44 1" }, []), [CONTACT_TITLE]],
    ["an email address alone", exported({ "contact.email": "a@b.example" }, []), [CONTACT_TITLE]],
    ["both", exported(), [HOURS_TITLE, CONTACT_TITLE]],
    ["nothing", exported({}, []), []],
  ] as const;
  const drawnTitles = (drawn: string) =>
    [HOURS_TITLE, CONTACT_TITLE].filter((title) => drawn.includes(`>${title}<`));

  describe.each(places)("%s", (_, node, sideBySide) => {
    it.each(filled)(
      "draws only the parts with something to say, given %s (#1558)",
      (_, context, titles) => {
        const drawn = html(node, context);

        expect(drawnTitles(drawn)).toEqual([...titles]);
        // One part takes the whole width, as when the other is off; none leaves no empty box.
        expect(drawn.includes("md:grid-cols-2")).toBe(sideBySide && titles.length === 2);
        expect(drawn).not.toMatch(/<(div|address)[^>]*><\/\1>/);
      },
    );

    it.each(filled)(
      "keeps both parts on the canvas, with their hints, given %s (#1558)",
      (_, context) => {
        const drawn = html(node, {
          ...context,
          emptySetting: (key) => <em>{`hint:${key}`}</em>,
        });

        expect(drawnTitles(drawn)).toEqual([HOURS_TITLE, CONTACT_TITLE]);
        expect(drawn.includes("md:grid-cols-2")).toBe(sideBySide);
      },
    );
  });

  it("starts with its title, its text and both parts", () => {
    expect(siteLibrary.components.ContactDetails?.defaults).toMatchObject({
      title: t("starter.contactDetailsTitle"),
      showHours: true,
      showContact: true,
    });
  });
});
