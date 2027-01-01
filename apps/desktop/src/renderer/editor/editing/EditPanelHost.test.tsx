// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  EditorLevelProvider,
  type FieldRenderers,
  FieldRenderersProvider,
} from "@webforge/editor-ui";
import { createTextEditor } from "@webforge/engine";
import { componentReason } from "@webforge/i18n/components";
import {
  copiedNodeId,
  findBrokenLinks,
  type MediaId,
  nodeDocSchema,
  type PageDoc,
  type PageEntry,
  type PageId,
  pageId,
} from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import {
  BACKGROUND_FIELDS,
  type ComponentLibrary,
  type FieldDef,
  siteLibrary,
} from "@webforge/site-components";
import { themePreset } from "@webforge/themes";
import { Profiler } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { CanvasApi } from "../../../shared/ipc/canvas.js";
import { starterSite } from "../../../shared/starter-site.js";
import { classesFieldRenderer, codeField, fieldRenderers } from "../../fields/index.js";
import { linkFieldRenderer } from "../../links/index.js";
import { addMedia, imageFieldRenderer } from "../../media/index.js";
import { addMenuItem } from "../../menu/index.js";
import { chooserForTest } from "../../testing/chooser.test-helper.js";
import { ownDrawingsForTest, preferencesForTest, sessionWith } from "../../testing/fixtures.js";
import { LINKED, linkedButton, linkedSite } from "../../testing/linked-site.js";
import { storyPreloadApi } from "../../testing/story-preload.js";
import {
  createEditorSession,
  currentPage,
  type EditorSession,
  runHistoryCommand,
} from "../editor-session.js";
import { installStepNotices } from "../lost-links-notice.js";
import { placedOverlay } from "../placed-overlay.js";
import { saveAsSharedSection } from "../shared-sections.js";
import type { Toasts } from "../undo-toasts.js";
import { EditPanelHost } from "./EditPanelHost.js";

afterEach(cleanup);

/** The starter page plus a Hero, which has several text fields. */
function siteWithHero() {
  const site = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  home.doc.content.push(
    {
      type: "Hero",
      props: { id: "hero", ...structuredClone(siteLibrary.components.Hero?.defaults ?? {}) },
    },
    {
      type: "Faq",
      props: {
        id: "faq",
        title: "Questions",
        items: [
          {
            type: "FaqItem",
            props: { id: "q1", question: "Open on Sunday?", answer: "<p>No</p>" },
          },
          { type: "FaqItem", props: { id: "q2", question: "Parking?", answer: "<p>Yes</p>" } },
        ],
      },
    },
  );
  return site;
}

/** The Edit panel for `nodeId`, with the app's renderers `renderersOf` gives for its session. */
function setup(
  nodeId: string | null = "heading-1",
  renderersOf: (session: EditorSession) => FieldRenderers = () => ({}),
) {
  const session = sessionWith(siteWithHero());
  session.select(nodeId);
  const flush = vi.fn();
  render(
    <FieldRenderersProvider renderers={renderersOf(session)}>
      <EditPanelHost session={session} flush={flush} />
    </FieldRenderersProvider>,
  );
  const labels = () => session.history.entries().map((entry) => entry.label);
  const heading = () => {
    const section = currentPage(session)?.doc.content[0];
    return (section?.props.content as PageDoc["content"] | undefined)?.[0]?.props;
  };
  const section = () => currentPage(session)?.doc.content[0]?.props;
  const questions = () =>
    (currentPage(session)?.doc.content[2]?.props.items as PageDoc["content"] | undefined)?.map(
      (item) => item.props.question,
    );
  // No wait between keystrokes: each redraws the panel, which in a busy full run took the Advanced
  // tab's tests past their timeout (see LinkField.test.tsx).
  return {
    session,
    flush,
    labels,
    heading,
    section,
    questions,
    user: userEvent.setup({ delay: null }),
  };
}

describe("EditPanelHost redraws (R9)", () => {
  it("draws nothing again, its link field included, while typing changes another element", () => {
    const session = sessionWith(siteWithHero());
    session.select("hero");
    let commits = 0;
    render(
      <FieldRenderersProvider renderers={{ link: linkFieldRenderer({ session }) }}>
        <Profiler id="panel" onRender={() => (commits += 1)}>
          <EditPanelHost session={session} flush={vi.fn()} />
        </Profiler>
      </FieldRenderersProvider>,
    );
    expect(screen.getByRole("textbox", { name: "Title" })).toBeTruthy();
    const drawn = commits;
    // Typing on the canvas, in the Heading: a new document, the same Hero.
    for (const text of ["W", "We", "Wel"]) {
      act(() =>
        session.edit("text", "Edited Heading text", (draft) => {
          const section = draft.pages[draft.homePageId]?.doc.content[0];
          const heading = (section?.props.content as PageDoc["content"] | undefined)?.[0];
          if (heading !== undefined) heading.props.text = text;
        }),
      );
    }
    expect(commits).toBe(drawn);

    // A change to the Hero itself is drawn.
    act(() =>
      session.edit("text", "Edited Hero title", (draft) => {
        const hero = draft.pages[draft.homePageId]?.doc.content[1];
        if (hero !== undefined) hero.props.title = "Fresh bread";
      }),
    );
    expect(commits).toBeGreaterThan(drawn);
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveProperty("value", "Fresh bread");
  });
});

describe("EditPanelHost redraws a Section (R9, #296 review)", () => {
  it("draws nothing again while typing in an element inside the selected Section", () => {
    const session = sessionWith(siteWithHero());
    session.select("section-1");
    let commits = 0;
    render(
      <Profiler id="panel" onRender={() => (commits += 1)}>
        <EditPanelHost session={session} flush={vi.fn()} />
      </Profiler>,
    );
    const drawn = commits;
    act(() =>
      session.edit("text", "Edited Heading text", (draft) => {
        const section = draft.pages[draft.homePageId]?.doc.content[0];
        const heading = (section?.props.content as PageDoc["content"] | undefined)?.[0];
        if (heading !== undefined) heading.props.text = "Welcome in";
      }),
    );
    expect(commits).toBe(drawn);
  });
});

describe("EditPanelHost changes to an element that has gone (#296 review)", () => {
  it("does nothing with a change still on its way once the element is deleted", () => {
    const { session, labels } = setup("hero");
    const title = screen.getByRole("textbox", { name: "Title" });
    act(() => {
      // Deleted, and the panel not drawn again yet: its handlers are the Hero's.
      session.edit("remove", "Deleted Hero", (draft) => {
        const content = draft.pages[draft.homePageId]?.doc.content;
        content?.splice(1, 1);
      });
      fireEvent.change(title, { target: { value: "Fresh bread" } });
    });
    expect(labels()).toEqual(["Deleted Hero"]);
  });
});

