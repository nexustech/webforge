// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FieldRenderersProvider } from "@webforge/editor-ui";
import {
  type CollectionId,
  EMAIL_SUBJECT_MAX,
  MENU_LABEL_MAX,
  type MediaId,
  type NodeDoc,
  type PageDoc,
} from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { EditPanelHost } from "../editor/editing/EditPanelHost.js";
import { currentPage } from "../editor/editor-session.js";
import { sessionWith } from "../testing/fixtures.js";
import { LinkDialog } from "./LinkDialog.js";
import { linkFieldRenderer } from "./LinkField.js";

afterEach(cleanup);

/**
 * The starter page with a Hero to link from and an "Opening times" section to link to, with
 * `times`' props over its own.
 */
function setUp(buttonLink?: unknown, times: Record<string, unknown> = {}) {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content.push(
    {
      type: "Hero",
      props: {
        id: "hero",
        ...structuredClone(siteLibrary.components.Hero?.defaults ?? {}),
        ...(buttonLink === undefined ? {} : { buttonLink }),
      },
    },
    {
      type: "Section",
      props: { id: "times", layerName: "Opening times", content: [], ...times },
    },
  );
  const session = sessionWith(site);
  session.select("hero");
  render(
    <FieldRenderersProvider renderers={{ link: linkFieldRenderer({ session }) }}>
      <EditPanelHost session={session} flush={() => undefined} />
    </FieldRenderersProvider>,
  );
  const node = (id: string) =>
    (currentPage(session)?.doc as PageDoc | undefined)?.content.find(
      (n: NodeDoc) => n.props.id === id,
    )?.props;
  const labels = () => session.history.entries().map((entry) => entry.label);
  // The first button's link field: the Hero has a second button's too (HH-5).
  const field = () => {
    const row = document.querySelector<HTMLElement>('[data-field="buttonLink"]');
    if (row === null) throw new Error("No button link field");
    return within(row);
  };
  return {
    session,
    node,
    labels,
    field,
    home: site.homePageId,
    // No wait between events, and addresses pasted rather than typed: each typed character waited
    // a timer tick and redrew the dialog, which took these tests past 5 s under a busy full run.
    user: userEvent.setup({ delay: null }),
  };
}

