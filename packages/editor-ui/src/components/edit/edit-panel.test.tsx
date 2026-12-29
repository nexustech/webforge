import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { reason, t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { descriptionsOf, focusByKey, shownReasonsIn } from "../../testing.js";
import { QUIET_CONTROL_CLASSES } from "../ui/row-actions.js";
import { EditPanel, hasBuiltInRenderer } from "./edit-panel.js";
import type { EditPanelField } from "./edit-panel-types.js";
import { EditorLevelProvider } from "./editor-level.js";
import { FieldRenderersProvider } from "./field-context.js";
import { resetReason } from "./field-row.js";
import type { FieldAvailability, FieldRendererProps } from "./field-spec.js";
import { ListField } from "./list-field.js";

afterEach(cleanup);

const fields: EditPanelField[] = [
  { name: "text", kind: "text", label: "Text", group: "content", value: "Welcome" },
  {
    name: "size",
    kind: "select",
    label: "Size",
    group: "style",
    value: "large",
    options: [
      { label: "Large", value: "large" },
      { label: "Small", value: "small" },
    ],
  },
];

function setup(extra: EditPanelField[] = []) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  render(
    <EditPanel
      kind="Heading"
      heading="Heading"
      fields={[...fields, ...extra]}
      onChange={onChange}
      onCommit={onCommit}
    />,
  );
  return { onChange, onCommit, user: userEvent.setup() };
}