describe("EditPanelHost in Content mode (M3)", () => {
  it("keeps texts, links and list items, and leaves styles out", async () => {
    const session = sessionWith(siteWithHero());
    session.select("hero");
    const view = render(<EditPanelHost session={session} flush={vi.fn()} contentOnly />);

    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Content"]);
    expect(screen.getByRole("textbox", { name: "Title" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Button text" })).toBeTruthy();
    expect(screen.queryByText("Alignment")).toBeNull();
    // A list's items stay editable.
    act(() => session.select("faq"));
    view.rerender(<EditPanelHost session={session} flush={vi.fn()} contentOnly />);
    expect(screen.getByRole("button", { name: /Add Question/ })).toBeTruthy();
  });
});

describe("EditPanelHost", () => {
  it("asks for a selection when nothing is selected", () => {
    setup(null);

    expect(
      screen.getByText("Select an element on the page, or in Layers, to edit it."),
    ).toBeDefined();
  });

  it("says how many elements are selected while several are (1.31)", () => {
    const { session } = setup();
    act(() => session.selectElements(["heading-1", "text-1", "hero-1"]));

    expect(screen.getByRole("status").textContent).toBe("3 elements selected");
  });

  it("shows the selected element's fields", () => {
    setup();

    expect(screen.getByRole("heading", { name: "Heading" })).toBeDefined();
    expect((screen.getByLabelText("Text") as HTMLInputElement).value).toBe(
      "Welcome to our business",
    );
  });

  it("leaves Style this ‹component›…'s deeper groups to the dialog (3.13b)", async () => {
    setup();

    await userEvent.setup({ delay: null }).click(screen.getByRole("tab", { name: "Style" }));

    expect(screen.getByRole("button", { name: "Appearance" })).toBeDefined();
    for (const label of ["Gradient", "Top border", "Top left corner", "Inner shadow"]) {
      expect(screen.queryByLabelText(label), label).toBeNull();
    }
    // An element's padding is the Appearance group's too (CT-5).
    expect(document.querySelector('[data-field="lookPadding"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: "When hovered" })).toBeNull();
  });

  it("records a choice as one labelled step that keeps the element selected", async () => {
    const { session, flush, labels, heading, user } = setup();
    await user.click(screen.getByRole("tab", { name: "Style" }));

    await user.selectOptions(screen.getByLabelText("Size"), "small");

    expect(labels()).toEqual(["Changed Heading size"]);
    expect(heading()?.size).toBe("small");
    expect(flush).toHaveBeenCalled();
    expect(session.history.entries()[0]?.selectionAfter.nodeId).toBe("heading-1");
  });

  it("resets a changed field to its default as one step, and then offers no reset (UX-13)", async () => {
    const { session, labels, heading, user } = setup();
    await user.click(screen.getByRole("tab", { name: "Style" }));
    const size = screen.getByLabelText("Size");
    await user.selectOptions(size, "small");

    fireEvent.contextMenu(screen.getByText("Size", { selector: "label" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset to Default" }));

    expect(labels()).toEqual(["Changed Heading size", "Reset Heading size"]);
    // The Heading's own default, not the starter site's value.
    expect(heading()?.size).toBe(siteLibrary.components.Heading?.defaults.size);
    expect(session.history.entries()[1]?.selectionAfter.nodeId).toBe("heading-1");
    fireEvent.contextMenu(screen.getByText("Size", { selector: "label" }));
    expect(
      (await screen.findByRole("menuitem", { name: "Reset to Default" })).getAttribute(
        "aria-disabled",
      ),
    ).toBe("true");
  });

  it("makes one step of a visit to a text field, however much is typed", async () => {
    const { session, labels, heading, user } = setup();
    const input = screen.getByLabelText("Text");

    await user.type(input, " today");
    fireEvent.blur(input);

    expect(labels()).toEqual(["Edited Heading text"]);
    expect(heading()?.text).toBe("Welcome to our business today");
    act(() => {
      session.history.undo();
    });
    expect(heading()?.text).toBe("Welcome to our business");
    expect((input as HTMLInputElement).value).toBe("Welcome to our business");
  });

  it("ends a field's run of edits when the selection moves on while it has focus", async () => {
    const { session, labels, user } = setup();
    const input = screen.getByLabelText("Text");
    await user.type(input, "!");

    act(() => session.select("hero"));
    act(() => session.select("heading-1"));
    await user.type(screen.getByLabelText("Text"), "?");

    expect(labels()).toEqual(["Edited Heading text", "Edited Heading text"]);
  });

  it("names the field for elements with several texts", async () => {
    const { labels, user } = setup("hero");

    await user.type(screen.getByLabelText("Button text"), "!");

    expect(labels()).toEqual(["Edited Hero button text"]);
  });

  it("writes nothing back when its element is deleted while a field is open", async () => {
    const { session, labels, user } = setup();
    const input = screen.getByLabelText("Text");
    await user.type(input, "!");

    act(() => {
      session.edit("remove", "Deleted Heading", (draft) => {
        const home = draft.pages[draft.homePageId]?.doc.content[0];
        if (home !== undefined) home.props.content = [];
      });
      session.select(null);
    });
    fireEvent.blur(input);

    expect(
      screen.getByText("Select an element on the page, or in Layers, to edit it."),
    ).toBeDefined();
    expect(labels()).toEqual(["Edited Heading text", "Deleted Heading"]);
    const section = currentPage(session)?.doc.content[0];
    expect(section?.props.content).toEqual([]);
  });

  it("shows the empty state for a selection on another page", () => {
    const { session } = setup();

    // The page shown is taken away under the editor; nothing can show a page that isn't there.
    act(() =>
      session.edit("props", "Removed the page shown", (draft) => {
        delete draft.pages[session.ui.getState().pageId];
      }),
    );

    expect(
      screen.getByText("Select an element on the page, or in Layers, to edit it."),
    ).toBeDefined();
  });

  it("edits an element of a linked copy in its shared section, which every copy shows (F-ED-23)", async () => {
    const { session, labels, user } = setup("section-1");
    act(() => {
      saveAsSharedSection(session, "Welcome");
    });
    const [shared] = Object.values(session.history.document.getState().sharedSections);
    if (shared === undefined) throw new Error("not saved");
    const copyId = currentPage(session)?.doc.content[0]?.props.id ?? "";
    act(() => session.select(copiedNodeId(copyId, "heading-1")));
    const sharedHeading = () =>
      (
        session.history.document.getState().sharedSections[shared.id]?.section.props.content as
          | PageDoc["content"]
          | undefined
      )?.[0]?.props;
    const pageBefore = currentPage(session)?.doc;
    const input = screen.getByLabelText("Text");

    await user.type(input, " today");
    fireEvent.blur(input);

    expect(sharedHeading()?.text).toBe("Welcome to our business today");
    expect(currentPage(session)?.doc).toBe(pageBefore);
    expect(labels()).toEqual([
      "Saved “Welcome” as a shared section",
      "Edited shared section “Welcome”",
    ]);
    // Still selected as the canvas shows it.
    expect(session.history.entries()[1]?.selectionAfter.nodeId).toBe(
      copiedNodeId(copyId, "heading-1"),
    );
    act(() => {
      session.history.undo();
    });
    expect(sharedHeading()?.text).toBe("Welcome to our business");
  });

  it("edits the shared Footer in the site's layout, which every page shows (F-ED-7)", async () => {
    const { session, labels, user } = setup("footer");
    const footer = () => session.history.document.getState().layout.footer[0]?.props;
    const pageBefore = currentPage(session)?.doc;
    const input = screen.getByLabelText("Text");
    expect(screen.getByRole("heading", { name: "Footer" })).toBeDefined();

    await user.type(input, " Bye!");
    fireEvent.blur(input);

    expect(footer()?.text).toBe("Thanks for visiting. Bye!");
    expect(labels()).toEqual(["Edited shared Footer text"]);
    expect(currentPage(session)?.doc).toBe(pageBefore);
    act(() => {
      session.history.undo();
    });
    expect(footer()?.text).toBe("Thanks for visiting.");
  });

  describe("style fields (1.14 part 2)", () => {
    /** The choices for one side of a box field: "Space inside Top". */
    const side = (name: string) => within(screen.getByRole("radiogroup", { name }));

    it("sets a value for the device being viewed, marks it and drops it again", async () => {
      const { session, labels, section, user } = setup("section-1");
      act(() => session.setViewport("mobile"));

      await user.click(side("Space inside Top").getByRole("radio", { name: "S" }));

      expect(section()?.padding).toEqual({
        $responsive: { desktop: { top: "m", bottom: "m" }, mobile: { top: "s", bottom: "m" } },
      });
      // Its dot is the accent colour on Mobile; Desktop shows no dots (UX-19).
      expect(
        screen.getByRole("button", { name: /^Space inside: set for Mobile only/ }),
      ).toBeDefined();
      act(() => session.setViewport("desktop"));
      expect(document.querySelectorAll("[data-device-dot]")).toHaveLength(0);
      expect(
        side("Space inside Top").getByRole("radio", { name: "M" }).getAttribute("aria-checked"),
      ).toBe("true");

      act(() => session.setViewport("mobile"));
      await user.click(screen.getByRole("button", { name: /^Space inside: set for Mobile only/ }));

      expect(section()?.padding).toEqual({ top: "m", bottom: "m" });
      expect(labels()).toEqual([
        "Changed Section space inside on Mobile",
        "Reset Section space inside on Mobile",
      ]);
      // Back to Desktop's value: the dot is grey again.
      expect(
        screen.getByRole("img", { name: /^Space inside: same as Desktop on Mobile/ }),
      ).toBeDefined();
    });

    it("shows a kind's look set per device as the look's, not as the element's own (3.12)", async () => {
      const site = siteWithHero();
      site.theme.looks = {
        Heading: { lookShadow: { $responsive: { desktop: "large", mobile: "none" } } },
      };
      const session = sessionWith(site);
      session.select("heading-1");
      render(<EditPanelHost session={session} flush={vi.fn()} />);
      act(() => session.setViewport("mobile"));
      await userEvent.setup({ delay: null }).click(screen.getByRole("tab", { name: "Style" }));

      // The look's Mobile value, marked as following Desktop: not set for Mobile on this Heading,
      // so there's no per-device Reset to write the look into it.
      expect(screen.getByRole("img", { name: /^Shadow: same as Desktop on Mobile/ })).toBeDefined();
      expect(screen.queryByRole("button", { name: /^Shadow: set for Mobile only/ })).toBeNull();
      const heading = (
        currentPage(session)?.doc.content[0]?.props.content as PageDoc["content"] | undefined
      )?.[0];
      expect(heading?.props.lookShadow).toBeUndefined();
    });

    it("says where each Appearance value comes from, and shows the theme's (3.12, CT-3)", async () => {
      const site = siteWithHero();
      site.theme.looks = { Heading: { lookShadow: "large" } };
      const heading = (
        site.pages[site.homePageId]?.doc.content[0]?.props.content as PageDoc["content"] | undefined
      )?.[0];
      if (heading !== undefined)
        Object.assign(heading.props, { lookCorners: "full", lookShadow: "small" });
      const session = sessionWith(site);
      session.select("heading-1");
      const revealSource = vi.fn();
      render(<EditPanelHost session={session} flush={vi.fn()} revealSource={revealSource} />);
      const user = userEvent.setup({ delay: null });
      await user.click(screen.getByRole("tab", { name: "Style" }));
      const sourceOf = (field: string) =>
        document.querySelector(`[data-field="${field}"] [data-source]`)?.textContent;

      expect(sourceOf("lookCorners")).toBe("Set here");
      expect(sourceOf("lookShadow")).toBe("Set here");
      // Nothing to add to the control's own *Theme's* (#567).
      expect(sourceOf("lookColor")).toBeUndefined();

      // Reset where the Heading look sets it: back to the look, which it then follows.
      fireEvent.contextMenu(screen.getByText("Shadow", { selector: "label" }));
      await user.click(await screen.findByRole("menuitem", { name: "Reset to Theme's Look" }));
      expect(sourceOf("lookShadow")).toBe("Same as the theme's look for Heading");
      await user.click(
        screen.getByRole("button", { name: "Same as the theme's look for Heading" }),
      );
      expect(revealSource).toHaveBeenCalledWith("look:Heading");

      // On Mobile, Reset makes the device follow Desktop: not the look's (#567).
      act(() => session.setViewport("mobile"));
      fireEvent.contextMenu(screen.getByText("Shadow", { selector: "label" }));
      expect(await screen.findByRole("menuitem", { name: "Reset to Default" })).toBeDefined();
      expect(screen.queryByRole("menuitem", { name: "Reset to Theme's Look" })).toBeNull();
    });

    it("sets another device's value from its row, and dots the device in effect (SP-5)", async () => {
      const { session, labels, section, user } = setup("section-1");
      await user.click(screen.getByRole("button", { name: "Space inside on each device" }));
      const row = (device: string) =>
        within(document.querySelector(`[data-device="${device}"]`) as HTMLElement);
      const inEffect = () =>
        [...document.querySelectorAll("[data-device]")]
          .filter((each) => within(each as HTMLElement).queryByRole("img", { name: /In effect/ }))
          .map((each) => each.getAttribute("data-device"));
      expect(inEffect()).toEqual(["desktop"]);

      // From Desktop, Mobile's own value: one step, named for Mobile.
      await user.click(row("mobile").getAllByRole("radio", { name: "S" })[0] as HTMLElement);
      expect(labels()).toEqual(["Changed Section space inside on Mobile"]);
      expect(section()?.padding).toMatchObject({ $responsive: { mobile: { top: "s" } } });

      // Shown on Mobile, Mobile's value is the one in effect; Tablet still takes Desktop's.
      act(() => session.setViewport("mobile"));
      expect(inEffect()).toEqual(["mobile"]);
      expect(row("mobile").getByText("Mobile").className).toContain("text-ring");
      expect(row("tablet").getByText("Tablet").className).not.toContain("text-ring");
    });

    it("resets a changed group to its defaults as one step, named by the group (UX-13)", async () => {
      const { labels, section, user } = setup("section-1");
      await user.click(side("Space inside Top").getByRole("radio", { name: "S" }));
      const spacing = screen.getByRole("button", { name: "Spacing" });
      expect(spacing.hasAttribute("data-changed")).toBe(true);

      fireEvent.contextMenu(spacing);
      await user.click(await screen.findByRole("menuitem", { name: "Reset Group to Default" }));

      expect(labels()).toEqual(["Changed Section space inside", "Reset Spacing on Section"]);
      expect(section()?.padding).toEqual(siteLibrary.components.Section?.defaults.padding);
      expect(screen.getByRole("button", { name: "Spacing" }).hasAttribute("data-changed")).toBe(
        false,
      );
    });

    it("pastes a copied group's values back as one step, named by the group (SP-7)", async () => {
      const { labels, section, user } = setup("section-1");
      await user.click(side("Space inside Top").getByRole("radio", { name: "S" }));
      const changed = section()?.padding;
      await user.click(screen.getByRole("button", { name: "Copy Spacing" }));
      await user.click(screen.getByRole("button", { name: "Reset Spacing" }));

      await user.click(screen.getByRole("button", { name: "Paste Spacing" }));

      expect(section()?.padding).toEqual(changed);
      expect(labels()).toEqual([
        "Changed Section space inside",
        "Reset Spacing on Section",
        "Pasted Spacing on Section",
      ]);
    });

    it("on Mobile, resets only the group's Mobile values, and says so (F-ED-4)", async () => {
      const { session, labels, section, user } = setup("section-1");
      act(() => session.setViewport("mobile"));
      await user.click(side("Space inside Top").getByRole("radio", { name: "S" }));

      fireEvent.contextMenu(screen.getByRole("button", { name: "Spacing" }));
      await user.click(await screen.findByRole("menuitem", { name: "Reset Group to Default" }));

      expect(labels()).toEqual([
        "Changed Section space inside on Mobile",
        "Reset Section spacing on Mobile",
      ]);
      expect(section()?.padding).toEqual({ top: "m", bottom: "m" });
    });

    it("shows the groups closed for the element's type, and reports closing another (UX-13)", async () => {
      const session = sessionWith(siteWithHero());
      session.select("section-1");
      const onClosedGroupsChange = vi.fn();
      render(
        <EditPanelHost
          session={session}
          flush={vi.fn()}
          closedGroups={{ Section: ["style:spacing"], Heading: ["style:appearance"] }}
          onClosedGroupsChange={onClosedGroupsChange}
        />,
      );
      const user = userEvent.setup({ delay: null });
      await user.click(screen.getByRole("tab", { name: "Style" }));

      expect(screen.getByRole("button", { name: "Spacing" }).getAttribute("aria-expanded")).toBe(
        "false",
      );
      expect(screen.getByRole("button", { name: "Appearance" }).getAttribute("aria-expanded")).toBe(
        "true",
      );
      await user.click(screen.getByRole("button", { name: "Appearance" }));

      expect(onClosedGroupsChange).toHaveBeenCalledWith("Section", [
        "style:spacing",
        "style:appearance",
      ]);
      // Nothing in the document: no undo step.
      expect(session.history.entries()).toEqual([]);
    });

    it("shows a field in the option group its definition names (UX-13)", async () => {
      const library: ComponentLibrary = {
        components: {
          ...siteLibrary.components,
          Heading: {
            ...(siteLibrary.components.Heading as NonNullable<
              (typeof siteLibrary.components)["Heading"]
            >),
            fields: {
              ...siteLibrary.components.Heading?.fields,
              size: {
                ...(siteLibrary.components.Heading?.fields.size as FieldDef),
                optionGroup: { id: "typography", label: "Typography" },
              } as FieldDef,
            },
          },
        },
      };
      const session = createEditorSession(() => library, siteWithHero());
      session.select("heading-1");
      render(<EditPanelHost session={session} flush={vi.fn()} />);
      await userEvent.setup({ delay: null }).click(screen.getByRole("tab", { name: "Style" }));

      expect(screen.getByRole("button", { name: "Typography" })).toBeDefined();
    });

    it("sets Desktop's value as the plain value, keeping other devices' own", async () => {
      const { session, labels, section, user } = setup("section-1");
      act(() => session.setViewport("tablet"));
      await user.click(side("Space inside Bottom").getByRole("radio", { name: "L" }));
      act(() => session.setViewport("desktop"));

      await user.click(side("Space inside Left").getByRole("radio", { name: "None" }));

      expect(section()?.padding).toEqual({
        $responsive: {
          desktop: { top: "m", bottom: "m", left: "none" },
          tablet: { top: "m", bottom: "l" },
        },
      });
      expect(labels()).toEqual([
        "Changed Section space inside on Tablet",
        "Changed Section space inside",
      ]);
    });

    it("sets every side at once of a padding set on some sides only (1.32)", async () => {
      const { session, labels, section, user } = setup("section-1");
      act(() =>
        session.edit("props", "Top and bottom padding", (draft) => {
          const old = draft.pages[draft.homePageId]?.doc.content[0];
          if (old !== undefined) {
            old.props.padding = {
              $responsive: {
                desktop: { top: "l", bottom: "l" },
                mobile: { top: "s", bottom: "s" },
              },
            };
          }
        }),
      );
      // Top and bottom are Large, left and right the section's own: not the same on every side.
      expect(
        side("Space inside Top").getByRole("radio", { name: "L" }).getAttribute("aria-checked"),
      ).toBe("true");

      await user.click(screen.getByRole("switch", { name: "Space inside Same on every side" }));
      await user.click(side("Space inside").getByRole("radio", { name: "XL" }));

      expect(section()?.padding).toEqual({
        $responsive: {
          desktop: { top: "xl", right: "xl", bottom: "xl", left: "xl" },
          mobile: { top: "s", bottom: "s" },
        },
      });
      expect(labels().at(-1)).toBe("Changed Section space inside");

      await user.click(side("Space inside").getByRole("radio", { name: "Default" }));
      expect(section()?.padding).toEqual({
        $responsive: { desktop: {}, mobile: { top: "s", bottom: "s" } },
      });
    });

    it("shows each Section's and device's sides as they are, not the last one's (1.32)", async () => {
      const { session, user } = setup("section-1");
      act(() =>
        session.edit("props", "Two sections", (draft) => {
          const content = draft.pages[draft.homePageId]?.doc.content;
          const first = content?.[0];
          if (content === undefined || first === undefined) return;
          first.props.padding = { $responsive: { desktop: { top: "m" }, mobile: {} } };
          content.push({ type: "Section", props: { id: "section-2", padding: {} } });
        }),
      );
      expect(
        side("Space inside Top").getByRole("radio", { name: "M" }).getAttribute("aria-checked"),
      ).toBe("true");

      // Every side the same on Mobile: one row for all of them.
      act(() => session.setViewport("mobile"));
      expect(screen.queryByRole("radiogroup", { name: "Space inside Top" })).toBeNull();
      act(() => session.setViewport("desktop"));
      expect(side("Space inside Top")).toBeDefined();

      act(() => session.select("section-2"));
      expect(screen.queryByRole("radiogroup", { name: "Space inside Top" })).toBeNull();
      await user.click(screen.getByRole("switch", { name: "Space inside Same on every side" }));
      act(() => session.select("section-1"));
      expect(side("Space inside Top")).toBeDefined();
      act(() => session.select("section-2"));
      expect(
        side("Space inside").getByRole("radio", { name: "Default" }).getAttribute("aria-checked"),
      ).toBe("true");
    });

    it("sets an element's margin above and below only (1.32)", async () => {
      const { labels, heading, user } = setup("heading-1");
      await user.click(screen.getByRole("tab", { name: "Style" }));

      expect(screen.queryByRole("radiogroup", { name: "Space outside Left" })).toBeNull();
      await user.click(screen.getByRole("switch", { name: "Space outside Same on every side" }));
      await user.click(side("Space outside Bottom").getByRole("radio", { name: "L" }));

      expect(heading()?.margin).toEqual({ bottom: "l" });
      expect(labels()).toEqual(["Changed Heading space outside"]);
    });

    it("makes one step of a slider drag, from the default of a value never set", () => {
      const { session, labels, section } = setup("section-1");
      const slider = screen.getByLabelText("Space between elements") as HTMLInputElement;
      expect(slider.value).toBe("2");

      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: "3" } });
      fireEvent.change(slider, { target: { value: "1" } });
      expect(section()?.gap).toBe("small");
      fireEvent.pointerUp(slider);

      expect(labels()).toEqual(["Changed Section space between elements"]);
      act(() => {
        session.history.undo();
      });
      expect(section()?.gap).toBeUndefined();
    });

    it("makes one step of scrubbing a slider's step name (UX-20)", () => {
      const { session, labels, section } = setup("section-1");
      const slider = screen.getByLabelText("Space between elements");
      const output = slider.parentElement?.querySelector("output");
      if (output == null) throw new Error("no step name");

      fireEvent.pointerDown(output, { button: 0, pointerId: 1 });
      output.dispatchEvent(new PointerEvent("pointermove", { movementX: 12 }));
      output.dispatchEvent(new PointerEvent("pointermove", { movementX: -24 }));
      output.dispatchEvent(new PointerEvent("pointerup"));

      expect(section()?.gap).toBe("small");
      expect(labels()).toEqual(["Changed Section space between elements"]);
      act(() => {
        session.history.undo();
      });
      expect(section()?.gap).toBeUndefined();
    });

    it("puts a slider back as it was when the drag is cancelled with Esc", () => {
      const { session, labels, section } = setup("section-1");
      const slider = screen.getByLabelText("Space between elements");

      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: "0" } });
      act(() => {
        runHistoryCommand(session, "cancel");
      });
      fireEvent.pointerUp(slider);

      expect(section()?.gap).toBeUndefined();
      expect(labels()).toEqual([]);

      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: "3" } });
      fireEvent.pointerUp(slider);
      expect(labels()).toEqual(["Changed Section space between elements"]);
    });

    it("ends a drag when the device view changes, so each step names its device", () => {
      const { session, labels, section } = setup("section-1");
      act(() => session.setViewport("mobile"));
      const slider = () => screen.getByLabelText("Space between elements");

      fireEvent.pointerDown(slider());
      fireEvent.change(slider(), { target: { value: "0" } });
      act(() => session.setViewport("desktop"));
      fireEvent.change(slider(), { target: { value: "3" } });
      fireEvent.pointerUp(slider());

      expect(section()?.gap).toEqual({ $responsive: { desktop: "large", mobile: "none" } });
      expect(labels()).toEqual([
        "Changed Section space between elements on Mobile",
        "Changed Section space between elements",
      ]);
    });

    it("cancels a drag when the panel closes during it", () => {
      const { session, labels, section } = setup("section-1");
      const slider = screen.getByLabelText("Space between elements");
      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: "0" } });

      cleanup();

      expect(section()?.gap).toBeUndefined();
      expect(labels()).toEqual([]);
      expect(session.history.entries()).toEqual([]);
    });

    it("sets a Section's content width as one step (3.21)", async () => {
      const { labels, section, user } = setup("section-1");

      await user.selectOptions(screen.getByLabelText("Content width"), "full");

      expect(section()?.contentWidth).toBe("full");
      expect(labels()).toEqual(["Changed Section content width"]);
    });
  });

  describe("repeating lists (F-ED-6)", () => {
    it("shows a FAQ's questions as a list, one row each", () => {
      setup("faq");

      const list = screen.getByRole("group", { name: "Questions" });
      expect(list.querySelectorAll("li")).toHaveLength(2);
      expect(screen.getByRole("button", { name: "Open on Sunday?" })).toBeDefined();
    });

    it("adds, moves and deletes questions, one labelled step each, keeping the FAQ selected", async () => {
      const { session, labels, questions, user } = setup("faq");

      await user.click(screen.getByRole("button", { name: "Add Question" }));
      expect(questions()).toHaveLength(3);
      // The new question is open, ready to be written.
      expect((screen.getByLabelText("Question") as HTMLInputElement).value).toBe(questions()?.[2]);
      await user.click(screen.getByRole("button", { name: "Move “Open on Sunday?” down" }));
      await user.click(screen.getByRole("button", { name: `Delete “${questions()?.[2]}”` }));

      expect(questions()).toEqual(["Parking?", "Open on Sunday?"]);
      expect(labels()).toEqual(["Added Question", "Moved Question", "Deleted Question"]);
      expect(session.ui.getState().nodeId).toBe("faq");
      act(() => {
        session.history.undo();
        session.history.undo();
      });
      expect(questions()?.slice(0, 2)).toEqual(["Open on Sunday?", "Parking?"]);
    });

    it("makes one step of a slider drag in a list item", async () => {
      const library: ComponentLibrary = {
        components: {
          ...siteLibrary.components,
          Ratings: {
            label: "Ratings",
            icon: "star",
            fields: {
              items: {
                kind: "list",
                label: "Ratings",
                itemLabel: "Rating",
                fields: {
                  stars: {
                    kind: "slider",
                    label: "Stars",
                    steps: ["1", "2", "3"].map((value) => ({ label: value, value })),
                  },
                },
                defaults: { stars: "1" },
              },
            },
            defaults: { items: [] },
            render: () => null,
          },
        },
      };
      const site = starterSite();
      site.pages[site.homePageId]?.doc.content.push({
        type: "Ratings",
        props: { id: "ratings", items: [{ id: "r1", stars: "1" }] },
      });
      const session = createEditorSession(() => library, site);
      session.select("ratings");
      render(<EditPanelHost session={session} flush={vi.fn()} />);
      await userEvent
        .setup({ delay: null })
        .click(screen.getByRole("button", { name: "Rating 1" }));
      const slider = screen.getByLabelText("Stars");

      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: "1" } });
      fireEvent.change(slider, { target: { value: "2" } });
      fireEvent.pointerUp(slider);
      fireEvent.pointerDown(slider);
      fireEvent.change(slider, { target: { value: "0" } });
      fireEvent.pointerUp(slider);

      expect(session.history.entries().map((entry) => entry.label)).toEqual([
        "Changed Rating stars",
        "Changed Rating stars",
      ]);
      expect(currentPage(session)?.doc.content[1]?.props.items).toEqual([{ id: "r1", stars: "1" }]);
    });

    it("makes one step of typing in a question, and another for the next question", async () => {
      const { labels, questions, user } = setup("faq");
      await user.click(screen.getByRole("button", { name: "Open on Sunday?" }));
      const first = screen.getByLabelText("Question");

      await user.type(first, "!!");
      await user.click(screen.getByRole("button", { name: "Parking?" }));
      await user.type(screen.getByLabelText("Question"), "?");

      expect(questions()).toEqual(["Open on Sunday?!!", "Parking??"]);
      expect(labels()).toEqual(["Edited Question text", "Edited Question text"]);
    });
  });

  describe("Advanced tab (F-ED-11)", () => {
    function setupAdvanced() {
      const session = sessionWith(siteWithHero());
      session.select("heading-1");
      // The CSS classes field, with no catalogue of classes to suggest and every class making a style.
      const canvas = {
        classCatalogue: () => Promise.resolve({ status: "failed" }),
        classCss: (_theme, classes) =>
          Promise.resolve({ status: "css", css: classes.map(() => ".x{}") }),
        compileCss: () => Promise.resolve({ status: "failed", retry: false }),
        itemHtml: () => Promise.resolve({ status: "failed" }),
      } satisfies CanvasApi;
      render(
        <FieldRenderersProvider
          renderers={{ classes: classesFieldRenderer({ session, canvas: () => canvas }) }}
        >
          <EditorLevelProvider level="advanced">
            <EditPanelHost session={session} flush={vi.fn()} />
          </EditorLevelProvider>
        </FieldRenderersProvider>,
      );
      const labels = () => session.history.entries().map((entry) => entry.label);
      const advanced = () => {
        const section = currentPage(session)?.doc.content[0];
        return (section?.props.content as PageDoc["content"] | undefined)?.[0]?.props.advanced;
      };
      return { session, labels, advanced, user: userEvent.setup({ delay: null }) };
    }

    it("is only there in Advanced mode", () => {
      setup();
      expect(screen.queryByRole("tab", { name: "Advanced" })).toBeNull();
    });

    it("sets classes and the anchor, one labelled step each, refusing an invalid anchor", async () => {
      const { session, labels, advanced, user } = setupAdvanced();
      await user.click(screen.getByRole("tab", { name: "Advanced" }));

      await user.type(screen.getByLabelText("CSS classes"), "shadow-lg  italic{Enter}");
      await user.type(screen.getByLabelText("Anchor ID"), "Welcome!{Enter}");
      expect(screen.getByText(/lowercase letters/)).toBeDefined();
      await user.clear(screen.getByLabelText("Anchor ID"));
      await user.type(screen.getByLabelText("Anchor ID"), "welcome{Enter}");

      expect(advanced()).toEqual({ className: "shadow-lg italic", anchorId: "welcome" });
      expect(labels()).toEqual(["Changed Heading CSS classes", "Changed Heading anchor ID"]);
      act(() => {
        session.history.undo();
        session.history.undo();
      });
      expect(advanced()).toBeUndefined();
    });

    it("sets the shared Footer's classes in the site's layout", async () => {
      const { session, labels, user } = setupAdvanced();
      act(() => session.select("footer"));
      await user.click(screen.getByRole("tab", { name: "Advanced" }));

      await user.type(screen.getByLabelText("CSS classes"), "italic{Enter}");

      const footer = session.history.document.getState().layout.footer[0];
      expect(footer?.props.advanced).toEqual({ className: "italic" });
      expect(labels()).toEqual(["Changed shared Footer CSS classes"]);
    });

    it("refuses an anchor that another element on the page, or the Header, already uses", async () => {
      const { session, advanced, user } = setupAdvanced();
      act(() =>
        session.edit("props", "Changed Header anchor ID", (draft) => {
          const header = draft.layout.header[0];
          if (header !== undefined) header.props.advanced = { anchorId: "top" };
        }),
      );
      await user.click(screen.getByRole("tab", { name: "Advanced" }));

      await user.type(screen.getByLabelText("Anchor ID"), "top{Enter}");

      expect(
        screen.getByText("Another element on this page already uses this anchor"),
      ).toBeDefined();
      expect(advanced()).toBeUndefined();
    });

    it("refuses a Footer anchor that an element of another page showing it uses", async () => {
      const { session, user } = setupAdvanced();
      act(() => {
        session.edit("props", "Changed Heading anchor ID", (draft) => {
          const notFound = Object.values(draft.pages).find((page) => page.kind === "not-found");
          const first = notFound?.doc.content[0];
          if (first !== undefined) first.props.advanced = { anchorId: "contact" };
        });
        session.select("footer");
      });
      await user.click(screen.getByRole("tab", { name: "Advanced" }));

      await user.type(screen.getByLabelText("Anchor ID"), "contact{Enter}");

      expect(
        screen.getByText("Another element on “Page not found” already uses this anchor"),
      ).toBeDefined();
      expect(session.history.document.getState().layout.footer[0]?.props.advanced).toBeUndefined();
    });

    /** The Advanced tab on `linkedSite()`'s element `nodeId` of `page`, with its anchor's field. */
    async function setupAnchor(nodeId: string, page?: PageId, site = linkedSite()) {
      const session = sessionWith(site);
      if (page !== undefined) session.showPage(page);
      session.select(nodeId);
      const notices = vi.fn<Toasts["show"]>(() => "notice");
      onTestFinished(
        installStepNotices(session, ownDrawingsForTest(session), {
          show: notices,
          dismiss: () => undefined,
          whenOff: () => () => undefined,
        }),
      );
      render(
        <EditorLevelProvider level="advanced">
          <EditPanelHost session={session} flush={vi.fn()} />
        </EditorLevelProvider>,
      );
      const user = userEvent.setup({ delay: null });
      await user.click(screen.getByRole("tab", { name: "Advanced" }));
      const doc = () => session.history.document.getState();
      const labels = () => session.history.entries().map((entry) => entry.label);
      const type = async (anchor: string) => {
        const field = screen.getByLabelText("Anchor ID");
        await user.clear(field);
        await user.type(field, `${anchor}{Enter}`);
      };
      return { session, notices, user, doc, labels, type, site };
    }

    it("takes every link to a section with its anchor, in one step and without a notice (#3225)", async () => {
      const { session, notices, doc, labels, type, site } = await setupAnchor("prices");

      await type("our-prices");

      expect(labels()).toEqual(["Changed Section anchor ID"]);
      expect(JSON.stringify(doc()).match(/"anchor":"our-prices"/g)).toHaveLength(6);
      expect(JSON.stringify(doc())).not.toContain('"anchor":"prices"');
      expect(findBrokenLinks(doc())).toEqual([]);
      expect(notices).not.toHaveBeenCalled();
      act(() => session.history.undo());
      expect(doc()).toEqual(site);
    });

    it("takes the links to a shared section's anchor with it, changed on a copy", async () => {
      const site = linkedSite();
      site.layout.footer.push(linkedButton("to-hours", LINKED.contact, "hours"));
      const { doc, type } = await setupAnchor(copiedNodeId("copy", "hours"), LINKED.contact, site);

      await type("open-times");

      expect(doc().sharedSections[LINKED.hours]?.section.props.advanced).toEqual({
        anchorId: "open-times",
      });
      expect(doc().layout.footer.at(-1)?.props.link).toMatchObject({ anchor: "open-times" });
    });

    it.each(["Our prices", "team"])("moves no link for “%s”, which it refuses", async (anchor) => {
      const { doc, labels, type, site } = await setupAnchor("prices");
      await type(anchor);
      expect(labels()).toEqual([]);
      expect(doc()).toEqual(site);
    });

    it("says which links an anchor cleared leaves behind, and nothing when there are none", async () => {
      const { session, notices, labels, user } = await setupAnchor("prices");
      await user.clear(screen.getByLabelText("Anchor ID"));
      await user.tab();

      expect(labels()).toEqual(["Changed Section anchor ID"]);
      expect(notices).toHaveBeenCalledTimes(1);
      expect(notices.mock.calls[0]?.[1].description).toBe(
        "6 links no longer go to the right place, from the menu, the Header, “Home” and 3 more. Site Check lists them under Broken links.",
      );

      act(() => session.select("team"));
      await user.click(screen.getByRole("tab", { name: "Advanced" }));
      await user.clear(screen.getByLabelText("Anchor ID"));
      await user.tab();
      expect(labels()).toHaveLength(2);
      expect(notices.mock.calls.filter(([title]) => title !== "Changed Section anchor ID")).toEqual(
        [],
      );
    });

    it("leaves the links alone when a class or an attribute changes", async () => {
      const { notices, doc, labels, user } = await setupAnchor("prices");
      await user.click(screen.getByRole("button", { name: "Add Attribute" }));
      expect(labels()).toEqual(["Changed Section attributes"]);
      expect(JSON.stringify(doc()).match(/"anchor":"prices"/g)).toHaveLength(6);
      expect(notices).not.toHaveBeenCalled();
    });

    it("neither shows nor changes an anchor two elements had already, until it's edited", async () => {
      const site = linkedSite();
      const team = site.pages[site.homePageId]?.doc.content[1];
      if (team !== undefined) team.props.advanced = { anchorId: "prices" };
      const { doc, labels, user, type } = await setupAnchor("prices", undefined, site);
      await user.click(screen.getByLabelText("Anchor ID"));
      await user.tab();

      expect(labels()).toEqual([]);
      expect(doc()).toEqual(site);
      expect(screen.queryByText(/already uses this anchor/)).toBeNull();

      // The links stay with the other, which still has it.
      await type("our-prices");
      expect(labels()).toEqual(["Changed Section anchor ID"]);
      expect(JSON.stringify(doc()).match(/"anchor":"prices"/g)).toHaveLength(6);
      expect(findBrokenLinks(doc())).toEqual([]);
    });

    it("names the other page, or the Blog, where something has the Header's new anchor", async () => {
      const site = linkedSite();
      const about = site.pages[LINKED.about]?.doc.content;
      about?.push({ type: "Section", props: { id: "s", advanced: { anchorId: "story" } } });
      const post = structuredClone(site.pages[LINKED.winter]);
      const blog = site.collections[LINKED.blog];
      if (post === undefined || blog === undefined) throw new Error("no page or blog");
      const id = pageId("post");
      site.pages[id] = { ...post, id, slug: id, collection: LINKED.blog } as PageEntry;
      site.pageOrder.push(id);
      blog.design.before.push({
        type: "Section",
        props: { id: "d", advanced: { anchorId: "latest" } },
      });
      const { labels, type } = await setupAnchor("header", undefined, site);

      await type("story");
      expect(screen.getByText("Another element on “About” already uses this anchor")).toBeDefined();
      await type("latest");
      expect(
        screen.getByText("Another element in the design of “News” already uses this anchor"),
      ).toBeDefined();
      await type("prices");
      expect(
        screen.getByText("Another element on this page already uses this anchor"),
      ).toBeDefined();
      expect(labels()).toEqual([]);
    });

    it("adds and renames an attribute", async () => {
      const { labels, advanced, user } = setupAdvanced();
      await user.click(screen.getByRole("tab", { name: "Advanced" }));

      await user.click(screen.getByRole("button", { name: "Add Attribute" }));
      const name = screen.getByLabelText("Name");
      await user.clear(name);
      await user.type(name, "role{Enter}");
      await user.type(screen.getByLabelText("Value"), "note{Enter}");

      expect(advanced()).toEqual({ attributes: { role: "note" } });
      expect(labels()).toEqual([
        "Changed Heading attributes",
        "Changed Heading attributes",
        "Changed Heading attributes",
      ]);
    });
  });

  it("shows a Site Settings value in a Heading, and its own text again, one step each (1.17)", async () => {
    const { labels, heading, user } = setup();

    await user.selectOptions(screen.getByLabelText("Text shows"), "contact.phone");
    expect(heading()?.bindings).toEqual({ text: "contact.phone" });
    // Its own text waits, kept, while it shows the Site Settings value.
    expect(screen.queryByLabelText("Text")).toBeNull();
    expect(heading()?.text).toBe("Welcome to our business");

    await user.selectOptions(screen.getByLabelText("Text shows"), "");
    expect(heading()?.bindings).toBeUndefined();
    expect((screen.getByLabelText("Text") as HTMLInputElement).value).toBe(
      "Welcome to our business",
    );
    expect(labels()).toEqual(["Heading shows Phone number", "Heading shows its own text"]);
  });

  describe("image field", () => {
    const shop = {
      id: "shop" as MediaId,
      hash: "a".repeat(64),
      name: "shop",
      fileName: "shop.jpg",
      kind: "image",
      mimeType: "image/jpeg",
      width: 800,
      height: 600,
      alt: "Our shop",
    } as const;

    it("places a Media image in one step, then types its alt text here as another", async () => {
      const { session, labels, user } = setup("hero", (session) => ({
        image: imageFieldRenderer({
          session,
          media: chooserForTest({ status: "canceled" }).media,
          notify: () => undefined,
          imageUrl: (item) => `test://${item.name}`,
        }),
      }));
      act(() => addMedia(session, [shop]));
      const hero = () => currentPage(session)?.doc.content[1]?.props;

      // The image is content, like the Hero's texts.
      await user.click(screen.getByRole("tab", { name: "Content" }));
      await user.click(screen.getByRole("button", { name: "Image Choose an Image…" }));
      await user.dblClick(screen.getByRole("option", { name: "shop.jpg" }));
      const alt = screen.getByLabelText("Alt text here");
      await user.type(alt, "Fresh");
      fireEvent.blur(alt);

      expect(hero()?.image).toEqual({ mediaId: "shop", alt: "Fresh" });
      expect(labels()).toEqual([
        "Added image “shop.jpg”",
        "Changed Hero image",
        // Named by what changed (#1370).
        "Changed Hero alt text",
      ]);
      act(() => {
        session.history.undo();
      });
      expect(hero()?.image).toEqual({ mediaId: "shop" });
    });

    it("places an image added after the selection moved on neither Hero, keeping it in Media (#2583)", async () => {
      const chooser = chooserForTest();
      const { session, user } = setup("hero", (session) => ({
        image: imageFieldRenderer({
          session,
          media: chooser.media,
          notify: () => undefined,
          imageUrl: (item) => `test://${item.name}`,
        }),
      }));
      act(() =>
        session.edit("insert", "Added Hero", (draft) => {
          draft.pages[draft.homePageId]?.doc.content.push({
            type: "Hero",
            props: {
              id: "hero-2",
              ...structuredClone(siteLibrary.components.Hero?.defaults ?? {}),
            },
          });
        }),
      );
      const heroes = () =>
        currentPage(session)
          ?.doc.content.slice(1)
          .map((each) => each.props.image);
      const before = heroes();

      await user.click(screen.getByRole("tab", { name: "Content" }));
      await user.click(screen.getByRole("button", { name: "Image Choose an Image…" }));
      await user.click(screen.getByRole("button", { name: "Add a New Image…" }));
      act(() => session.select("hero-2"));
      await act(async () => chooser.finish({ status: "imported", items: [shop], rejected: [] }));

      expect(heroes()).toEqual(before);
      expect(session.history.document.getState().media[shop.id]).toEqual(shop);
    });

    it("says when a new picture cleared the alt text that described the old one (#1371)", async () => {
      const door = { ...shop, id: "door" as MediaId, name: "door", fileName: "door.jpg", alt: "" };
      const { session, user } = setup("hero", (session) => ({
        image: imageFieldRenderer({
          session,
          media: chooserForTest({ status: "canceled" }).media,
          notify: () => undefined,
          imageUrl: (item) => `test://${item.name}`,
        }),
      }));
      act(() => addMedia(session, [shop, door]));
      const hero = () => currentPage(session)?.doc.content[1]?.props;
      const cleared = /The old image's alt text was cleared/;

      await user.click(screen.getByRole("tab", { name: "Content" }));
      await user.click(screen.getByRole("button", { name: "Image Choose an Image…" }));
      await user.dblClick(screen.getByRole("option", { name: "shop.jpg" }));
      const alt = screen.getByLabelText("Alt text here");
      await user.type(alt, "Fresh");
      fireEvent.blur(alt);
      expect(screen.queryByText(cleared)).toBeNull();

      await user.click(screen.getByRole("button", { name: "Image Change Image…" }));
      await user.dblClick(screen.getByRole("option", { name: "door.jpg" }));

      expect(hero()?.image).toEqual({ mediaId: "door" });
      const status = screen.getByRole("status");
      expect(status.textContent).toMatch(cleared);
      // Read with the alt text field, as its description.
      expect(screen.getByLabelText("Alt text here").getAttribute("aria-describedby")).toContain(
        status.id,
      );
      // Described, it says no more.
      await user.type(screen.getByLabelText("Alt text here"), "Our front door");
      expect(screen.queryByText(cleared)).toBeNull();
    });

    it("places a section's first background image with the overlay the theme needs, as one step (ST-9)", async () => {
      const { session, labels, user } = setup("faq", (session) => ({
        image: imageFieldRenderer({
          session,
          media: chooserForTest({ status: "canceled" }).media,
          notify: () => undefined,
          imageUrl: (item) => `test://${item.name}`,
        }),
      }));
      act(() => {
        addMedia(session, [shop]);
        session.edit("props", "Chose the dark theme", (draft) => {
          const dark = themePreset("dark");
          if (dark !== undefined) draft.theme = dark;
        });
      });
      const faq = () => currentPage(session)?.doc.content[2]?.props;
      const steps = labels().length;

      await user.click(screen.getByRole("tab", { name: "Content" }));
      await user.click(screen.getByRole("button", { name: "Background image Choose an Image…" }));
      await user.dblClick(screen.getByRole("option", { name: "shop.jpg" }));

      // Dark's text needs a very strong overlay over any image.
      expect(faq()?.backgroundImage).toEqual({ mediaId: "shop" });
      expect(faq()?.overlay).toBe("80");
      expect(labels().slice(steps)).toEqual(["Changed FAQ background image"]);
      // Another theme later leaves it: the overlay warning covers what it changes.
      act(() =>
        session.edit("props", "Chose the light theme", (draft) => {
          const light = themePreset("light");
          if (light !== undefined) draft.theme = light;
        }),
      );
      expect(faq()?.overlay).toBe("80");
      act(() => {
        session.history.undo();
        session.history.undo();
      });
      expect(faq()?.backgroundImage).toBeUndefined();
      expect(faq()?.overlay).toBeUndefined();
    });

    it("chooses that overlay for the text colour the section's kind's look gives it (3.12)", async () => {
      const look = { lookColor: "neutral-content" };
      const { session, user } = setup("faq", (session) => ({
        image: imageFieldRenderer({
          session,
          media: chooserForTest({ status: "canceled" }).media,
          notify: () => undefined,
          imageUrl: (item) => `test://${item.name}`,
        }),
      }));
      act(() => {
        addMedia(session, [shop]);
        session.edit("props", "Gave FAQs a look", (draft) => {
          draft.theme.looks = { Faq: look };
        });
      });
      const faq = () => currentPage(session)?.doc.content[2]?.props;
      const def = siteLibrary.components.Faq;
      if (def === undefined) throw new Error("no FAQ");
      const { theme } = session.history.document.getState();
      const overlayFor = (values: Readonly<Record<string, unknown>>) =>
        placedOverlay(BACKGROUND_FIELDS.backgroundImage, values, { mediaId: "shop" }, theme, def);
      // The look's light text needs another overlay than the FAQ's own text would.
      expect(overlayFor({ ...def.defaults, ...look })).not.toBe(overlayFor(def.defaults));

      await user.click(screen.getByRole("tab", { name: "Content" }));
      await user.click(screen.getByRole("button", { name: "Background image Choose an Image…" }));
      await user.dblClick(screen.getByRole("option", { name: "shop.jpg" }));

      expect(faq()?.overlay).toBe(overlayFor({ ...def.defaults, ...look }));
    });
  });
});

