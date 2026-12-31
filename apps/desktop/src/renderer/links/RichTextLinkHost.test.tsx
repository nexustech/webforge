// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "@webforge/editor-ui";
import type { LinkAnswer, LinkPicker, RichTextAt } from "@webforge/engine";
import { t } from "@webforge/i18n";
import type { MediaId, RichTextLink } from "@webforge/model";
import { type ComponentLibrary, siteLibrary } from "@webforge/site-components";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession, currentPage } from "../editor/editor-session.js";
import { openedDialog } from "../shell/opened-dialog.test-helper.js";
import { RichTextLinkHost } from "./RichTextLinkHost.js";

afterEach(cleanup);

/** The site's components, and one with two rich-text fields (a two-column text, say). */
const library: ComponentLibrary = {
  components: {
    ...siteLibrary.components,
    Columns: {
      label: "Columns",
      fields: {
        left: { kind: "richtext", label: "Left" },
        right: { kind: "richtext", label: "Right" },
      },
      defaults: {},
      render: () => null,
    },
  },
};

/** The starter text, being edited. */
const STARTER_TEXT: RichTextAt = { nodeId: "text-1", field: "text" };

function setUp() {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content.push(
    { type: "Section", props: { id: "times", layerName: "Opening times", content: [] } },
    { type: "Columns", props: { id: "columns", left: "<p>Left</p>", right: "<p>Right</p>" } },
  );
  const session = createEditorSession(() => library, site);
  // The starter text is being edited.
  session.select("text-1");
  const engine = createFakeEngine();
  render(<RichTextLinkHost session={session} engine={engine} />);
  const picker = vi.mocked(engine.setLinkPicker).mock.calls.at(-1)?.[0] as LinkPicker;
  /** Asks for a link as the format toolbar does, and returns its answer, once it comes. */
  const ask = (current: RichTextLink | null, at: RichTextAt | null = STARTER_TEXT) => {
    let answer: Promise<LinkAnswer | undefined> = Promise.resolve(undefined);
    act(() => {
      answer = picker(current, at);
    });
    return answer;
  };
  // No wait between events: the dialog redraws on every one (see LinkField.test.tsx).
  return { session, engine, ask, user: userEvent.setup({ delay: null }) };
}

describe("RichTextLinkHost (F-ED-3, F-ED-18)", () => {
  it("answers the toolbar with the link made in the dialog, a new tab and all", async () => {
    const { ask, user } = setUp();

    const answer = ask(null);
    const dialog = await openedDialog("Link");
    await user.click(dialog.getByRole("radio", { name: "Web address" }));
    await user.click(dialog.getByRole("textbox", { name: "Web address" }));
    await user.paste("example.com");
    await user.click(dialog.getByRole("checkbox", { name: "Open in a new tab" }));
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await expect(answer).resolves.toMatchObject({
      link: { href: "https://example.com", newTab: true },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("starts from the link at the caret, and leaves it as it is when cancelled", async () => {
    const { ask, user } = setUp();

    const answer = ask({ href: "mailto:rosa@example.com", newTab: false });
    const dialog = await openedDialog("Link");
    expect((dialog.getByRole("textbox", { name: "Email address" }) as HTMLInputElement).value).toBe(
      "rosa@example.com",
    );
    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await expect(answer).resolves.toBeUndefined();
  });

  it("gives a section linked to for the first time its anchor, in the text's session step", async () => {
    const { session, ask, user } = setUp();

    const answer = ask(null);
    const dialog = await openedDialog("Link");
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    const pageId = session.ui.getState().pageId;
    const chosen = await answer;
    expect(chosen?.link).toEqual({ href: `webforge:page/${pageId}#opening-times`, newTab: false });
    // Only once the link is sure to go in: one refused leaves no anchor, and no step (#3104).
    expect(session.history.entries()).toEqual([]);
    chosen?.applying?.();
    const section = currentPage(session)?.doc.content.find((node) => node.props.id === "times");
    expect(section?.props.advanced).toEqual({ anchorId: "opening-times" });
    // The text's step: the link that follows from the canvas joins it, and undo takes both away.
    const [entry] = session.history.entries();
    expect(entry?.label).toBe("Edited Text text");
    expect(entry?.coalesceKey).toBe(`text:${pageId}:text-1:text`);
  });

  it("joins the session of the field the link is made in, not the element's first", async () => {
    const { session, ask, user } = setUp();
    session.select("columns");

    const answer = ask(null, { nodeId: "columns", field: "right" });
    const dialog = await openedDialog("Link");
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    (await answer)?.applying?.();

    const pageId = session.ui.getState().pageId;
    const [entry] = session.history.entries();
    expect(entry?.coalesceKey).toBe(`text:${pageId}:columns:right`);
    expect(entry?.label).toBe("Edited Columns right");
  });

  it("gives the anchor a step of its own when the field isn't known", async () => {
    const { session, ask, user } = setUp();

    const answer = ask(null, null);
    const dialog = await openedDialog("Link");
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    (await answer)?.applying?.();

    const [entry] = session.history.entries();
    expect(entry?.coalesceKey).toBeNull();
    expect(entry?.label).toBe("Changed “Opening times” anchor ID");
  });

  it("says a link chosen for a text that changed meanwhile wasn't saved (#3104)", async () => {
    const { ask, user } = setUp();
    render(<Toaster theme="light" />);
    const answer = ask(null);
    const dialog = await openedDialog("Link");
    await user.selectOptions(dialog.getByRole("combobox", { name: "Section" }), "Opening times");
    await user.click(dialog.getByRole("button", { name: "Save" }));
    const chosen = await answer;
    act(() => chosen?.changed?.());
    await screen.findByText(t("link.textChanged"));
  });

  it("stops picking links when it goes, leaving an open request's text as it is", async () => {
    const { engine, ask } = setUp();

    const answer = ask(null);
    cleanup();

    await expect(answer).resolves.toBeUndefined();
    expect(engine.setLinkPicker).toHaveBeenLastCalledWith(null);
  });

  it("links to a document in Media, as a download if asked (1.28)", async () => {
    const { session, ask, user } = setUp();
    act(() =>
      session.edit("insert", "Added file", (draft) => {
        draft.media["prices" as MediaId] = {
          id: "prices" as MediaId,
          hash: "b".repeat(64),
          name: "prices",
          fileName: "Price list.pdf",
          kind: "file",
          mimeType: "application/pdf",
        };
      }),
    );

    const answer = ask(null);
    const dialog = within(await screen.findByRole("dialog", { name: "Link" }));
    await user.click(dialog.getByRole("radio", { name: "File" }));
    await user.click(
      dialog.getByRole("checkbox", { name: "Download the file instead of opening it" }),
    );
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await expect(answer).resolves.toMatchObject({
      link: { href: "webforge:file/prices?download", newTab: true },
    });
  });
});
