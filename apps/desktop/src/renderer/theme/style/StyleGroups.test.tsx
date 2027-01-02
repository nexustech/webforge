// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hasBuiltInRenderer } from "@webforge/editor-ui";
import type { NodeDoc, SiteDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it } from "vitest";
import { starterSite } from "../../../shared/starter-site.js";
import { lookFieldsOf } from "../../clipboard/index.js";
import { EditPanelHost } from "../../editor/editing/EditPanelHost.js";
import { fieldsFor } from "../../editor/editing/edit-panel-fields.js";
import { fieldTarget } from "../../editor/field-target.js";
import { FIELD_KINDS } from "../../fields/index.js";
import { sessionWith } from "../../testing/fixtures.js";
import { dialogRenderers, StyleGroups } from "./StyleGroups.js";
import { STYLE_DIALOG_GROUPS } from "./style-groups.js";

afterEach(cleanup);

/** A page with a Button and a Hero, the one `selected` selected. */
function setUp(selected: "button" | "hero", props: Readonly<Record<string, unknown>> = {}) {
  const site: SiteDoc = starterSite();
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const button: NodeDoc = { type: "Button", props: { id: "button", label: "Book", link: "" } };
  home.doc.content = [
    { type: "Hero", props: { id: "hero", title: "Rosa's", text: "Fresh bread" } },
    { type: "Section", props: { id: "s", content: [button] } },
  ];
  const session = sessionWith(site);
  const node = (id: string) => {
    const content = session.history.document.getState().pages[site.homePageId]?.doc.content ?? [];
    return id === "hero"
      ? content[0]
      : (content[1]?.props.content as NodeDoc[] | undefined)?.find((each) => each.props.id === id);
  };
  if (Object.keys(props).length > 0) {
    session.edit("props", "Set up", (draft) => {
      const page = draft.pages[site.homePageId];
      const target =
        selected === "hero"
          ? page?.doc.content[0]
          : (page?.doc.content[1]?.props.content as NodeDoc[] | undefined)?.[0];
      if (target !== undefined) Object.assign(target.props, props);
    });
  }
  session.select(selected);
  return { session, node, user: userEvent.setup({ delay: null }) };
}

/** The option groups' headings, in the order shown. */
const groups = () =>
  screen
    .getAllByRole("button")
    .map((each) => each.textContent ?? "")
    .filter((name) =>
      [
        "Appearance",
        "Background",
        "Border",
        "Corners",
        "Shadow",
        "Title",
        "Spacing",
        "When hovered",
      ].includes(name),
    );