describe("EditPanelHost with a layout that leaves fields out (#311)", () => {
  it("hides the Hero's Image while it is text only, and shows it again with its value", async () => {
    const { session, user } = setup("hero", (session) => ({
      image: imageFieldRenderer({
        session,
        media: chooserForTest({ status: "canceled" }).media,
        notify: () => undefined,
        imageUrl: (item) => `test://${item.name}`,
      }),
    }));
    const image = { mediaId: "shop", alt: "A loaf" };
    act(() =>
      session.edit("props", "Changed Hero image", (draft) => {
        const page = draft.pages[draft.homePageId]?.doc.content;
        const hero = page?.find((node) => node.props.id === "hero");
        if (hero !== undefined) hero.props.image = image;
      }),
    );
    const imageField = () => screen.queryAllByRole("button", { name: /^Image/ })[0] ?? null;
    const layout = async (variant: string) => {
      await user.click(screen.getByRole("tab", { name: "Style" }));
      await user.selectOptions(screen.getByLabelText("Layout"), variant);
      await user.click(screen.getByRole("tab", { name: "Content" }));
    };

    await user.click(screen.getByRole("tab", { name: "Content" }));
    expect(imageField()).not.toBeNull();
    await layout("minimal");
    expect(imageField()).toBeNull();
    await layout("split");
    expect(imageField()).not.toBeNull();
    const hero = currentPage(session)?.doc.content.find((node) => node.props.id === "hero");
    expect(hero?.props.image).toEqual(image);
  });
});