describe("EditPanel", () => {
  it("asks for a selection when nothing is selected", () => {
    render(<EditPanel kind="item" fields={[]} onChange={vi.fn()} onCommit={vi.fn()} />);

    expect(screen.getByText(t("editPanel.empty"))).toBeDefined();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("draws a help link beside the element's name, outside its heading (5.4b)", () => {
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        headingAside={<button type="button">Help: The Edit panel</button>}
        fields={fields}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "Heading" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Help: The Edit panel" })).toBeDefined();
  });
  it("marks a setting set here, and its group, but not changed content (#1517)", () => {
    const select = (name: string, label: string, extra: Partial<EditPanelField>) =>
      ({
        name,
        kind: "select",
        label,
        group: "content",
        value: "a",
        options: [{ label: "A", value: "a" }],
        ...extra,
      }) as EditPanelField;
    render(
      <EditPanel
        kind="Look for every Button"
        heading="Look for every Button"
        single
        fields={[
          // Set here, with the words that say so: marked.
          select("corners", "Corners", { changed: true, source: { text: "Set here" } }),
          // The theme's: not marked.
          select("shadow", "Shadow", { source: { text: "Same as theme (Shadow: Small)" } }),
          // Changed, but with no words for where it comes from (what an element says): not marked.
          select("layout", "Layout", { changed: true }),
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    const dotOf = (label: string) =>
      screen.getByLabelText(label).closest("[data-field]")?.querySelector("[data-changed-dot]");
    expect(dotOf("Corners")).not.toBeNull();
    expect(dotOf("Shadow")).toBeNull();
    expect(dotOf("Layout")).toBeNull();
    // Its group says so too, in words for a screen reader.
    const heading = document.querySelector<HTMLElement>("[data-field-group-heading] button");
    expect(heading?.querySelector("[data-changed-dot]")).not.toBeNull();
    const description = document.getElementById(heading?.getAttribute("aria-describedby") ?? "");
    expect(description?.textContent).toBe(t("editPanel.group.changed"));
  });

  it("shows a group header's buttons at rest, quiet, not only on hover (#1697)", () => {
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        single
        fields={[
          {
            name: "corners",
            kind: "select",
            label: "Corners",
            group: "content",
            value: "a",
            options: [{ label: "A", value: "a" }],
          } as EditPanelField,
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        onPaste={vi.fn()}
      />,
    );
    const heading = document.querySelector<HTMLElement>("[data-field-group-heading]");
    const buttons = [...(heading?.querySelectorAll<HTMLElement>("button[aria-label]") ?? [])];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.className).not.toContain("opacity-0");
      expect(button.className).toContain(QUIET_CONTROL_CLASSES);
    }
    // Its header is the row they follow.
    expect(heading?.classList.contains("group")).toBe(true);
  });

  it("says why a group's Paste and Reset are off, in their tooltips (#1714)", async () => {
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        single
        fields={[
          {
            name: "corners",
            kind: "select",
            label: "Corners",
            group: "content",
            value: "a",
            options: [{ label: "A", value: "a" }],
          } as EditPanelField,
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        onPaste={vi.fn()}
        onResetToDefault={vi.fn()}
      />,
    );
    const heading = document.querySelector<HTMLElement>("[data-field-group-heading]");
    const button = (start: string) =>
      [...(heading?.querySelectorAll<HTMLButtonElement>("button[aria-label]") ?? [])].find((each) =>
        each.getAttribute("aria-label")?.startsWith(start),
      );
    const described = (element: HTMLElement | undefined) =>
      document.getElementById(element?.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
    // Nothing copied, nothing changed: each off, saying why.
    expect(button("Paste")?.disabled).toBe(true);
    expect(described(button("Paste"))).toContain("Nothing copied: copy a group first.");
    expect(button("Reset")?.disabled).toBe(true);
    expect(described(button("Reset"))).toContain("Nothing in this group is changed.");
    // Copied: Paste is on, and its tooltip is its name alone.
    fireEvent.click(button("Copy") as HTMLButtonElement);
    expect(button("Paste")?.disabled).toBe(false);
    expect(described(button("Paste"))).not.toContain("Nothing copied: copy a group first.");
  });

  it("says a locked group's options can't change, not that nothing changed or fits (#1714)", () => {
    const field = (disabled: boolean) =>
      ({
        name: "corners",
        kind: "select",
        label: "Corners",
        group: "content",
        value: "a",
        options: [{ label: "A", value: "a" }],
        changed: true,
        // Off as a field always is: with its reason (FieldAvailability).
        ...(disabled
          ? { disabled: true, disabledReason: reason("shell.disabled.layoutLocked") }
          : {}),
      }) as EditPanelField;
    const props = {
      heading: "Heading",
      kind: "Heading",
      single: true,
      onChange: vi.fn(),
      onCommit: vi.fn(),
      onPaste: vi.fn(),
      onResetToDefault: vi.fn(),
    };
    const { rerender } = render(<EditPanel {...props} fields={[field(false)]} />);
    const heading = () => document.querySelector<HTMLElement>("[data-field-group-heading]");
    const button = (start: string) =>
      [...(heading()?.querySelectorAll<HTMLButtonElement>("button[aria-label]") ?? [])].find(
        (each) => each.getAttribute("aria-label")?.startsWith(start),
      );
    const described = (element: HTMLElement | undefined) =>
      document.getElementById(element?.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
    // Copied while it could change; then its one setting is off by its own `unavailable`.
    fireEvent.click(button("Copy") as HTMLButtonElement);
    rerender(<EditPanel {...props} fields={[field(true)]} />);

    // Reset: changed, but locked.
    expect(button("Reset")?.disabled).toBe(true);
    expect(described(button("Reset"))).toContain(
      "Some options here are off for now: each says why under it.",
    );
    // Paste: what's copied fits, but only a locked setting.
    expect(button("Paste")?.disabled).toBe(true);
    expect(described(button("Paste"))).toContain(
      "Some options here are off for now: each says why under it.",
    );
  });

  it("shows the element's content fields first, its style fields on the Style tab", async () => {
    const { user } = setup();

    expect(screen.getByRole("heading", { name: "Heading" })).toBeDefined();
    expect(screen.getByLabelText("Text")).toBeDefined();
    expect(screen.queryByLabelText("Size")).toBeNull();

    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));
    expect(screen.getByLabelText("Size")).toBeDefined();
  });

  it("opens the fuller styling from the Style tab's button, and can leave the heading out (3.13a)", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(
      <EditPanel
        kind="Feature"
        heading="Feature"
        headingHidden
        fields={fields}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        styleAction={{ label: "Style This Feature…", onSelect }}
      />,
    );

    expect(screen.queryByRole("heading", { name: "Feature" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Style This Feature…" })).toBeNull();
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));
    await user.click(screen.getByRole("button", { name: "Style This Feature…" }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("keeps its groups' headings in view, in one column, only when asked (H3)", () => {
    const grouped: EditPanelField[] = [
      { ...(fields[0] as EditPanelField), optionGroup: { id: "a", label: "First" } },
      { name: "more", kind: "text", label: "More", group: "content", value: "" },
    ];
    const { rerender } = render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        single
        fields={grouped}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    const header = () => screen.getByRole("button", { name: "First" }).parentElement;
    const scroller = () => screen.getByRole("tabpanel");
    expect(header()?.className).not.toContain("sticky");
    expect(scroller().className).toContain("overflow-auto");
    expect(scroller().className).not.toContain("scroll-pt-");

    rerender(
      <EditPanel
        kind="Heading"
        heading="Heading"
        single
        stickyHeadings
        fields={grouped}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    // One column, each heading at the top of what scrolls, opaque; the focus scrolls clear of it.
    const list = header()?.closest(".border-b")?.parentElement;
    expect(list?.className).toContain("flex-col");
    expect(list?.className).not.toContain("columns-");
    expect(header()?.className).toContain("sticky top-0");
    expect(header()?.className).toContain("bg-panel");
    expect(scroller().className).toContain("scroll-pt-8");

    // Without scrolling of its own, its place scrolls it: no scroller in it, nor its height.
    rerender(
      <EditPanel
        kind="Heading"
        heading="Heading"
        single
        stickyHeadings
        scrolls={false}
        fields={grouped}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    expect(scroller().className).not.toContain("overflow-auto");
    expect(header()?.className).toContain("sticky top-0");
  });

  it("shows a single list, with no Advanced tab or fields, in Advanced mode too (3.13b)", () => {
    // An element's Appearance alone, as the Style dialog shows it (#1832): the level stays Advanced.
    render(
      <EditorLevelProvider level="advanced">
        <EditPanel
          kind="Heading"
          heading="Heading"
          single
          fields={[
            ...fields,
            { name: "classes", kind: "text", label: "Classes", group: "advanced", value: "" },
          ]}
          onChange={vi.fn()}
          onCommit={vi.fn()}
        />
      </EditorLevelProvider>,
    );

    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.getByLabelText("Text")).toBeDefined();
    expect(screen.queryByLabelText("Classes")).toBeNull();
  });

  it("shows the Content tab only in Content mode, without Style or Advanced (M3)", () => {
    render(
      <EditorLevelProvider level="advanced">
        <EditPanel
          kind="Heading"
          heading="Heading"
          fields={[
            ...fields,
            { name: "classes", kind: "text", label: "Classes", group: "advanced", value: "" },
          ]}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          contentOnly
        />
      </EditorLevelProvider>,
    );

    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      t("editPanel.content"),
    ]);
    expect(screen.getByLabelText("Text")).toBeDefined();
    expect(screen.queryByLabelText("Size")).toBeNull();
    expect(screen.queryByLabelText("Classes")).toBeNull();
  });

  it("has no Style tab for an item with no style of its own, in either mode (#1824)", () => {
    const text = fields.filter((field) => field.group === "content");
    const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
    const { rerender } = render(
      <EditPanel
        kind="List item"
        heading="List item"
        fields={text}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    expect(tabs()).toEqual([t("editPanel.content")]);
    expect(screen.getByLabelText("Text")).toBeDefined();
    // Advanced mode keeps its own tab, where the item's CSS is, but still no empty Style tab.
    rerender(
      <EditorLevelProvider level="advanced">
        <EditPanel
          kind="List item"
          heading="List item"
          fields={text}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          advancedFooter={<p>Item CSS</p>}
        />
      </EditorLevelProvider>,
    );
    expect(tabs()).toEqual([t("editPanel.content"), t("editPanel.advanced")]);
    // *Style this ‹kind›…* alone is something to show on the Style tab.
    rerender(
      <EditPanel
        kind="List item"
        heading="List item"
        fields={text}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        styleAction={{ label: "Style This List Item…", onSelect: vi.fn() }}
      />,
    );
    expect(tabs()).toEqual([t("editPanel.content"), t("editPanel.style")]);
  });

  it("opens on Content, not a hidden Style tab, for an item whose style fields can't be drawn (#1824)", () => {
    // No content fields, and a style field of a kind the panel has no renderer for (images come
    // from the app): no Style tab, so the panel opens on the tab it has.
    const picture = {
      name: "picture",
      kind: "image",
      label: "Picture",
      group: "style",
      value: "",
    } as EditPanelField;
    render(
      <EditPanel
        kind="Logo"
        heading="Logo"
        fields={[picture]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([t("editPanel.content")]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel")).toBeDefined();
  });

  it("keeps the Style tab while a search leaves it empty (#1824)", async () => {
    const user = userEvent.setup();
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        fields={fields}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );

    await user.type(screen.getByRole("searchbox"), "Text");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      t("editPanel.content"),
      t("editPanel.style"),
    ]);
  });

  it("shows Content, not a blank panel, moving from a Button's Style tab to a List item (#1824)", async () => {
    const user = userEvent.setup();
    const props = { onChange: vi.fn(), onCommit: vi.fn() };
    const { rerender } = render(
      <EditPanel kind="Button" heading="Button" fields={fields} {...props} />,
    );
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));
    expect(screen.getByLabelText("Size")).toBeDefined();

    rerender(
      <EditPanel
        kind="List item"
        heading="List item"
        fields={fields.filter((field) => field.group === "content")}
        {...props}
      />,
    );
    expect(
      screen.getByRole("tab", { name: t("editPanel.content") }).getAttribute("data-state"),
    ).toBe("active");
    expect(screen.getByLabelText("Text")).toBeDefined();
    // Back to a Button: the panel starts each kind on its first tab with fields, as before.
    rerender(<EditPanel kind="Button" heading="Button" fields={fields} {...props} />);
    expect(
      screen.getByRole("tab", { name: t("editPanel.content") }).getAttribute("data-state"),
    ).toBe("active");
  });

  it("keeps the tab and its fields when the heading changes but the kind doesn't (#2434)", async () => {
    const user = userEvent.setup();
    const props = { kind: "theme", fields, onChange: vi.fn(), onCommit: vi.fn() };
    const { rerender } = render(<EditPanel heading="Theme: Light" {...props} />);
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));
    const size = screen.getByLabelText("Size");

    // A built-in theme's first change saves the person's own, renaming it.
    rerender(<EditPanel heading="Theme: Light (yours)" {...props} />);

    expect(screen.getByRole("tab", { name: t("editPanel.style") }).getAttribute("data-state")).toBe(
      "active",
    );
    expect(screen.getByLabelText("Size")).toBe(size);
  });

  it("shows Content when the Style tab goes for another item of the same kind (#1824)", async () => {
    const user = userEvent.setup();
    const props = {
      heading: "Embed",
      kind: "Embed",
      fields: fields.filter((field) => field.group === "content"),
      onChange: vi.fn(),
      onCommit: vi.fn(),
    };
    const { rerender } = render(
      <EditPanel {...props} styleAction={{ label: "Style This Embed…", onSelect: vi.fn() }} />,
    );
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));

    // Another Embed, where *Style this…* is off: its Style tab would hold nothing.
    rerender(<EditPanel {...props} />);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      t("editPanel.content"),
    ]);
    expect(screen.getByLabelText("Text")).toBeDefined();
  });

  it("reports every keystroke and the end of a text field visit", async () => {
    const { onChange, onCommit, user } = setup();
    const field = screen.getByLabelText("Text");

    await user.type(field, "!");
    fireEvent.blur(field);

    expect(onChange).toHaveBeenCalledWith("text", "Welcome!");
    expect(onCommit).toHaveBeenCalledWith("text");
  });

  it("reports a choice as a change and its end at once", async () => {
    const { onChange, onCommit, user } = setup();
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));

    await user.selectOptions(screen.getByLabelText("Size"), "small");

    expect(onChange).toHaveBeenCalledWith("size", "small");
    expect(onCommit).toHaveBeenCalledWith("size");
  });

  it("shows a field's help under it, and describes its control by it", async () => {
    const { user } = setup([
      {
        name: "autoplay",
        kind: "toggle",
        label: "Play automatically",
        help: "Never for visitors who prefer less motion.",
        group: "style",
        value: false,
      },
    ]);
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));

    const control = screen.getByRole("switch", { name: "Play automatically" });
    const helpId = control.getAttribute("aria-describedby");
    expect(helpId).not.toBeNull();
    expect(document.getElementById(helpId ?? "")?.textContent).toBe(
      "Never for visitors who prefer less motion.",
    );
    // A field without help is described by nothing.
    expect(screen.getByLabelText("Size").getAttribute("aria-describedby")).toBeNull();
  });

  it("gives help on the value chosen the row's width and the room of its tallest line (#2109)", async () => {
    const { user } = setup([
      {
        name: "pairing",
        kind: "select",
        label: "Font pairing",
        help: "Plain and clear, for any business",
        helpAmong: ["Plain and clear, for any business", "A longer line than that one"],
        group: "style",
        value: "simple",
        options: [{ label: "Simple", value: "simple" }],
      },
    ]);
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));

    // Each line takes its room unseen, so what's below stays put (E2E: #2434), and is no text.
    const help = document.getElementById(
      screen.getByLabelText("Font pairing").getAttribute("aria-describedby") ?? "",
    );
    expect(help?.className).toContain("col-span-2");
    expect(help?.textContent).toBe("Plain and clear, for any business");
    const lines = [...(help?.querySelectorAll<HTMLElement>("[aria-hidden]") ?? [])];
    expect(lines.map((line) => line.dataset["line"])).toEqual([
      "Plain and clear, for any business",
      "A longer line than that one",
    ]);
  });

  it("shows why an off field is off in place of help on its value, under its control (#2109, #2272)", async () => {
    const why = reason("shell.disabled.layoutLocked");
    const { user } = setup([
      {
        name: "pairing",
        kind: "select",
        label: "Font pairing",
        help: "Plain and clear, for any business",
        helpAmong: ["Plain and clear, for any business", "A longer line than that one"],
        disabled: true,
        disabledReason: why,
        group: "style",
        value: "simple",
        options: [{ label: "Simple", value: "simple" }],
      },
    ]);
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));

    const row = document.querySelector('[data-field="pairing"]');
    expect(shownReasonsIn(row).map((each) => each.textContent)).toEqual([why]);
    expect(descriptionsOf(screen.getByLabelText("Font pairing"))).toEqual([why]);
    // The other lines' room goes with the help.
    expect(row?.querySelector("[data-line]")).toBeNull();
    expect(row?.querySelector('[id$="-help"]')?.className).toContain("col-start-2");
  });

  it("shows a field's warning under it, before its help, and describes its control by both (2.26)", async () => {
    const { user } = setup([
      {
        name: "overlay",
        kind: "toggle",
        label: "Overlay",
        help: "A layer of colour over the image.",
        warning: "The text may be hard to read on some images.",
        group: "style",
        value: false,
      },
    ]);
    await user.click(screen.getByRole("tab", { name: t("editPanel.style") }));

    const control = screen.getByRole("switch", { name: "Overlay" });
    const described = document.getElementById(control.getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toBe(
      "The text may be hard to read on some images.A layer of colour over the image.",
    );
    // Its sign is for the eye only.
    expect(described?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("starts on Style when the element has only style fields, and says when a tab is empty", () => {
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        fields={fields.filter((field) => field.group === "style")}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Size")).toBeDefined();
    expect(screen.getByRole("tab", { name: t("editPanel.style") }).getAttribute("data-state")).toBe(
      "active",
    );
  });

  it("draws the kinds it is given renderers for, and leaves out kinds nobody draws (R11)", () => {
    function Shout({ id, value }: FieldRendererProps<"link">) {
      return <output id={id}>{String(value).toUpperCase()}</output>;
    }
    render(
      <FieldRenderersProvider renderers={{ link: Shout }}>
        <EditPanel
          kind="Button"
          heading="Button"
          fields={[
            { name: "loud", kind: "link", label: "Loud", group: "content", value: "hi" },
            { name: "nope", kind: "image", label: "Nope", group: "content", value: 1 },
          ]}
          onChange={vi.fn()}
          onCommit={vi.fn()}
        />
      </FieldRenderersProvider>,
    );

    expect(screen.getByText("HI")).toBeDefined();
    expect(screen.queryByText("Nope")).toBeNull();
  });

  it("draws a list's item fields when the list is drawn on its own (R11 review)", async () => {
    render(
      <ListField
        id="quotes"
        labelId="quotes-label"
        field={{
          kind: "list",
          label: "Quotes",
          itemLabel: "Quote",
          itemFields: [{ name: "quote", kind: "text", label: "Words" }],
        }}
        value={[{ id: "a", quote: "Hi" }]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Hi" }));
    expect(screen.getByRole("textbox", { name: "Words" })).toHaveProperty("value", "Hi");
  });

  it("shows a list item's summary whole in a tooltip while it's cut short (#1866)", async () => {
    const user = userEvent.setup();
    const LONG = "The best bread in town, baked fresh every morning before the doors open";
    render(
      <ListField
        id="quotes"
        labelId="quotes-label"
        field={{
          kind: "list",
          label: "Quotes",
          itemLabel: "Quote",
          itemFields: [{ name: "quote", kind: "text", label: "Words" }],
        }}
        value={[
          { id: "a", quote: LONG },
          { id: "b", quote: "Hi" },
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    // A test's page lays nothing out: cut the first one short by hand.
    const summary = screen.getByText(LONG);
    Object.defineProperty(summary, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(summary, "clientWidth", { configurable: true, value: 200 });
    const [cut, fits] = screen.getAllByRole("button", { name: /^(The best|Hi)/ });
    if (cut === undefined || fits === undefined) throw new Error("no rows");

    // On pointing at it.
    await user.hover(summary);
    expect((await screen.findByRole("tooltip")).textContent).toBe(LONG);
    await user.unhover(summary);
    await user.keyboard("{Escape}");
    // On the keyboard's focus of its row, and gone as the focus leaves it.
    focusByKey(cut);
    expect((await screen.findByRole("tooltip")).textContent).toBe(LONG);
    focusByKey(fits);
    await vi.waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it("lets two panels draw a kind with different renderers, and replace a built-in one (R11)", () => {
    const draw = (word: string) =>
      function Word({ id }: FieldRendererProps<"text">) {
        return <output id={id}>{word}</output>;
      };
    const panel = (heading: string) => (
      <EditPanel
        kind="item"
        heading={heading}
        fields={[{ name: "title", kind: "text", label: "Title", group: "content", value: "" }]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />
    );
    render(
      <>
        <FieldRenderersProvider renderers={{ text: draw("first") }}>
          {panel("One")}
        </FieldRenderersProvider>
        <FieldRenderersProvider renderers={{ text: draw("second") }}>
          {panel("Two")}
        </FieldRenderersProvider>
        {panel("Three")}
      </>,
    );

    expect(screen.getByText("first")).toBeDefined();
    expect(screen.getByText("second")).toBeDefined();
    // Without renderers of its own, a panel draws text with its built-in field.
    expect(screen.getAllByRole("textbox", { name: "Title" })).toHaveLength(1);
  });

  it("says when a tab has nothing to change", async () => {
    const user = userEvent.setup();
    // An empty Style tab isn't shown (#1824); Advanced mode's tab is, with or without fields.
    render(
      <EditorLevelProvider level="advanced">
        <EditPanel
          kind="Heading"
          heading="Heading"
          fields={fields.filter((field) => field.group === "content")}
          onChange={vi.fn()}
          onCommit={vi.fn()}
        />
      </EditorLevelProvider>,
    );

    await user.click(screen.getByRole("tab", { name: t("editPanel.advanced") }));

    expect(screen.getByText(t("editPanel.noFields"))).toBeDefined();
  });
});

describe("disabled fields and fields with an error (R11)", () => {
  const sizes = [
    { label: "Small", value: "small" },
    { label: "Large", value: "large" },
  ];
  const every: EditPanelField[] = [
    { name: "title", kind: "text", label: "Title", group: "content", value: "Hi" },
    {
      name: "align",
      kind: "select",
      label: "Alignment",
      group: "content",
      value: "small",
      options: sizes,
    },
    { name: "wide", kind: "toggle", label: "Full width", group: "content", value: false },
    { name: "gap", kind: "slider", label: "Gap", group: "content", value: "small", steps: sizes },
    {
      name: "padding",
      kind: "spacing",
      label: "Padding",
      group: "content",
      value: "small",
      options: sizes,
    },
    {
      name: "margin",
      kind: "box",
      label: "Margin",
      group: "content",
      value: {},
      options: sizes,
      sides: [{ label: "Top", value: "top" }],
    },
    {
      name: "quotes",
      kind: "list",
      label: "Quotes",
      group: "content",
      itemLabel: "Quote",
      itemFields: [{ name: "quote", kind: "text", label: "Words" }],
      value: [{ id: "a", quote: "Hi" }],
    },
  ];
  const draw = (state: FieldAvailability & Pick<EditPanelField, "error" | "help">) =>
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        // A field's availability goes with it whole, which a spread of the union can't show TS.
        fields={every.map((field) => ({ ...field, ...state }) as EditPanelField)}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );

  it("disables every control of a disabled field, a button saying why (#2187)", () => {
    draw({ disabled: true, disabledReason: reason("shell.disabled.layoutLocked") });

    // The fields' own controls, not the option groups' headers. A list's items still open, so
    // what they say can be read. A button is unavailable rather than disabled: it keeps the
    // keyboard's focus, so its reason reaches the keyboard too (UR-11).
    const controls = document.querySelectorAll("[data-field] :is(input, select, button)");
    expect(controls.length).toBeGreaterThan(every.length);
    for (const control of controls) {
      const opens = control.hasAttribute("data-list-row");
      const off = control.matches(":disabled, [aria-disabled='true']");
      expect(off, control.outerHTML).toBe(!opens);
    }
  });

  it("says why a disabled field is off once, in place of its help, and describes it so (#2272)", () => {
    const why = reason("shell.disabled.layoutLocked");
    for (const help of [{}, { help: "What it does." }]) {
      draw({ disabled: true, disabledReason: why, ...help });
      for (const { name } of every) {
        const row = document.querySelector(`[data-field="${name}"]`);
        const shown = shownReasonsIn(row);
        expect(
          shown.map((each) => each.textContent),
          name,
        ).toEqual([why]);
        const line = shown[0]?.closest("[id]");
        expect(line?.id, name).toMatch(/-help$/);
        expect(row?.querySelector(`[aria-describedby~="${line?.id}"]`), name).not.toBeNull();
      }
      expect(screen.queryByText("What it does.")).toBeNull();
      cleanup();
    }
    // Its help again, once it can change.
    draw({ help: "What it does." });
    expect(screen.getAllByText("What it does.")).toHaveLength(every.length);
    for (const row of document.querySelectorAll("[data-field]"))
      expect(shownReasonsIn(row)).toEqual([]);
  });

  it("resets no disabled field, from its menu, its group or its device dot", async () => {
    const onResetToDefault = vi.fn();
    const onReset = vi.fn();
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        device="Mobile"
        fields={[
          {
            name: "align",
            kind: "select",
            label: "Alignment",
            group: "style",
            value: "large",
            options: sizes,
            changed: true,
            overridden: true,
            disabled: true,
            disabledReason: reason("shell.disabled.layoutLocked"),
          },
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        onReset={onReset}
        onResetToDefault={onResetToDefault}
      />,
    );

    fireEvent.contextMenu(screen.getByText("Alignment"));
    expect(
      screen
        .getByRole("menuitem", { name: t("editPanel.resetField") })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    // The dot says the value is Mobile's own, but doesn't offer to clear it.
    expect(screen.queryByRole("button", { name: /Mobile/ })).toBeNull();
    expect(onReset).not.toHaveBeenCalled();
    expect(onResetToDefault).not.toHaveBeenCalled();
  });

  it("opens a disabled list's item to show its fields, disabled too", async () => {
    draw({ disabled: true, disabledReason: reason("shell.disabled.layoutLocked") });

    await userEvent.click(screen.getByRole("button", { name: "Hi" }));
    expect(screen.getByRole("textbox", { name: "Words" }).matches(":disabled")).toBe(true);
  });

  it("shows a field's error under it, and marks its control invalid and described by it", () => {
    draw({ error: "Not like this" });

    expect(screen.getAllByText("Not like this")).toHaveLength(every.length);
    for (const name of ["Title", "Alignment", "Gap"]) {
      const control = screen.getByLabelText(name);
      expect(control.getAttribute("aria-invalid")).toBe("true");
      expect(control.getAttribute("aria-describedby")).toMatch(/-error$/);
    }
    expect(screen.getByRole("switch", { name: "Full width" }).getAttribute("aria-invalid")).toBe(
      "true",
    );
    for (const name of ["Padding", "Margin"]) {
      const choices = screen.getByRole("radiogroup", { name });
      expect(choices.getAttribute("aria-invalid")).toBe("true");
      expect(choices.getAttribute("aria-describedby")).toMatch(/-error$/);
    }
    // A list's group can't be invalid; its message describes it.
    expect(screen.getByRole("group", { name: "Quotes" }).getAttribute("aria-describedby")).toMatch(
      /-error$/,
    );
  });
});

describe("style field renderers (1.14 part 2)", () => {
  const sizes = [
    { label: "Small", value: "small" },
    { label: "Medium", value: "medium" },
    { label: "Large", value: "large" },
  ];
  const styleFields: EditPanelField[] = [
    {
      name: "padding",
      kind: "spacing",
      label: "Padding",
      group: "style",
      value: "medium",
      options: sizes,
    },
    { name: "gap", kind: "slider", label: "Gap", group: "style", value: "small", steps: sizes },
    { name: "fullWidth", kind: "toggle", label: "Full width", group: "style", value: false },
  ];

  function renderStyle(
    overrides: Partial<Pick<EditPanelField, "changed" | "responsive" | "overridden">> = {},
  ) {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const onReset = vi.fn();
    const onResetToDefault = vi.fn();
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        device="Mobile"
        fields={styleFields.map((field) =>
          field.name === "padding" ? { ...field, ...overrides } : field,
        )}
        onChange={onChange}
        onCommit={onCommit}
        onReset={onReset}
        onResetToDefault={onResetToDefault}
      />,
    );
    return { onChange, onCommit, onReset, onResetToDefault, user: userEvent.setup() };
  }

  it("reaches every control of its two-column rows by Tab, in reading order (LF-7, #278)", async () => {
    const { user } = renderStyle();
    const reached: string[] = [];
    // From the search field through the Style tab's rows: a group header, then each row's control.
    screen.getByRole("searchbox", { name: "Search options" }).focus();
    const wanted = ["padding", "gap", "fullWidth"];
    // At most 30 steps, stopping once all three are reached: each Tab is slow on a busy machine (#519).
    for (let step = 0; step < 30 && !wanted.every((name) => reached.includes(name)); step += 1) {
      await user.tab();
      const at = document.activeElement;
      const name =
        at?.getAttribute("aria-label") ?? at?.closest("[data-field]")?.getAttribute("data-field");
      if (name !== null && name !== undefined && !reached.includes(name)) reached.push(name);
    }
    expect(reached).toEqual(expect.arrayContaining(wanted));
  });

  it("copies a group's values from one element and pastes them on another, as one step (SP-7)", async () => {
    const onPaste = vi.fn();
    const onResetToDefault = vi.fn();
    const props = {
      heading: "Section",
      kind: "Section",
      onChange: vi.fn(),
      onCommit: vi.fn(),
      onPaste,
      onResetToDefault,
    };
    const view = render(<EditPanel {...props} fields={styleFields} itemKey="a" />);
    const user = userEvent.setup();
    // Nothing copied yet, nothing changed: no paste or reset to do.
    expect(screen.getByRole("button", { name: "Paste Spacing" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.getByRole("button", { name: "Reset Spacing" }).hasAttribute("disabled")).toBe(
      true,
    );

    await user.click(screen.getByRole("button", { name: "Copy Spacing" }));
    view.rerender(
      <EditPanel
        {...props}
        itemKey="b"
        fields={styleFields.map((field) =>
          field.name === "padding" ? { ...field, value: "large", changed: true } : field,
        )}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Paste Spacing" }));
    await user.click(screen.getByRole("button", { name: "Reset Spacing" }));

    expect(onPaste).toHaveBeenCalledExactlyOnceWith({ padding: "medium" }, "Spacing");
    expect(onResetToDefault).toHaveBeenCalledExactlyOnceWith(["padding"], "Spacing");
  });

  it("has no Copy on a group where the panel can't paste", () => {
    const props = { heading: "Hero", kind: "Hero", onChange: vi.fn(), onCommit: vi.fn() };
    render(<EditPanel {...props} fields={styleFields} itemKey="a" />);
    // The group is there, with neither: a copy with nowhere to go does nothing.
    expect(screen.getByRole("button", { name: "Spacing" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Copy|Paste) / })).toBeNull();
  });

  it("draws a line that leads elsewhere, and leaves it out of its group's copy (HH-1)", async () => {
    const onPaste = vi.fn();
    const run = vi.fn();
    const action: EditPanelField = {
      name: "headerBackground",
      kind: "action",
      label: "Header",
      group: "style",
      optionGroup: { id: "spacing", label: "Spacing" },
      value: undefined,
      button: "Change in the Header",
      run,
    };
    const props = { heading: "Hero", kind: "Hero", onChange: vi.fn(), onCommit: vi.fn(), onPaste };
    const fields = [action, ...styleFields];
    const view = render(<EditPanel {...props} fields={fields} itemKey="a" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Style" }));
    await user.click(screen.getByRole("button", { name: "Change in the Header" }));
    expect(run).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Copy Spacing" }));
    view.rerender(<EditPanel {...props} fields={fields} itemKey="b" />);
    await user.click(screen.getByRole("button", { name: "Paste Spacing" }));
    expect(onPaste).toHaveBeenCalledExactlyOnceWith({ padding: "medium" }, "Spacing");
  });

  it("makes one change and commits it for a choice, keeping the chosen one when clicked again", async () => {
    const { onChange, onCommit, user } = renderStyle();
    const group = screen.getByRole("radiogroup", { name: "Padding" });
    expect(group).toBeDefined();

    await user.click(screen.getByRole("radio", { name: "Large" }));
    await user.click(screen.getByRole("radio", { name: "Medium" }));

    expect(onChange.mock.calls).toEqual([["padding", "large"]]);
    expect(onCommit.mock.calls).toEqual([["padding"]]);
  });

  it("changes a slider step by step and commits when it is let go", () => {
    const { onChange, onCommit } = renderStyle();
    const slider = screen.getByLabelText("Gap") as HTMLInputElement;
    expect(slider.value).toBe("0");
    expect(slider.getAttribute("aria-valuetext")).toBe("Small");

    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: "2" } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(slider);

    expect(onChange.mock.calls).toEqual([["gap", "large"]]);
    expect(onCommit.mock.calls).toEqual([["gap"]]);
  });

  it("shows a step kept for a value saved before only while it's the value (HH-3)", () => {
    const steps = [
      { label: "Strong", value: "60" },
      { label: "As before", value: "70", kept: true as const },
      { label: "Very strong", value: "80" },
    ];
    const slider = (value: string) => {
      cleanup();
      const onChange = vi.fn();
      render(
        <EditPanel
          kind="Hero"
          heading="Hero"
          fields={[
            { name: "overlay", kind: "slider", label: "Overlay", group: "style", value, steps },
          ]}
          onChange={onChange}
          onCommit={vi.fn()}
          onReset={vi.fn()}
        />,
      );
      return { input: screen.getByLabelText("Overlay") as HTMLInputElement, onChange };
    };

    // Saved at 70%: in its place, between the two it lies between.
    const kept = slider("70");
    expect(kept.input.max).toBe("2");
    expect(kept.input.value).toBe("1");
    expect(kept.input.getAttribute("aria-valuetext")).toBe("As before");
    fireEvent.change(kept.input, { target: { value: "2" } });
    expect(kept.onChange.mock.calls).toEqual([["overlay", "80"]]);

    // Any other value: only the steps offered.
    const offered = slider("80");
    expect(offered.input.max).toBe("1");
    expect(offered.input.getAttribute("aria-valuetext")).toBe("Very strong");
  });

  it("scrubs a slider by dragging its step's name, finer with Shift, as one change (UX-20)", () => {
    const { onChange, onCommit } = renderStyle();
    const output = screen.getByText("Small", { selector: "output" });
    const move = (movementX: number, shiftKey = false) =>
      output.dispatchEvent(new PointerEvent("pointermove", { movementX, shiftKey }));

    fireEvent.pointerDown(output, { button: 0, pointerId: 1 });
    // 12 pixels a step: Medium, then Large.
    move(8);
    move(8);
    move(12);
    // With Shift, 36 pixels a step: 30 isn't enough, back past Large's start is.
    move(-30, true);
    expect(onCommit).not.toHaveBeenCalled();
    move(-10, true);
    output.dispatchEvent(new PointerEvent("pointerup"));

    expect(onChange.mock.calls).toEqual([
      ["gap", "medium"],
      ["gap", "large"],
      ["gap", "medium"],
    ]);
    expect(onCommit.mock.calls).toEqual([["gap"]]);
  });

  it("switches a toggle", async () => {
    const { onChange, onCommit, user } = renderStyle();

    await user.click(screen.getByRole("switch", { name: "Full width" }));

    expect(onChange.mock.calls).toEqual([["fullWidth", true]]);
    expect(onCommit.mock.calls).toEqual([["fullWidth"]]);
  });

  it("resets a changed field from its right-click menu or with Cmd+Esc (UX-13, #290)", async () => {
    const { onResetToDefault, user } = renderStyle({ changed: true });

    // The keys first: a closing menu hands focus back to the field a moment later, which a busy
    // machine could let land after the radio is focused (#519).
    screen.getByRole("radio", { name: "Small" }).focus();
    // Ctrl + Esc opens Windows' Start menu, so only Cmd + Esc resets (#290).
    await user.keyboard("{Control>}{Escape}{/Control}");
    expect(onResetToDefault).not.toHaveBeenCalled();
    await user.keyboard("{Meta>}{Escape}{/Meta}");
    expect(onResetToDefault).toHaveBeenCalledExactlyOnceWith(["padding"]);

    // A right-click on the field's label (a text field keeps its own menu, with spelling).
    fireEvent.contextMenu(screen.getByText("Padding", { selector: "label" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset to Default" }));
    expect(onResetToDefault).toHaveBeenCalledTimes(2);
    expect(onResetToDefault).toHaveBeenLastCalledWith(["padding"]);
  });

  it("leaves a right-click in a field to the field (its own menu: spelling, cut, copy, paste)", () => {
    renderStyle({ changed: true });

    fireEvent.contextMenu(screen.getByRole("radio", { name: "Small" }));

    expect(screen.queryByRole("menuitem", { name: "Reset to Default" })).toBeNull();
  });

  it("offers no reset for a field that is as it was by default", async () => {
    const { onResetToDefault, user } = renderStyle();

    fireEvent.contextMenu(screen.getByText("Gap", { selector: "label" }));
    const reset = await screen.findByRole("menuitem", { name: "Reset to Default" });
    expect(reset.getAttribute("aria-disabled")).toBe("true");
    // It says why in a tooltip, not under its name (UR-15, #2251).
    expect(reset.textContent).toBe("Reset to Default");
    await user.keyboard("{Escape}");
    screen.getByLabelText("Gap").focus();
    await user.keyboard("{Meta>}{Escape}{/Meta}");
    expect(onResetToDefault).not.toHaveBeenCalled();
  });

  it("keeps an off Reset in reach: it takes the focus, opens its tooltip, and Enter does nothing (UR-15)", async () => {
    const { onResetToDefault, user } = renderStyle();

    fireEvent.contextMenu(screen.getByText("Gap", { selector: "label" }));
    const reset = await screen.findByRole("menuitem", { name: "Reset to Default" });
    // A screen reader hears why as its description.
    const described = reset.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe("Already the default.");
    // The arrow keys reach it, and its tooltip opens as they do.
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(reset);
    expect((await screen.findByRole("tooltip")).textContent).toContain("Already the default.");
    // Choosing it does nothing, and the menu stays open.
    await user.keyboard("{Enter}");
    expect(onResetToDefault).not.toHaveBeenCalled();
    expect(screen.getByRole("menuitem", { name: "Reset to Default" })).toBe(reset);
    // Escape closes the tooltip, then the menu (WCAG 1.4.13: the tooltip goes first).
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("groups the fields by what they set, each group closing and opening (UX-13)", async () => {
    const { user } = renderStyle();
    const group = (name: string) => screen.getByRole("button", { name });

    expect(
      screen.getAllByRole("button", { expanded: true }).map((button) => button.textContent),
    ).toEqual(["Spacing", "Options"]);
    await user.click(group("Options"));

    expect(group("Options").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Gap")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Padding" })).toBeDefined();
    await user.click(group("Options"));
    expect(screen.getByLabelText("Gap")).toBeDefined();
  });

  it("closes every group with Ctrl/Cmd+Enter on a group's title, and opens them again (UX-13)", async () => {
    const { user } = renderStyle();
    screen.getByRole("button", { name: "Spacing" }).focus();

    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(screen.queryAllByRole("button", { expanded: true })).toHaveLength(0);
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(screen.getAllByRole("button", { expanded: true })).toHaveLength(2);
  });

  it("shows a changed group's title in the accent colour, and resets the group as one change (UX-18)", async () => {
    const { onResetToDefault, user } = renderStyle({ changed: true });
    const spacing = screen.getByRole("button", { name: "Spacing" });

    expect(spacing.hasAttribute("data-changed")).toBe(true);
    expect(screen.getByRole("button", { name: "Options" }).hasAttribute("data-changed")).toBe(
      false,
    );
    fireEvent.contextMenu(spacing);
    await user.click(await screen.findByRole("menuitem", { name: "Reset Group to Default" }));
    expect(onResetToDefault).toHaveBeenLastCalledWith(["padding"], "Spacing");

    spacing.focus();
    await user.keyboard("{Meta>}{Escape}{/Meta}");
    expect(onResetToDefault).toHaveBeenCalledTimes(2);
  });

  it("adds the app's actions for a group to its right-click menu, after its own (2.27)", async () => {
    const apply = vi.fn();
    const groupActions = vi.fn((id: string) =>
      id === "spacing"
        ? [
            { label: "Apply Look to Every Section on This Page", onSelect: apply },
            {
              label: "Apply Look to Every Section on the Site",
              unavailable: reason("shell.disabled.layoutLocked"),
              onSelect: apply,
            },
          ]
        : [],
    );
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        fields={styleFields}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        onResetToDefault={vi.fn()}
        groupActions={groupActions}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Style" }));

    fireEvent.contextMenu(screen.getByRole("button", { name: "Spacing" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      // Off with nothing changed, saying so in its tooltip (UR-15, #2251).
      "Reset Group to Default",
      "Collapse All",
      "Apply Look to Every Section on This Page",
      "Apply Look to Every Section on the SiteThe layout is locked in Content mode: switch to Design mode to change it.",
    ]);
    expect(items[3]?.getAttribute("aria-disabled")).toBe("true");
    // Off with its reason, under its name and as its description (#2251).
    expect(items[3]?.getAttribute("aria-description")).toBe(
      "The layout is locked in Content mode: switch to Design mode to change it.",
    );
    await user.click(screen.getByRole("menuitem", { name: /on This Page/ }));
    expect(apply).toHaveBeenCalledOnce();
    expect(groupActions).toHaveBeenCalledWith("options");
  });

  it("shows a reason its actions share once, and no Reset where the panel can't reset (#2251)", async () => {
    const locked = reason("shell.disabled.layoutLocked");
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        fields={styleFields}
        onChange={vi.fn()}
        onCommit={vi.fn()}
        groupActions={(id) =>
          id === "spacing"
            ? [
                { label: "Apply Look to This Page", unavailable: locked, onSelect: vi.fn() },
                { label: "Apply Look to the Site", unavailable: locked, onSelect: vi.fn() },
              ]
            : []
        }
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Style" }));

    fireEvent.contextMenu(screen.getByRole("button", { name: "Spacing" }));
    const items = await screen.findAllByRole("menuitem");
    // No Reset Group: nothing could act on it. The run's reason shows once, under the last (UR-13),
    // and describes both.
    expect(items.map((item) => item.textContent)).toEqual([
      "Collapse All",
      "Apply Look to This Page",
      `Apply Look to the Site${locked}`,
    ]);
    expect(items.slice(1).map((item) => item.getAttribute("aria-description"))).toEqual([
      locked,
      locked,
    ]);
  });

  it("shows only the fields whose name has the searched text, and Esc clears it (UX-13)", async () => {
    const { user } = renderStyle();
    const search = screen.getByRole("searchbox", { name: "Search options" });

    await user.type(search, "GA");
    expect(screen.queryByRole("radiogroup", { name: "Padding" })).toBeNull();
    expect(screen.getByLabelText("Gap")).toBeDefined();
    // The label keeps its name, with the part found marked, in its own case (SP-6).
    expect([...document.querySelectorAll("label mark")].map((mark) => mark.textContent)).toEqual([
      "Ga",
    ]);

    // While searching, the status is there before nothing matches, so a screen reader hears it.
    const panel = screen.getByLabelText("Gap").closest<HTMLElement>('[role="tabpanel"]');
    if (panel === null) throw new Error("Gap isn't in a tab");
    // The list's own status, not a field's <output> (a status too).
    const listStatus = () => panel.querySelector('[role="status"]');
    const status = listStatus();
    expect(status?.textContent).toBe("");
    await user.type(search, " nothing like it");
    expect(listStatus()).toBe(status);
    expect(status?.textContent).toBe(
      "No options match your search. Try other words, or clear the search.",
    );

    await user.keyboard("{Escape}");
    expect((search as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("radiogroup", { name: "Padding" })).toBeDefined();
  });

  it("finds a field by its CSS name too: Space inside by padding (F23, #1180)", async () => {
    const user = userEvent.setup();
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        fields={[
          {
            name: "padding",
            kind: "spacing",
            label: "Space inside",
            alsoCalled: "padding",
            group: "style",
            value: "small",
            options: sizes,
          },
          {
            name: "gap",
            kind: "slider",
            label: "Gap",
            group: "style",
            value: "small",
            steps: sizes,
          },
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("tab", { name: "Style" }));
    await user.type(screen.getByRole("searchbox", { name: "Search options" }), "Padding");

    expect(screen.getByRole("radiogroup", { name: "Space inside" })).toBeDefined();
    expect(screen.queryByLabelText("Gap")).toBeNull();
  });

  it("starts with every field shown for another element: the search was the last one's", async () => {
    const props = {
      heading: "Section",
      kind: "Section",
      fields: styleFields,
      onChange: vi.fn(),
      onCommit: vi.fn(),
    };
    const { rerender } = render(<EditPanel {...props} itemKey="section-1" />);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search options" }), "gap");
    expect(screen.queryByRole("radiogroup", { name: "Padding" })).toBeNull();

    rerender(<EditPanel {...props} itemKey="section-2" />);

    expect(
      (screen.getByRole("searchbox", { name: "Search options" }) as HTMLInputElement).value,
    ).toBe("");
    expect(screen.getByRole("radiogroup", { name: "Padding" })).toBeDefined();
  });

  it("keeps each tab's groups apart, remembered by id in any language (UX-13)", async () => {
    const onClosedGroupsChange = vi.fn();
    const text = { id: "text", label: "Text" };
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        fields={[
          { name: "title", kind: "text", label: "Title", group: "content", value: "Hi" },
          {
            name: "bold",
            kind: "toggle",
            label: "Bold",
            group: "style",
            value: false,
            optionGroup: text,
          },
        ]}
        closedGroups={[]}
        onClosedGroupsChange={onClosedGroupsChange}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Style" }));

    await user.click(screen.getByRole("button", { name: "Text" }));

    // The Style tab's Text group, not the Content tab's of the same name.
    expect(onClosedGroupsChange).toHaveBeenLastCalledWith(["style:text"]);
  });

  it("marks a folded group that has a warning in it, and an open one by its field's own", async () => {
    const text = { id: "text", label: "Text" };
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        single
        fields={[
          {
            name: "bold",
            kind: "toggle",
            label: "Bold",
            group: "content",
            value: true,
            optionGroup: text,
            warning: "Hard to read",
          },
          {
            name: "wide",
            kind: "toggle",
            label: "Wide",
            group: "content",
            value: true,
            optionGroup: { id: "layout", label: "Layout" },
          },
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    const heading = (name: string) => screen.getByRole("button", { name });
    const said = "Something here has a warning: open the group to see it.";
    const describes = (name: string) =>
      document.getElementById(heading(name).getAttribute("aria-describedby") ?? "")?.textContent;
    expect(heading("Text").querySelector("svg.text-warning")).toBeNull();

    await user.click(heading("Text"));
    await user.click(heading("Layout"));
    expect(heading("Text").querySelector("svg.text-warning")).not.toBeNull();
    expect(describes("Text")).toBe(said);
    expect(heading("Layout").querySelector("svg.text-warning")).toBeNull();

    await user.click(heading("Text"));
    expect(heading("Text").querySelector("svg.text-warning")).toBeNull();
  });

  it("shows a grey dot while a field uses Desktop's value on this device (UX-19)", () => {
    renderStyle({ responsive: true });

    expect(screen.getByRole("img", { name: "Padding: same as Desktop on Mobile" })).toBeDefined();
    expect(document.querySelectorAll("[data-device-dot]")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Use the Desktop value/ })).toBeNull();
  });

  it("shows a value set for this device with an accent dot, which clears it (UX-19)", async () => {
    const { onReset, user } = renderStyle({ responsive: true, overridden: true });

    const dot = screen.getByRole("button", {
      name: "Padding: set for Mobile only. Use the Desktop value instead",
    });
    expect(dot.getAttribute("data-device-dot")).toBe("set");
    await user.click(dot);

    expect(onReset).toHaveBeenCalledWith("padding");
  });

  it("shows no dot for a field that is the same on every device", () => {
    renderStyle();

    expect(document.querySelectorAll("[data-device-dot]")).toHaveLength(0);
  });
});

describe("box renderer (1.32)", () => {
  const tokens = [
    { label: "None", value: "none" },
    { label: "S", value: "s" },
    { label: "M", value: "m" },
  ];
  const sides = [
    { label: "Top", value: "top" },
    { label: "Right", value: "right" },
    { label: "Bottom", value: "bottom" },
    { label: "Left", value: "left" },
  ];

  function renderBox(value: unknown, fieldSides = sides) {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(
      <EditPanel
        kind="Section"
        heading="Section"
        fields={[
          {
            name: "padding",
            kind: "box",
            label: "Padding",
            group: "style",
            value,
            options: tokens,
            sides: fieldSides,
          },
        ]}
        onChange={onChange}
        onCommit={onCommit}
      />,
    );
    return { onChange, onCommit, user: userEvent.setup() };
  }
  const choices = (name: string) => within(screen.getByRole("radiogroup", { name }));

  it("sets every side at once while they are the same, and Default unsets them", async () => {
    const { onChange, onCommit, user } = renderBox({});
    expect(
      screen
        .getByRole("switch", { name: "Padding Same on every side" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      choices("Padding").getByRole("radio", { name: "Default" }).getAttribute("aria-checked"),
    ).toBe("true");

    await user.click(choices("Padding").getByRole("radio", { name: "S" }));
    expect(onChange.mock.calls).toEqual([
      ["padding", { top: "s", right: "s", bottom: "s", left: "s" }],
    ]);
    expect(onCommit.mock.calls).toEqual([["padding"]]);
  });

  it("sets one side at a time, keeping the others", async () => {
    const { onChange, user } = renderBox({ top: "m", bottom: "m" });
    // Not the same on every side: a row per side.
    expect(screen.queryByRole("radiogroup", { name: "Padding" })).toBeNull();
    expect(
      choices("Padding Top").getByRole("radio", { name: "M" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      choices("Padding Left").getByRole("radio", { name: "Default" }).getAttribute("aria-checked"),
    ).toBe("true");

    await user.click(choices("Padding Left").getByRole("radio", { name: "None" }));
    await user.click(choices("Padding Top").getByRole("radio", { name: "Default" }));

    expect(onChange.mock.calls).toEqual([
      ["padding", { top: "m", bottom: "m", left: "none" }],
      ["padding", { bottom: "m" }],
    ]);
  });

  it("switches between every side and each side without changing anything", async () => {
    const { onChange, user } = renderBox({ top: "m", bottom: "m" });

    await user.click(screen.getByRole("switch", { name: "Padding Same on every side" }));

    // The sides differ, so no size is chosen until one is.
    expect(
      choices("Padding")
        .getAllByRole("radio")
        .filter((radio) => radio.getAttribute("aria-checked") === "true"),
    ).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the mode for its own changes, and starts afresh for sizes from elsewhere", async () => {
    const field = (value: unknown): EditPanelField => ({
      name: "padding",
      kind: "box",
      label: "Padding",
      group: "style",
      value,
      options: tokens,
      sides,
    });
    const onChange = vi.fn();
    const panel = (value: unknown) => (
      <EditPanel
        kind="Section"
        heading="Section"
        fields={[field(value)]}
        onChange={onChange}
        onCommit={vi.fn()}
      />
    );
    const view = render(panel({ top: "m", bottom: "m" }));
    const user = userEvent.setup();

    // One side made like the others keeps the rows the user is working in.
    await user.click(choices("Padding Left").getByRole("radio", { name: "M" }));
    view.rerender(panel({ top: "m", bottom: "m", left: "m" }));
    await user.click(choices("Padding Right").getByRole("radio", { name: "M" }));
    view.rerender(panel({ top: "m", right: "m", bottom: "m", left: "m" }));
    expect(choices("Padding Right")).toBeDefined();

    // Another element (or device) with the same size on every side: one row.
    view.rerender(panel({ top: "s", right: "s", bottom: "s", left: "s" }));
    expect(screen.queryByRole("radiogroup", { name: "Padding Top" })).toBeNull();
    expect(choices("Padding").getByRole("radio", { name: "S" }).getAttribute("aria-checked")).toBe(
      "true",
    );

    // And one with mixed sizes: a row per side, not every side at once.
    view.rerender(panel({ top: "none" }));
    expect(screen.queryByRole("radiogroup", { name: "Padding" })).toBeNull();
    expect(
      choices("Padding Top").getByRole("radio", { name: "None" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("starts afresh when Undo brings back the sizes before a change", async () => {
    const field = (value: unknown): EditPanelField => ({
      name: "padding",
      kind: "box",
      label: "Padding",
      group: "style",
      value,
      options: tokens,
      sides,
    });
    const panel = (value: unknown) => (
      <EditPanel
        kind="Section"
        heading="Section"
        fields={[field(value)]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />
    );
    const view = render(panel({ top: "m", bottom: "m" }));
    const user = userEvent.setup();

    // Every side at once, then a size for them all.
    await user.click(screen.getByRole("switch", { name: "Padding Same on every side" }));
    await user.click(choices("Padding").getByRole("radio", { name: "S" }));
    view.rerender(panel({ top: "s", right: "s", bottom: "s", left: "s" }));
    expect(choices("Padding")).toBeDefined();

    // Undo: the mixed sizes again, so a row per side.
    view.rerender(panel({ top: "m", bottom: "m" }));
    expect(screen.queryByRole("radiogroup", { name: "Padding" })).toBeNull();
    expect(choices("Padding Top")).toBeDefined();
  });

  it("shows only the sides the field sets", () => {
    renderBox(
      { top: "s" },
      sides.filter((side) => side.value === "top" || side.value === "bottom"),
    );

    expect(choices("Padding Top")).toBeDefined();
    expect(choices("Padding Bottom")).toBeDefined();
    expect(screen.queryByRole("radiogroup", { name: "Padding Left" })).toBeNull();
  });
});

describe("list renderer (F-ED-6)", () => {
  const testimonials: EditPanelField = {
    name: "testimonials",
    kind: "list",
    label: "Testimonials",
    group: "content",
    itemLabel: "Testimonial",
    itemFields: [{ name: "quote", kind: "text", label: "Quote" }],
    value: [
      { id: "a", quote: "Lovely bread" },
      { id: "b", quote: "" },
    ],
  };

  function renderList(value: unknown = testimonials.value) {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    const view = render(
      <EditPanel
        kind="Testimonials"
        heading="Testimonials"
        fields={[{ ...testimonials, value }]}
        onChange={onChange}
        onCommit={onCommit}
      />,
    );
    return { onChange, onCommit, view, user: userEvent.setup() };
  }

  it("shows a row per item, named by its text or its place", () => {
    renderList();

    expect(screen.getByRole("group", { name: "Testimonials" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Lovely bread" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Testimonial 2" })).toBeDefined();
    // Off, saying why: already first or last (#2187).
    expect(
      screen.getByRole("button", { name: "Move “Lovely bread” up" }).getAttribute("aria-disabled"),
    ).toBe("true");
    // Off, saying why: already first or last (#2187).
    expect(
      screen
        .getByRole("button", { name: "Move “Testimonial 2” down" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("reports moves, deletes and adds as list changes", async () => {
    const { onChange, user } = renderList();

    // Each row's buttons carry its name (#1934).
    await user.click(screen.getByRole("button", { name: "Move “Lovely bread” down" }));
    await user.click(screen.getByRole("button", { name: "Delete “Testimonial 2”" }));
    await user.click(screen.getByRole("button", { name: "Add Testimonial" }));

    expect(onChange.mock.calls).toEqual([
      ["testimonials", { type: "move", id: "a", to: 1 }],
      ["testimonials", { type: "remove", id: "b" }],
      ["testimonials", { type: "add" }],
    ]);
  });

  it("opens an item to edit its fields, reporting each change and the end of typing", async () => {
    const { onChange, onCommit, user } = renderList();
    const row = screen.getByRole("button", { name: "Lovely bread" });

    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    fireEvent.change(screen.getByLabelText("Quote"), { target: { value: "Lovely buns" } });
    fireEvent.blur(screen.getByLabelText("Quote"));

    expect(onChange).toHaveBeenCalledWith("testimonials", {
      type: "edit",
      id: "a",
      name: "quote",
      value: "Lovely buns",
    });
    expect(onCommit).toHaveBeenCalledWith("testimonials");
  });

  it("moves focus to the next row when an item is deleted, or to Add when none is left", async () => {
    const { view, user } = renderList();

    await user.click(screen.getByRole("button", { name: "Delete “Lovely bread”" }));
    view.rerender(
      <EditPanel
        kind="Testimonials"
        heading="Testimonials"
        fields={[{ ...testimonials, value: [{ id: "b", quote: "" }] }]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Testimonial 1" }));

    await user.click(screen.getByRole("button", { name: "Delete “Testimonial 1”" }));
    view.rerender(
      <EditPanel
        kind="Testimonials"
        heading="Testimonials"
        fields={[{ ...testimonials, value: [] }]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add Testimonial" }));
  });

  it("opens the item Add creates once it arrives", async () => {
    const { view, user } = renderList([]);
    expect(screen.getByText(t("editPanel.list.empty"))).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Add Testimonial" }));
    view.rerender(
      <EditPanel
        kind="Testimonials"
        heading="Testimonials"
        fields={[{ ...testimonials, value: [{ id: "new", quote: "" }] }]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Quote")).toBeDefined();
  });
});

describe("Advanced tab and checked text fields (F-ED-11)", () => {
  const anchor: EditPanelField = {
    name: "anchor",
    kind: "text",
    label: "Anchor ID",
    group: "advanced",
    value: "",
    validate: (value) => (/^[a-z]+(?:-[a-z]+)*$/.test(value) ? undefined : "Not an anchor"),
  };

  function renderAdvanced(advanced: boolean) {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(
      <EditorLevelProvider level={advanced ? "advanced" : "simple"}>
        <EditPanel
          kind="Heading"
          heading="Heading"
          fields={[...fields, anchor]}
          onChange={onChange}
          onCommit={onCommit}
        />
      </EditorLevelProvider>,
    );
    return { onChange, onCommit, user: userEvent.setup() };
  }

  it("shows the Advanced tab only when asked to", () => {
    renderAdvanced(false);
    expect(screen.queryByRole("tab", { name: t("editPanel.advanced") })).toBeNull();
    cleanup();

    renderAdvanced(true);
    expect(screen.getByRole("tab", { name: t("editPanel.advanced") })).toBeDefined();
  });

  it("reports a checked field's text only when it is valid and the user is done", async () => {
    const { onChange, onCommit, user } = renderAdvanced(true);
    await user.click(screen.getByRole("tab", { name: t("editPanel.advanced") }));
    const input = screen.getByLabelText("Anchor ID");

    // Passing through invalid text ("my-") on the way is fine.
    await user.type(input, "my-");
    expect(onChange).not.toHaveBeenCalled();
    await user.type(input, "{Enter}");
    expect(screen.getByText("Not an anchor")).toBeDefined();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();

    await user.type(input, "prices");
    fireEvent.blur(input);

    expect(onChange.mock.calls).toEqual([["anchor", "my-prices"]]);
    expect(onCommit).toHaveBeenCalledWith("anchor");
    expect(screen.queryByText("Not an anchor")).toBeNull();
  });

  it("starts afresh for another element, leaving nothing typed for the last one", async () => {
    const view = render(
      <EditorLevelProvider level="advanced">
        <EditPanel
          kind="Heading"
          heading="Heading"
          fields={[anchor]}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          itemKey="a"
        />
      </EditorLevelProvider>,
    );
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Anchor ID"), "Oops{Enter}");
    expect(screen.getByText("Not an anchor")).toBeDefined();

    view.rerender(
      <EditorLevelProvider level="advanced">
        <EditPanel
          kind="Heading"
          heading="Heading"
          fields={[anchor]}
          onChange={vi.fn()}
          onCommit={vi.fn()}
          itemKey="b"
        />
      </EditorLevelProvider>,
    );

    expect((screen.getByLabelText("Anchor ID") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("Not an anchor")).toBeNull();
  });

  it("offers no moves in a list whose order means nothing", () => {
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        fields={[
          {
            name: "attributes",
            kind: "list",
            label: "Attributes",
            group: "content",
            itemLabel: "Attribute",
            orderless: true,
            itemFields: [{ name: "name", kind: "text", label: "Name" }],
            value: [
              { id: "0", name: "role" },
              { id: "1", name: "title" },
            ],
          },
        ]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );

    expect(screen.queryAllByRole("button", { name: /^Move / })).toEqual([]);
    expect(screen.getByRole("button", { name: "Delete “role”" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Delete “title”" })).toBeDefined();
  });

  it("goes back to the stored text with Esc", async () => {
    const { onChange, user } = renderAdvanced(true);
    await user.click(screen.getByRole("tab", { name: t("editPanel.advanced") }));
    const input = screen.getByLabelText("Anchor ID") as HTMLInputElement;

    await user.type(input, "Oops{Escape}");
    fireEvent.blur(input);

    expect(input.value).toBe("");
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("Reset's reason and menu (#2251)", () => {
  const locked = reason("shell.disabled.layoutLocked");
  const field = (changes: Partial<EditPanelField>) =>
    ({
      name: "corners",
      kind: "text",
      label: "Corners",
      group: "content",
      value: "a",
      ...changes,
    }) as EditPanelField;

  it("says it's already the default before why the option is off, which Reset wouldn't change", () => {
    expect(resetReason(field({}))).toBe("Already the default.");
    expect(resetReason(field({ disabled: true, disabledReason: locked }))).toBe(
      "Already the default.",
    );
    expect(resetReason(field({ resetLabel: "Reset to Theme's Look" }))).toBe(
      "Already the theme's look.",
    );
    // Changed: its own reason while it's off, none while it's on.
    expect(resetReason(field({ changed: true, disabled: true, disabledReason: locked }))).toBe(
      locked,
    );
    expect(resetReason(field({ changed: true }))).toBeUndefined();
  });

  it("opens no menu on an option's label where the panel can't reset", () => {
    render(
      <EditPanel
        kind="Heading"
        heading="Heading"
        fields={[field({ changed: true })]}
        onChange={vi.fn()}
        onCommit={vi.fn()}
      />,
    );
    // Nothing takes the right-click: no menu of its own opens, the system's isn't held back.
    expect(fireEvent.contextMenu(screen.getByText("Corners", { selector: "label" }))).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("a field asked for (#2942)", () => {
  const some: EditPanelField[] = [
    ...fields,
    { name: "more", kind: "text", label: "More", group: "content", value: "Here" },
  ];
  const nothing = { heading: "Card", kind: "Card", onChange: vi.fn(), onCommit: vi.fn() };
  const tab = (name: string) => screen.getByRole("tab", { name });

  it("is brought into view from another tab, which can be gone back to", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<EditPanel {...nothing} fields={some} />);
    await user.click(tab("Style"));
    rerender(<EditPanel {...nothing} fields={some} reveal="more" />);
    expect(screen.getByLabelText("More")).toBeTruthy();
    await user.click(tab("Style"));
    expect(tab("Style").getAttribute("aria-selected")).toBe("true");
    rerender(<EditPanel {...nothing} fields={some} />);
    expect(tab("Style").getAttribute("aria-selected")).toBe("true");
    rerender(<EditPanel {...nothing} fields={some} reveal="size" />);
    rerender(<EditPanel {...nothing} fields={some} reveal="more" />);
    expect(tab("Content").getAttribute("aria-selected")).toBe("true");
  });

  it("has its closed group opened, and no other, and the search cleared", async () => {
    const user = userEvent.setup();
    const onClosedGroupsChange = vi.fn();
    const props = {
      ...nothing,
      fields: some,
      closedGroups: ["content:text", "style:options"],
      onClosedGroupsChange,
    };
    const { rerender } = render(<EditPanel {...props} />);
    await user.type(screen.getByRole("searchbox"), "size");
    rerender(<EditPanel {...props} reveal="more" />);
    expect(onClosedGroupsChange).toHaveBeenCalledExactlyOnceWith(["style:options"]);
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  });

  it("changes nothing when the panel has no such field", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<EditPanel {...nothing} fields={some} />);
    await user.type(screen.getByRole("searchbox"), "size");
    rerender(<EditPanel {...nothing} fields={some} reveal="gone" />);
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("size");
  });
});

describe("hasBuiltInRenderer (2.20, B5)", () => {
  it("says which kinds every Edit panel draws, and which the app must give it", () => {
    expect(hasBuiltInRenderer("text")).toBe(true);
    expect(hasBuiltInRenderer("box")).toBe(true);
    expect(hasBuiltInRenderer("list")).toBe(true);
    expect(hasBuiltInRenderer("image")).toBe(false);
    expect(hasBuiltInRenderer("link")).toBe(false);
  });
});