describe("StyleGroups (3.13b, CT-2)", () => {
  it("says, in the dialog, that the gradient is set under Background, not to open the dialog", () => {
    const { session } = setUp("button", {
      lookGradientDirection: "toBottom",
      lookGradientFrom: "primary",
      lookGradientTo: "accent",
    });
    render(<StyleGroups session={session} />);

    const chip = document.querySelector('[data-field="lookBackground"] [data-source]');
    expect(chip?.textContent).toBe("Gradient (set under Background)");
    expect(chip?.tagName).not.toBe("BUTTON");
  });

  it("marks the Colour only on the devices the gradient is set for", async () => {
    const { session, user } = setUp("button", {
      lookGradientDirection: { $responsive: { desktop: "default", mobile: "toBottom" } },
      lookGradientFrom: "primary",
      lookGradientTo: "accent",
    });
    render(<EditPanelHost session={session} flush={() => undefined} />);
    await user.click(screen.getByRole("tab", { name: "Style" }));

    // Desktop is shown: no gradient there, so the Colour has no gradient chip.
    const chip = () =>
      document.querySelector('[data-field="lookBackground"] [data-source]')?.textContent ?? "";
    expect(chip()).not.toContain("Gradient");
    // Mobile, where it's set: the chip.
    act(() => session.setViewport("mobile"));
    expect(chip()).toBe("Gradient (Style this Button…)");
  });

  it("shows an element's Appearance, then the deeper groups in order, with what each holds", () => {
    const { session } = setUp("button");
    render(<StyleGroups session={session} />);

    expect(groups()).toEqual([
      "Appearance",
      "Background",
      "Border",
      "Corners",
      "Shadow",
      "Spacing",
      "When hovered",
    ]);
    // The gradient in Background; the element's padding and its own margin in Spacing; 2.28's
    // hover row in When hovered, with the colour.
    for (const label of ["Gradient", "Top border", "Top left corner", "Inner shadow"]) {
      expect(screen.getByLabelText(label), label).toBeTruthy();
    }
    expect(document.querySelector('[data-field="lookPadding"]')).not.toBeNull();
    expect(document.querySelector('[data-field="margin"]')).not.toBeNull();
    expect(document.querySelector('[data-field="hover"]')).not.toBeNull();
    expect(document.querySelector('[data-field="lookHoverColor"]')).not.toBeNull();
  });

  it("gives a titled section its Title group, and its spacing its group", () => {
    const { session } = setUp("hero");
    render(<StyleGroups session={session} />);

    expect(groups()).toContain("Title");
    expect(screen.getByLabelText("Subtitle size")).toBeTruthy();
    expect(document.querySelector('[data-field="padding"]')).not.toBeNull();
  });

  it("lists no field it can't draw, for any component with a look (#2747)", () => {
    const own = dialogRenderers(sessionWith());
    const seen = new Set<string>();
    const undrawn = Object.entries(siteLibrary.components)
      .filter(([, component]) => lookFieldsOf(component).length > 0)
      .flatMap(([type, component]) =>
        Object.entries(component.fields).flatMap(([name, field]) => {
          if (STYLE_DIALOG_GROUPS.of(name, field) === undefined) return [];
          seen.add(field.kind);
          const editing = FIELD_KINDS[field.kind];
          const drawn =
            "editPanel" in editing &&
            (hasBuiltInRenderer(editing.editPanel) || own[editing.editPanel] !== undefined);
          return drawn ? [] : [`${type}: ${name} (${field.kind})`];
        }),
      );

    expect(undrawn).toEqual([]);
    expect([...seen]).toEqual(expect.arrayContaining(["box", "color"]));
  });

  it("puts a background image's overlay in Background, and leaves the image to the Content tab (#2747)", () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      { type: "Faq", props: { id: "faq", backgroundImage: { mediaId: "shop" }, overlay: "50" } },
    ];
    const session = sessionWith(site);
    session.select("faq");
    render(<StyleGroups session={session} />);

    const background = screen
      .getByRole("button", { name: "Background" })
      .closest("[data-field-group]");
    for (const name of ["overlay", "overlayColor"]) {
      expect(background?.querySelector(`[data-field="${name}"]`), name).toBeInstanceOf(Element);
    }
    expect(document.querySelector('[data-field="backgroundImage"]')).toBeNull();
  });

  it("sets a deeper value as one labelled step, which the item draws", async () => {
    const { session, node, user } = setUp("button");
    render(<StyleGroups session={session} />);

    await user.selectOptions(screen.getByLabelText("Bottom border"), "thick");

    expect(node("button")?.props.lookBorderBottom).toBe("thick");
    expect(session.history.entries().at(-1)?.label).toBe("Changed Button bottom border");
  });

  it("shows a gradient on the Style tab's Colour, as one chip, in place of where it comes from (CT-4)", async () => {
    const { session, user } = setUp("button", {
      lookGradientDirection: "toBottom",
      lookGradientFrom: "primary",
      lookGradientTo: "accent",
    });
    render(<EditPanelHost session={session} flush={() => undefined} />);
    await user.click(screen.getByRole("tab", { name: "Style" }));

    expect(document.querySelector('[data-field="lookBackground"] [data-source]')?.textContent).toBe(
      "Gradient (Style this Button…)",
    );
  });
});

describe("a section's subtitle settings (#2947)", () => {
  /** The subtitle settings the Style tab and *Style this…* offer for a section of `type`. */
  const offered = (type: string, props: Readonly<Record<string, unknown>>, advanced: boolean) => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [{ type, props: { id: "it", ...props } }];
    const target = fieldTarget(site, siteLibrary, site.homePageId, "it");
    if (target === undefined) throw new Error("no target");
    const options = { library: siteLibrary, theme: site.theme, breakpoint: "desktop" as const };
    return [undefined, STYLE_DIALOG_GROUPS].flatMap((dialogGroups) =>
      fieldsFor(target, {
        ...options,
        advanced,
        anchorProblem: () => undefined,
        appearanceOnly: dialogGroups !== undefined,
        dialogGroups,
      })
        .map((field) => field.name)
        .filter((name) => name.startsWith("lookSubtitle")),
    );
  };

  it("are offered, all five, only while the section draws a subtitle, in Simple and Advanced", () => {
    for (const advanced of [false, true]) {
      for (const type of ["Logos", "LatestPosts", "Testimonials"]) {
        // One it has stored already isn't offered either: it does nothing.
        expect(offered(type, { lookSubtitleSize: "h5" }, advanced), type).toEqual([]);
      }
      expect(offered("Testimonials", { showText: true }, advanced)).toHaveLength(5);
      expect(offered("Features", {}, advanced)).toHaveLength(5);
    }
  });
});