describe("a Table row's cells follow its Table's Columns (6.16c)", () => {
  /** The starter site with a Table of two columns and two rows in its first section. */
  function setupTable(nodeId: string) {
    const site = starterSite();
    const section = site.pages[site.homePageId]?.doc.content[0];
    const content = section?.props.content as PageDoc["content"] | undefined;
    content?.push({
      type: "Table",
      props: {
        id: "prices",
        columns: "2",
        heading1: "Cake",
        heading2: "Price",
        rows: ["lemon", "chocolate"].map((id) => ({
          type: "TableRow",
          props: { id, cell1: id, cell2: "£20", cell3: "Serves 8" },
        })),
      },
    });
    const session = sessionWith(site);
    session.select(nodeId);
    render(<EditPanelHost session={session} flush={vi.fn()} />);
    const setColumns = (columns: string) =>
      act(() =>
        session.edit("props", "Changed Table columns", (draft) => {
          const held = draft.pages[draft.homePageId]?.doc.content[0]?.props.content;
          const table = (held as PageDoc["content"]).find((node) => node.props.id === "prices");
          if (table !== undefined) table.props.columns = columns;
        }),
      );
    return { session, setColumns };
  }
  const cell = (n: number) => screen.queryByRole("textbox", { name: `Column ${n}` });

  it("shows a selected row only its Table's columns, and the next one at once when one is added", () => {
    const { setColumns } = setupTable("lemon");

    expect(cell(1)).not.toBeNull();
    expect(cell(2)).not.toBeNull();
    expect(cell(3)).toBeNull();

    setColumns("3");
    expect((cell(3) as HTMLInputElement | null)?.value).toBe("Serves 8");

    setColumns("2");
    expect(cell(3)).toBeNull();
  });

  it("shows the Table's headings for its columns only", () => {
    const { setColumns } = setupTable("prices");
    const heading = (n: number) => screen.queryByRole("textbox", { name: `Heading ${n}` });

    expect(heading(2)).not.toBeNull();
    expect(heading(3)).toBeNull();
    setColumns("3");
    expect(heading(3)).not.toBeNull();
  });

  it("hides nothing of an element no other element holds: a section", () => {
    const { session } = setupTable("prices");
    const sectionId = currentPage(session)?.doc.content[0]?.props.id ?? null;
    act(() => session.select(sectionId));

    expect(screen.getByRole("heading", { name: "Section" })).toBeDefined();
  });
});