describe("LinkField and LinkDialog (F-ED-18)", () => {
  it("links to a Blog's own page, chosen among the pages, with no section (#940)", async () => {
    const { session, node, user, field } = setUp();
    const blog = "blog" as CollectionId;
    session.edit("insert", "Added a blog", (draft) => {
      draft.collections[blog] = {
        id: blog,
        preset: "blog",
        name: "Blog",
        folder: "blog",
        fields: [],
        design: { before: [], after: [] },
      };
    });
    session.select("hero");

    await user.click(await field().findByRole("button", { name: "Button link Add Link…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Link" }));
    await user.selectOptions(dialog.getByRole("combobox", { name: "Page" }), "Blog (all posts)");
    expect(dialog.queryByRole("combobox", { name: "Section" })).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(node("hero")?.buttonLink).toEqual({ kind: "list", collectionId: "blog" });
    expect(screen.getByText("Blog (all posts)")).toBeTruthy();
  });

  it("links to a section, giving it an anchor in the same undo step", async () => {
    const { session, node, labels, home, user, field } = setUp();
    expect(field().getByText("No link")).toBeTruthy();

    await user.click(field().getByRole("button", { name: "Button link Add Link…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Link" }));
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("checkbox", { name: "Open in a new tab" }));
    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(node("hero")?.buttonLink).toEqual({
      kind: "page",
      pageId: home,
      anchor: "opening-times",
      newTab: true,
    });
    expect(node("times")?.advanced).toEqual({ anchorId: "opening-times" });
    expect(labels()).toEqual(["Changed Hero button link"]);
    expect(screen.getByText("My site › Opening times")).toBeTruthy();

    session.history.undo();
    expect(node("times")?.advanced).toBeUndefined();
  });

  it("says when a section's anchor ID can't be linked to, under Section, and won't save", async () => {
    // An anchor ID the link schema refuses (typed in the Advanced tab): before, Save stayed off
    // with nothing said, since no field showed the anchor's problem (#435 review).
    const { node, user, field } = setUp(undefined, { advanced: { anchorId: "Opening Times!" } });

    await user.click(field().getByRole("button", { name: "Button link Add Link…" }));
    const dialog = within(screen.getByRole("dialog", { name: "Link" }));
    const section = dialog.getByRole("combobox", { name: "Section" });
    await user.selectOptions(section, "Opening times");

    expect(section.getAttribute("aria-invalid")).toBe("true");
    expect(dialog.getByText(/anchor ID can't be used in a link/)).toBeTruthy();
    // Save off, saying why (#1756).
    const save = dialog.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(save)).toBe(
      "This section can't be linked to: change its anchor ID in the Edit panel's Advanced tab.",
    );
    await user.selectOptions(section, "Top of the page");
    expect(section.getAttribute("aria-invalid")).not.toBe("true");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    expect(node("hero")?.buttonLink).toEqual({ kind: "page", pageId: expect.any(String) });
  });

  it("checks addresses before saving, and adds https:// to a bare web address", async () => {
    const { node, user, field } = setUp();

    await user.click(field().getByRole("button", { name: "Button link Add Link…" }));
    const dialog = within(screen.getByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Email" }));
    await user.click(dialog.getByRole("textbox", { name: "Email address" }));
    await user.paste("not an address");
    // Save off, saying why, at once; the field's own problem once it's left (#1756).
    const save = dialog.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(save)).toBe(
      "Not an email address yet: type one such as hello@example.com.",
    );
    expect(dialog.queryByText(/Enter an email address/)).toBeNull();
    await user.tab();
    // Under the field, which it describes (#391).
    expect(
      dialog.getByRole("textbox", { name: "Email address" }).getAttribute("aria-invalid"),
    ).toBe("true");
    expect(dialog.getByText(/Enter an email address/)).toBeTruthy();

    await user.click(dialog.getByRole("radio", { name: "Web address" }));
    await user.click(dialog.getByRole("textbox", { name: "Web address" }));
    await user.paste("example.com/menu");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(node("hero")?.buttonLink).toEqual({ kind: "url", href: "https://example.com/menu" });
  });

  it("edits a phone link, and removes a link", async () => {
    const { node, labels, user, field } = setUp({ kind: "phone", number: "01234 567890" });
    expect(screen.getByText("01234 567890")).toBeTruthy();

    await user.click(field().getByRole("button", { name: "Button link Change Link…" }));
    const number = within(screen.getByRole("dialog")).getByRole("textbox", {
      name: "Phone number",
    });
    expect((number as HTMLInputElement).value).toBe("01234 567890");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await user.click(field().getByRole("button", { name: "Button link Remove Link" }));

    expect(node("hero")?.buttonLink).toBeUndefined();
    expect(labels()).toEqual(["Changed Hero button link"]);
  });

  it("sets the link of an element in the shared Footer in the site's layout (F-ED-7)", async () => {
    const { session, user, field } = setUp();
    act(() => {
      session.edit("insert", "Added Hero", (draft) => {
        const hero = draft.pages[draft.homePageId]?.doc.content.find((n) => n.props.id === "hero");
        if (hero !== undefined)
          draft.layout.footer.push({ ...hero, props: { ...hero.props, id: "shared-hero" } });
      });
      session.select("shared-hero");
    });

    await user.click(field().getByRole("button", { name: "Button link Add Link…" }));
    const dialog = within(screen.getByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Web address" }));
    await user.click(dialog.getByRole("textbox", { name: "Web address" }));
    await user.paste("example.com");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    const shared = session.history.document.getState().layout.footer.at(-1);
    expect(shared?.props.buttonLink).toEqual({ kind: "url", href: "https://example.com" });
    expect(session.history.entries().at(-1)?.label).toBe("Changed shared Hero button link");
  });

  it("shows a page path typed before link fields until it is replaced", () => {
    const { field } = setUp("about");

    expect(screen.getByText("about")).toBeTruthy();
    expect(field().getByRole("button", { name: "Button link Change Link…" })).toBeTruthy();
  });

  describe("links to documents in Media (1.28)", () => {
    const addPrices = (session: ReturnType<typeof setUp>["session"]) =>
      session.edit("insert", "Added file", (draft) => {
        draft.media["prices" as MediaId] = {
          id: "prices" as MediaId,
          hash: "b".repeat(64),
          name: "prices",
          fileName: "Price list.pdf",
          kind: "file",
          mimeType: "application/pdf",
          size: 1200,
        };
      });

    it("links to a document, in a new tab by default, or as a download", async () => {
      const { session, node, user, field } = setUp();
      act(() => addPrices(session));

      await user.click(field().getByRole("button", { name: "Button link Add Link…" }));
      const dialog = within(screen.getByRole("dialog", { name: "Link" }));
      await user.click(dialog.getByRole("radio", { name: "File" }));
      expect(
        (dialog.getByRole("checkbox", { name: "Open in a new tab" }) as HTMLInputElement).checked,
      ).toBe(true);
      await user.click(
        dialog.getByRole("checkbox", { name: "Download the file instead of opening it" }),
      );
      await user.click(dialog.getByRole("button", { name: "Save" }));

      expect(node("hero")?.buttonLink).toEqual({
        kind: "file",
        mediaId: "prices",
        newTab: true,
        download: true,
      });
      expect(screen.getByText("Price list.pdf")).toBeTruthy();
    });

    it("asks for a document in Media first when there is none", async () => {
      const { user, field } = setUp();

      await user.click(field().getByRole("button", { name: "Button link Add Link…" }));
      const dialog = within(screen.getByRole("dialog", { name: "Link" }));
      await user.click(dialog.getByRole("radio", { name: "File" }));

      expect(dialog.getByText("Add a file to Media first, then link to it.")).toBeTruthy();
      const save = dialog.getByRole("button", { name: "Save" });
      expect(save.getAttribute("aria-disabled")).toBe("true");
      expect(describedText(save)).toBe("No file in Media yet: add one first, then link to it.");
    });
  });
});

describe("LinkDialog's held Save (#1756, #1757)", () => {
  /** The dialog for a menu item's email link, which asks for a label too. */
  function openWith(label: string, subject: string) {
    render(
      <LinkDialog
        open
        link={{ kind: "email", address: "hello@example.com", subject }}
        label={label}
        site={starterSite()}
        targets={[]}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    return screen.getByRole("button", { name: "Save" });
  }

  it("says a label longer than a menu item's may be is too long", () => {
    const save = openWith("A".repeat(MENU_LABEL_MAX + 1), "");
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(save)).toBe(
      `“Label” is too long: shorten it to ${MENU_LABEL_MAX} characters or fewer.`,
    );
  });

  it("says a subject longer than an email's may be is too long", () => {
    const save = openWith("Email us", "A".repeat(EMAIL_SUBJECT_MAX + 1));
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(describedText(save)).toBe(
      `“Subject” is too long: shorten it to ${EMAIL_SUBJECT_MAX} characters or fewer.`,
    );
  });
});