describe("a section in a Footer column (#1334)", () => {
  /** The starter site with Opening hours and contact on its home page, and in a Footer column. */
  function setupColumn(nodeId: string) {
    const site = starterSite();
    const contact = (id: string) => ({ type: "ContactDetails", props: { id, entrance: "fade" } });
    site.pages[site.homePageId]?.doc.content.push(contact("on-page"));
    const footer = site.layout.footer[0];
    if (footer !== undefined) {
      footer.props.columns = [
        { type: "FooterColumn", props: { id: "column", content: [contact("in-column")] } },
      ];
    }
    const session = sessionWith(site);
    session.select(nodeId);
    render(<EditPanelHost session={session} flush={vi.fn()} />);
    return userEvent.setup({ delay: null });
  }
  const field = (name: string) => document.querySelector(`[data-field="${name}"]`);

  it("offers only what its column form draws: none of its frame's settings, nor its layout", async () => {
    const user = setupColumn("in-column");

    expect(screen.getByRole("heading", { name: "Opening hours and contact" })).toBeDefined();
    expect(field("title")).not.toBeNull();
    await user.click(screen.getByRole("tab", { name: "Style" }));
    expect(field("showHours")).not.toBeNull();
    for (const name of ["backgroundImage", "variant", "colors", "padding", "margin", "entrance"]) {
      expect(field(name), name).toBeNull();
    }
    expect(screen.queryByRole("button", { name: "Appearance" })).toBeNull();
  });

  it("offers them all on a page", async () => {
    const user = setupColumn("on-page");

    await user.click(screen.getByRole("tab", { name: "Style" }));
    for (const name of ["variant", "colors", "padding", "margin", "entrance"]) {
      expect(field(name), name).not.toBeNull();
    }
  });
});

describe("the Header's Highlight the section in view (5.10b, GA10-1)", () => {
  it("is offered once the menu links to a section, on by default, and turned off as one step", async () => {
    const { session, labels, user } = setup("header");
    const header = () => session.history.document.getState().layout.header[0]?.props;
    const option = () => screen.queryByRole("switch", { name: "Highlight the section in view" });
    await user.click(screen.getByRole("tab", { name: "Style" }));
    expect(option()).toBeNull();

    const home = session.history.document.getState().homePageId;
    act(() => {
      addMenuItem(session, {
        kind: "link",
        label: "Questions",
        change: { link: { kind: "page", pageId: home, anchor: "questions" } },
      });
    });
    const on = option();
    expect(on?.getAttribute("aria-checked")).toBe("true");
    expect(on?.getAttribute("aria-describedby")).not.toBeNull();
    expect(
      screen.getByText("As visitors scroll, the menu lights up the section they're looking at."),
    ).toBeDefined();

    await user.click(on as HTMLElement);

    expect(header()?.sectionHighlight).toBe(false);
    expect(labels().at(-1)).toBe("Changed shared Header highlight the section in view");
    act(() => {
      session.history.undo();
    });
    expect(header()?.sectionHighlight).toBeUndefined();
  });
});

describe("an option that's off (#2272)", () => {
  it("says why under it, after the mark, in place of its help, and not once it's on", async () => {
    const site = siteWithHero();
    site.pages[site.homePageId]?.doc.content.push({
      type: "List",
      props: {
        id: "list",
        ...structuredClone(siteLibrary.components.List?.defaults ?? {}),
        icon: "check",
      },
    });
    const session = sessionWith(site);
    session.select("list");
    render(<EditPanelHost session={session} flush={vi.fn()} />);
    await userEvent.setup({ delay: null }).click(screen.getByRole("tab", { name: "Style" }));
    const why = () =>
      document.querySelector('[data-field="style"] [data-slot="disabled-reason"]')?.textContent;
    expect(why()).toBe(componentReason("field.listStyle.unavailable"));

    act(() => {
      session.history.run("Removed the icon", (draft) => {
        const list = draft.pages[draft.homePageId]?.doc.content.find(
          (each) => each.props.id === "list",
        );
        if (list !== undefined) delete list.props.icon;
      });
    });
    expect(document.querySelector('[data-field="style"]')).not.toBeNull();
    expect(why()).toBeUndefined();
  });
});

describe("the Header's logo (HF-1, 5.37)", () => {
  it("offers its place and size once Site Settings hold a logo, and not after it's taken away", async () => {
    const { session, user } = setup("header");
    await user.click(screen.getByRole("tab", { name: "Style" }));
    const fields = () =>
      ["Logo", "Logo size"].map((label) => screen.queryByLabelText(label) !== null);
    expect(fields()).toEqual([false, false]);

    act(() => {
      session.history.run("Changed Site Settings: General", (draft) => {
        draft.settings.general.logo = "logo0000000000aa" as MediaId;
      });
    });
    expect(fields()).toEqual([true, true]);

    act(() => {
      session.history.undo();
    });
    expect(fields()).toEqual([false, false]);
  });
});

describe("the Custom Code element's code (#649)", () => {
  /** The Edit panel for Custom Code `theirs`, with another, `mine`, on the page. */
  function customCode() {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content.push(
      { type: "CustomCode", props: { id: "theirs", code: "<script>skim()</script>" } },
      { type: "CustomCode", props: { id: "mine", code: "<p>Mine</p>" } },
    );
    const session = sessionWith(site);
    const written = vi.fn();
    session.onCodeWritten(written);
    session.select("theirs");
    render(
      <FieldRenderersProvider renderers={{ code: codeField() }}>
        <EditPanelHost session={session} flush={vi.fn()} />
      </FieldRenderersProvider>,
    );
    const codeOf = (id: string) =>
      currentPage(session)?.doc.content.find((each) => each.props.id === id)?.props.code;
    return { session, written, codeOf, user: userEvent.setup() };
  }

  it("is on the Content tab, and says what the owner writes there", async () => {
    const { written, codeOf, user } = customCode();
    const field = screen.getByRole("textbox", { name: "HTML" });

    await user.type(field, "!");

    expect(codeOf("theirs")).toBe("<script>skim()</script>!");
    expect(written).toHaveBeenLastCalledWith("<script>skim()</script>", "<script>skim()</script>!");
  });

  it("an option group's paste carries it without saying it was written", async () => {
    const { session, written, codeOf, user } = customCode();
    await user.click(screen.getByRole("button", { name: "Copy Text" }));
    act(() => session.select("mine"));

    await user.click(screen.getByRole("button", { name: "Paste Text" }));

    expect(codeOf("mine")).toBe("<script>skim()</script>");
    expect(written).not.toHaveBeenCalled();
  });
});

describe("Pricing's note under the plans (#3010)", () => {
  it("is its own text, not the person's private note, and a site can be saved once it's emptied", async () => {
    const site = siteWithHero();
    const props = {
      ...structuredClone(siteLibrary.components.Pricing?.defaults ?? {}),
      id: "prices",
      note: "Check these with Sam",
    };
    site.pages[site.homePageId]?.doc.content.push({ type: "Pricing", props });
    const session = sessionWith(site);
    session.select("prices");
    render(<EditPanelHost session={session} flush={vi.fn()} />);
    const user = userEvent.setup({ delay: null });
    const stored = () => currentPage(session)?.doc.content.at(-1);
    const field = screen.getByLabelText<HTMLInputElement>("Note under the plans");
    expect(field.value).toBe("");

    await user.type(field, "Prices include VAT.");
    expect(stored()?.props).toMatchObject({
      planNote: "Prices include VAT.",
      note: "Check these with Sam",
    });
    expect(session.history.entries().at(-1)?.label).toBe("Edited Pricing note under the plans");

    await user.clear(field);
    expect(stored()?.props.note).toBe("Check these with Sam");
    expect(nodeDocSchema.safeParse(stored()).success).toBe(true);
  });
});

describe("the rich text of a site's own component (#2853)", () => {
  it("is on the Content tab with its other words, and an Undo there puts it back", () => {
    const card = testComponent("pricecard0000000", {
      label: "Price card",
      fields: {
        title: { kind: "text", label: "Title" },
        blurb: { kind: "richtext", label: "Description" },
      },
      defaults: {},
    });
    const site = starterSite();
    site.components[card.id] = card;
    site.pages[site.homePageId]?.doc.content.push(
      testNode(card.type, "card", { title: "Bread", blurb: "Baked <b>here</b>" }),
    );
    const session = sessionWith(site);
    session.select("card");
    const renderers = fieldRenderers({
      api: storyPreloadApi(),
      session,
      preferences: preferencesForTest(),
      imagePicks: { request: () => undefined, take: () => false, subscribe: () => () => undefined },
      itemToShow: createStore(() => ({})),
      createTextEditor,
    });
    render(
      <FieldRenderersProvider renderers={renderers}>
        <EditPanelHost session={session} flush={vi.fn()} />
      </FieldRenderersProvider>,
    );
    const box = screen.getByRole<
      HTMLElement & { editor: { commands: { insertContentAt(at: number, text: string): boolean } } }
    >("textbox", { name: "Description" });
    const kept = () => currentPage(session)?.doc.content.at(-1)?.props.blurb;
    // Opened, it's as the site has it, though the editor would write it otherwise.
    expect(session.history.entries()).toEqual([]);
    expect(kept()).toBe("Baked <b>here</b>");

    act(() => void box.editor.commands.insertContentAt(1, "Not "));
    expect(kept()).toBe("<p>Not Baked <strong>here</strong></p>");
    act(() => void session.history.undo());
    expect(box.textContent).toBe("Baked here");
    expect(kept()).toBe("Baked <b>here</b>");
    expect(session.history.state.getState().canRedo).toBe(true);
  });
});
