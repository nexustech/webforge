// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { plural, reason, t } from "@webforge/i18n";
import { useState } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { z } from "zod";
import { shownReasonsIn } from "../../testing.js";
import { Dialog, DialogContent } from "../ui/dialog.js";
import { FormDialog, FormPane, type FormSaveReturn } from "./form-dialog.js";
import { Form } from "./form-engine.js";
import type { FormField, FormSpec } from "./form-spec.js";
import { type FormSubmit, useForm } from "./use-form.js";

afterEach(cleanup);

type Values = {
  readonly name: string;
  readonly phone: string;
  readonly open: boolean;
  readonly service: string;
  readonly value: string;
};

const schema = z.object({
  name: z.string().min(1, "Give it a name"),
  phone: z.string().max(5, "At most 5 characters").optional(),
  open: z.boolean(),
  service: z.string(),
  value: z.string().min(1, "Give the form ID"),
});

const spec: FormSpec<Values, z.infer<typeof schema>> = {
  groups: [
    { id: "general", label: "General" },
    { id: "contact", label: "Contact" },
  ],
  // The value's label depends on the service, as Site Settings' form service does.
  fields: (values) => [
    { kind: "text", name: "name", label: "Site name", group: "general" },
    { kind: "toggle", name: "open", label: "Show a button", group: "general" },
    { kind: "text", name: "phone", label: "Phone", group: "contact", width: "sm" },
    {
      kind: "select",
      name: "service",
      label: "Service",
      group: "contact",
      options: [
        { label: "Formspree", value: "formspree" },
        { label: "Web3Forms", value: "web3forms" },
      ],
    },
    {
      kind: "text",
      name: "value",
      label: values.service === "web3forms" ? "Access key" : "Form ID",
      group: "contact",
    },
  ],
  schema,
  toModel: (values) => ({
    name: values.name.trim(),
    ...(values.phone === "" ? {} : { phone: values.phone }),
    open: values.open,
    service: values.service,
    value: values.value,
  }),
  // A new service's value starts empty.
  adjust: (next, previous) => (next.service === previous.service ? next : { ...next, value: "" }),
};

const initial: Values = { name: "Rosa", phone: "", open: false, service: "formspree", value: "x1" };

/** The row of a list's item `id`: the button that opens and closes it. */
function rowOf(id: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`[data-list-row="${id}"]`);
  if (row === null) throw new Error(`No row ${id}`);
  return row;
}

/** Whether the row of a list's item `id` is marked at fault: its edge (#2629). */
const marked = (id: string) => rowOf(id).closest("li")?.className.includes("border-destructive");

/** The form in a host with a Save button, which reports what saving gave to `saved`. */
function setUp(form: FormSpec<Values, z.infer<typeof schema>> = spec, start: Values = initial) {
  const saved = vi.fn<(result: FormSubmit<z.infer<typeof schema>>) => void>();
  function Host() {
    const state = useForm(form, start);
    return (
      <>
        <Form form={state} groupsLabel="Sections" />
        <button type="button" onClick={() => saved(state.submit())}>
          Save
        </button>
      </>
    );
  }
  render(<Host />);
  return { saved, user: userEvent.setup({ delay: null }) };
}

describe("Form (2.21)", () => {
  it("draws what the form shows after a field, from the values as typed (3.16)", async () => {
    const { user } = setUp({
      ...spec,
      after: (values) => ({ name: <p>Shown as {values.name}</p> }),
    });

    expect(screen.getByText("Shown as Rosa")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Site name" }), "'s");
    expect(screen.getByText("Shown as Rosa's")).toBeTruthy();
  });

  it("draws its fields by kind on its tabs, an on/off field as a labelled checkbox", async () => {
    const { user } = setUp();

    expect(screen.getByRole("tablist", { name: "Sections" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Site name" })).toHaveProperty("value", "Rosa");
    expect(screen.getByRole("checkbox", { name: "Show a button" })).toHaveProperty(
      "checked",
      false,
    );
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    expect(screen.getByRole("combobox", { name: "Service" })).toBeTruthy();
  });

  it("draws an action as a button that runs at once, reached by Tab, and saves nothing (#752)", async () => {
    const run = vi.fn();
    const { saved, user } = setUp({
      ...spec,
      fields: (values) => [
        ...(typeof spec.fields === "function" ? spec.fields(values) : spec.fields),
        {
          kind: "action",
          name: "aiApps",
          label: "AI apps",
          help: "Let AI apps change your site.",
          button: "Open AI apps…",
          run,
          group: "general",
        },
      ],
    });

    const button = screen.getByRole("button", { name: "Open AI apps…" });
    expect(screen.getByText("AI apps")).toBeTruthy();
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent,
    ).toBe("Let AI apps change your site.");
    // From the last field before it, Tab reaches it; Enter runs it.
    screen.getByRole("checkbox", { name: "Show a button" }).focus();
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    expect(run).toHaveBeenCalledTimes(1);

    // It holds no value: Save gives what it gave before, with nothing changed.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(saved).toHaveBeenCalledWith({
      ok: true,
      output: { name: "Rosa", open: false, service: "formspree", value: "x1" },
      changed: { groups: [], fields: new Set(), opened: expect.anything() },
    });
  });

  it("saves the values as the model takes them, with the groups that changed", async () => {
    const { saved, user } = setUp();

    await user.click(screen.getByRole("checkbox", { name: "Show a button" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toHaveBeenCalledWith({
      ok: true,
      output: { name: "Rosa", open: true, service: "formspree", value: "x1" },
      changed: { groups: ["general"], fields: new Set(["open"]), opened: expect.anything() },
    });
  });

  it("shows the schema's message on the field once Save is tried, on the first tab with one", async () => {
    const { saved, user } = setUp();
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.type(screen.getByRole("textbox", { name: "Phone (optional)" }), "0123456");
    await user.click(screen.getByRole("tab", { name: "General" }));
    // Left for another tab: its problem is on Contact's, not shown on General.
    expect(screen.queryByText("At most 5 characters")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toHaveBeenCalledWith({ ok: false });
    const phone = screen.getByRole("textbox", { name: "Phone (optional)" });
    expect(phone.getAttribute("aria-invalid")).toBe("true");
    expect(phone.getAttribute("aria-describedby")).toBe(
      screen.getByText("At most 5 characters").id,
    );
    // Then it follows the fixes.
    await user.clear(phone);
    expect(screen.queryByText("At most 5 characters")).toBeNull();
  });

  it("focuses the first field with a problem after a failed Save, on its tab (#1014)", async () => {
    const { user } = setUp();
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.clear(screen.getByRole("textbox", { name: "Form ID" }));
    await user.click(screen.getByRole("tab", { name: "General" }));
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Site name" })),
    );

    // Typing a new problem moves nothing: only a Save or a check does.
    await user.type(screen.getByRole("textbox", { name: "Site name" }), "Ana");
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.type(screen.getByRole("textbox", { name: "Phone (optional)" }), "0123456");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Phone (optional)" }));
  });

  it("folds fields marked more under More Options, which a problem in one opens (#1172)", async () => {
    const plain: FormSpec<Values, z.infer<typeof schema>> = {
      ...spec,
      groups: [],
      fields: [
        { kind: "text", name: "name", label: "Site name" },
        { kind: "text", name: "phone", label: "Phone", more: true },
        { kind: "text", name: "value", label: "Form ID", more: true },
      ],
    };
    const { user, saved } = setUp(plain);
    const more = screen.getByRole("button", { name: "More Options" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("textbox", { name: "Phone (optional)" })).toBeNull();

    await user.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const region = document.getElementById(more.getAttribute("aria-controls") ?? "");
    expect(region?.contains(screen.getByRole("textbox", { name: "Phone (optional)" }))).toBe(true);
    await user.clear(screen.getByRole("textbox", { name: "Form ID" }));
    await user.click(more);
    expect(screen.queryByRole("textbox", { name: "Form ID" })).toBeNull();

    // Folded values are kept, and a problem in one opens the fold with the focus on it.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Form ID" })),
    );
    expect(more.getAttribute("aria-expanded")).toBe("true");
  });

  it("folds each tab on its own, and opens only the tab with a folded problem (#1172)", async () => {
    const { user } = setUp({
      ...spec,
      fields: [
        { kind: "text", name: "name", label: "Site name", group: "general" },
        { kind: "toggle", name: "open", label: "Show a button", group: "general", more: true },
        { kind: "text", name: "phone", label: "Phone", group: "contact" },
        { kind: "text", name: "value", label: "Form ID", group: "contact", more: true },
      ],
    });
    const more = () => screen.getByRole("button", { name: "More Options" });
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.click(more());
    await user.clear(screen.getByRole("textbox", { name: "Form ID" }));
    await user.click(more());
    await user.click(screen.getByRole("tab", { name: "General" }));
    await user.click(more());
    expect(screen.getByRole("checkbox", { name: "Show a button" })).toBeTruthy();
    await user.click(more());

    // Save: Contact, its fold opened and Form ID focused; General's left as it was.
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Form ID" })),
    );
    await user.click(screen.getByRole("tab", { name: "General" }));
    expect(more().getAttribute("aria-expanded")).toBe("false");
  });

  it("shows a field the form's own content names, and sums up a fold while it's closed (#1172)", async () => {
    const { user } = setUp({
      ...spec,
      fields: [
        { kind: "text", name: "name", label: "Site name", group: "general" },
        { kind: "text", name: "phone", label: "Phone", group: "contact" },
        { kind: "text", name: "value", label: "Form ID", group: "contact", more: true },
      ],
      moreSummary: (values, group) => (group === "contact" ? `Form ${values.value}` : undefined),
      after: (_values, form) => ({
        name: (
          <button type="button" onClick={() => form.show("value")}>
            Check
          </button>
        ),
      }),
    });

    await user.click(screen.getByRole("button", { name: "Check" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Form ID" })),
    );
    const more = screen.getByRole("button", { name: "More Options" });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("Form x1")).toBeNull();

    await user.click(more);
    expect(screen.getByText("Form x1").id).toBe(more.getAttribute("aria-describedby"));
  });

  it("checks the form for its own content, showing only the problems it counts (#1014)", async () => {
    const found = vi.fn();
    const { user } = setUp({
      ...spec,
      after: (_values, form) => ({
        name: (
          <button
            type="button"
            onClick={() => found(form.validate((issue) => issue.message !== "Give it a name"))}
          >
            Check
          </button>
        ),
      }),
    });
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.clear(screen.getByRole("textbox", { name: "Form ID" }));
    await user.click(screen.getByRole("tab", { name: "General" }));

    await user.click(screen.getByRole("button", { name: "Check" }));

    expect(found).toHaveBeenCalledWith([{ path: ["value"], message: "Give the form ID" }]);
    // The problem it doesn't count isn't shown; the one it does is, on its tab, focused.
    expect(screen.queryByText("Give it a name")).toBeNull();
    expect(screen.getByText("Give the form ID")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Form ID" })),
    );

    // A Save shows them all.
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("tab", { name: "General" }));
    expect(screen.getByText("Give it a name")).toBeTruthy();
  });

  it("shows a changed field's problem as the focus leaves it, never on a key (UR-3, #1756)", async () => {
    const { user } = setUp();
    const name = screen.getByRole("textbox", { name: "Site name" });
    await user.clear(name);
    // Still in the field: nothing yet, however it reads.
    expect(screen.queryByText("Give it a name")).toBeNull();
    expect(name.getAttribute("aria-invalid")).not.toBe("true");

    await user.tab();
    // Left: shown under it, marked, and its description, so a screen reader hears it.
    expect(screen.getByText("Give it a name")).toBeTruthy();
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(name.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Give it a name",
    );
    // Cleared as it's corrected, and back if a change brings it back.
    await user.type(name, "R");
    expect(screen.queryByText("Give it a name")).toBeNull();
    await user.clear(name);
    expect(screen.getByText("Give it a name")).toBeTruthy();
  });

  it("counts what's drawn after a field as part of it: going to its button isn't leaving (#1756)", async () => {
    const { user } = setUp({
      ...spec,
      after: () => ({ name: <button type="button">Check the name</button> }),
    });
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    // A token's Connect, beside it: pressing it isn't moving on.
    await user.click(screen.getByRole("button", { name: "Check the name" }));
    expect(screen.queryByText("Give it a name")).toBeNull();
    // On from there, it is.
    await user.tab();
    expect(screen.getByText("Give it a name")).toBeTruthy();
  });

  it("shows a problem left by a press once the press is over, so what's pressed doesn't move first (#1756)", async () => {
    const { user } = setUp();
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    const open = screen.getByRole("checkbox", { name: "Show a button" });
    // Pressed: the focus has moved to it, but the problem waits, as a line shown above it would
    // move it from under the pointer before the release.
    await user.pointer({ keys: "[MouseLeft>]", target: open });
    expect(document.activeElement).toBe(open);
    expect(screen.queryByText("Give it a name")).toBeNull();
    // Released: its click landed, and then the problem shows.
    await user.pointer({ keys: "[/MouseLeft]", target: open });
    expect((open as HTMLInputElement).checked).toBe(true);
    expect(await screen.findByText("Give it a name")).toBeTruthy();
  });

  it("reads a problem out as it shows on leaving, until the field is back in focus, never after a Save (#1756, #1757)", async () => {
    const { user } = setUp();
    const name = screen.getByRole("textbox", { name: "Site name" });
    const region = () => name.closest("[data-field]")?.querySelector("[aria-live]");
    const live = () => region()?.getAttribute("aria-live");
    await user.clear(name);
    // Ready to be heard: polite, and empty, as the field is left.
    const before = region();
    expect(live()).toBe("polite");
    expect(before?.textContent).toBe("");
    // Left: the error appears in that region while it's polite, and so is read.
    const changes: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        changes.push(
          record.type === "childList" ? "error" : `${record.oldValue} → ${live() ?? "none"}`,
        );
      }
    });
    if (before) {
      observer.observe(before, {
        childList: true,
        subtree: true,
        attributeFilter: ["aria-live"],
        attributeOldValue: true,
      });
    }
    await user.tab();
    observer.takeRecords();
    observer.disconnect();
    expect(screen.getByText("Give it a name").closest("[aria-live]")).toBe(before);
    expect(changes).toEqual(["error"]);
    // Still polite while the focus is elsewhere: a screen reader may take a while to read it out.
    await user.tab();
    expect(live()).toBe("polite");
    // Back in the field: off, so corrected and wrong again on keys, it shows at once but isn't
    // read again.
    await user.click(name);
    expect(live()).toBe("off");
    await user.type(name, "R");
    expect(live()).toBe("off");
    await user.clear(name);
    expect(
      screen.getByText("Give it a name").closest("[aria-live]")?.getAttribute("aria-live"),
    ).toBe("off");
    // After a Save, the footer's alert says what to fix: no field's line is read out.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(
      [...document.querySelectorAll("[data-field] [aria-live]")].map((region) =>
        region.getAttribute("aria-live"),
      ),
    ).not.toContain("polite");
  });

  it("holds no later leaving for a press whose release never comes (#1756)", async () => {
    const { user } = setUp();
    const name = screen.getByRole("textbox", { name: "Site name" });
    // Pressed, then a menu took the pointer: no release, only its context menu.
    await user.pointer({ keys: "[MouseLeft>]", target: document.body });
    fireEvent.contextMenu(document.body);
    await user.clear(name);
    await user.tab();
    expect(screen.getByText("Give it a name")).toBeTruthy();
  });

  it("isn't left as the window loses the focus, which comes back to it (#1756)", async () => {
    const { user } = setUp();
    const name = screen.getByRole("textbox", { name: "Site name" });
    await user.clear(name);
    // Alt+Tab, or a system file dialog: the focus goes nowhere, and the window has none.
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    act(() => name.blur());
    hasFocus.mockRestore();
    expect(screen.queryByText("Give it a name")).toBeNull();
    // A click on nothing in the window is moving on.
    act(() => name.focus());
    act(() => name.blur());
    expect(screen.getByText("Give it a name")).toBeTruthy();
  });

  it("shows nothing for a field that starts wrong until it's changed and left, or Save is pressed (#1756)", async () => {
    const { user } = setUp(spec, { ...initial, name: "" });
    const name = screen.getByRole("textbox", { name: "Site name" });
    // Visited and left unchanged: still nothing.
    await user.click(name);
    await user.tab();
    expect(screen.queryByText("Give it a name")).toBeNull();
    // Save shows it.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Give it a name")).toBeTruthy();
  });

  it("makes the values consistent, and shows what a change made wrong once that field is left", async () => {
    const { user } = setUp();
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Service" }), "web3forms");
    // The value's field is the new service's, and starts empty, with nothing said yet.
    const key = screen.getByRole("textbox", { name: "Access key" });
    expect(key).toHaveProperty("value", "");
    expect(screen.queryByText("Give the form ID")).toBeNull();
    await user.click(key);
    await user.tab();
    expect(screen.getByText("Give the form ID")).toBeTruthy();
  });

  it("lists a problem no field shows above the fields", async () => {
    const { user } = setUp({
      ...spec,
      check: () => [{ path: ["publish"], message: "Publishing isn't set up" }],
    });

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByRole("alert").textContent).toBe("Publishing isn't set up");
  });

  it("keeps a disabled field's controls from changing, an image choice's too", () => {
    function Host() {
      const state = useForm(
        {
          fields: [
            {
              kind: "imageChoice",
              name: "icon",
              label: "Site icon",
              noneLabel: "None",
              options: [{ value: "shop", label: "shop", thumbnail: "test://shop" }],
              disabled: true,
              disabledReason: reason("shell.disabled.layoutLocked"),
            },
          ],
          schema: z.unknown(),
          toModel: (values) => values,
        },
        { icon: "shop" },
      );
      return <Form form={state} />;
    }
    render(<Host />);

    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveProperty("disabled", true);
    }
    expect(screen.getByRole("radio", { name: "shop" })).toHaveProperty("checked", true);
  });

  it("says why a disabled field is off once, in place of its help, and describes it so (#2272)", () => {
    const why = reason("shell.disabled.layoutLocked");
    const options = [{ label: "S", value: "s" }];
    const kinds: readonly FormField[] = [
      { kind: "text", name: "text", label: "Text" },
      { kind: "number", name: "number", label: "Number" },
      { kind: "time", name: "time", label: "Time" },
      { kind: "select", name: "select", label: "Select", options },
      { kind: "toggle", name: "toggle", label: "Toggle" },
      { kind: "choice", name: "choice", label: "Choice", options },
      { kind: "multiChoice", name: "multiChoice", label: "Several", options },
      {
        kind: "list",
        name: "list",
        label: "List",
        itemLabel: "Item",
        itemFields: [{ kind: "text", name: "words", label: "Words" }],
      },
    ];
    function Host({ state }: { readonly state: object }) {
      const form = useForm(
        {
          fields: kinds.map((field) => ({ ...field, ...state }) as FormField),
          schema: z.unknown(),
          toModel: (values) => values,
        },
        { text: "", number: "", time: "", select: "s", choice: "s", multiChoice: [], list: [] },
      );
      return <Form form={form} />;
    }
    for (const help of [{}, { help: "What it does." }]) {
      render(<Host state={{ disabled: true, disabledReason: why, ...help }} />);
      for (const { name } of kinds) {
        const row = document.querySelector(`[data-field="${name}"]`);
        const shown = shownReasonsIn(row);
        expect(
          shown.map((each) => each.textContent),
          name,
        ).toEqual([why]);
        const line = shown[0]?.closest("[id]");
        expect(row?.querySelector(`[aria-describedby~="${line?.id}"]`), name).not.toBeNull();
      }
      expect(screen.queryByText("What it does.")).toBeNull();
      cleanup();
    }
    render(<Host state={{ help: "What it does." }} />);
    expect(screen.getAllByText("What it does.")).toHaveLength(kinds.length);
    expect(document.querySelector('[data-slot="disabled-reason"]')).toBeNull();
  });

  it("puts every field's label above it, in one column, short and wide alike (UR-4, #1757)", () => {
    function Host() {
      const state = useForm(
        {
          fields: [
            { kind: "text", name: "email", label: "Email address", width: "sm" },
            { kind: "text", name: "address", label: "Address", multiline: true },
            { kind: "select", name: "size", label: "Size", options: [{ label: "S", value: "s" }] },
          ],
          schema: z.unknown(),
          toModel: (values) => values,
        },
        { size: "s" },
      );
      return <Form form={state} />;
    }
    render(<Host />);
    for (const name of ["email", "address", "size"]) {
      const row = document.querySelector<HTMLElement>(`[data-field="${name}"]`);
      expect(row?.className).not.toContain("grid-cols");
      const label = row?.querySelector("label");
      const control = row?.querySelector("input, textarea, select, button");
      // The label first, then the control under it.
      expect(label?.compareDocumentPosition(control as Node)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it("marks a field that may be left empty from its checks, unless it says otherwise (UR-4, #1757)", () => {
    const checked = z.object({
      name: z.string().min(1),
      phone: z.string().optional(),
      code: z.string(),
      size: z.string(),
    });
    function Host() {
      const state = useForm(
        {
          fields: [
            { kind: "text", name: "name", label: "Name" },
            { kind: "text", name: "phone", label: "Phone" },
            // Its own check refuses it empty, though the schema doesn't.
            {
              kind: "text",
              name: "code",
              label: "Code",
              validate: (text) => (text === "" ? "Type a code" : undefined),
            },
            // Needed by what another field holds, which the check of its emptying can't see.
            { kind: "text", name: "note", label: "Note", optional: false },
            { kind: "number", name: "port", label: "Port", optional: true },
            // Fixed: not one to leave empty or fill in, though its schema allows empty.
            {
              kind: "text",
              name: "slug",
              label: "File name",
              disabled: true,
              disabledReason: reason("shell.disabled.layoutLocked"),
            },
            // A choice always holds one.
            { kind: "select", name: "size", label: "Size", options: [{ label: "S", value: "s" }] },
          ],
          schema: checked,
          toModel: ({ phone, ...values }) => ({
            ...values,
            ...(phone === "" ? {} : { phone }),
          }),
        },
        { name: "Riverside", phone: "", code: "A1", note: "", port: "", slug: "", size: "s" },
      );
      return <Form form={state} />;
    }
    render(<Host />);
    const labels = [...document.querySelectorAll("[data-field] label")].map(
      (label) => label.textContent,
    );
    expect(labels).toEqual([
      "Name",
      "Phone (optional)",
      "Code",
      "Note",
      "Port (optional)",
      "File name",
      "Size",
    ]);
    // In the label, so it's part of the field's name.
    expect(screen.getByRole("textbox", { name: "Phone (optional)" })).toBeDefined();
  });

  it("names each image choice by its whole file name, on one line, its box filled as it loads (#1452)", () => {
    const names = ["riverside-terrace-breakfast.jpg", "menu.v2.final.png", ".hidden", "logo.png"];
    function Host() {
      const state = useForm(
        {
          fields: [
            {
              kind: "imageChoice",
              name: "logo",
              label: "Logo",
              noneLabel: "None",
              options: names.map((name) => ({
                value: name,
                label: name,
                thumbnail: `test://${name}`,
              })),
            },
          ],
          schema: z.unknown(),
          toModel: (values) => values,
        },
        {},
      );
      return <Form form={state} />;
    }
    render(<Host />);

    for (const name of names) {
      const radio = screen.getByRole("radio", { name });
      const label = radio.closest("label");
      // Never broken across lines: the start is cut, the extension kept.
      expect(label?.innerHTML).not.toContain("break-all");
      expect(label?.querySelector(".truncate")).not.toBeNull();
      expect(label?.querySelector("img")?.className).toContain("bg-input");
    }
    // The none choice is words, not a file's name: it wraps as words do.
    expect(screen.getByRole("radio", { name: "None" })).toHaveProperty("checked", true);
  });

  it("gives a text field that checks what's typed its kind of text and its limit too", () => {
    function Host() {
      const state = useForm(
        {
          fields: [
            {
              kind: "text",
              name: "email",
              label: "Email",
              inputType: "email",
              maxLength: 20,
              validate: (text) => (text.includes("@") ? undefined : "Use an email address"),
            },
          ],
          schema: z.unknown(),
          toModel: (values) => values,
        },
        { email: "" },
      );
      return <Form form={state} />;
    }
    render(<Host />);

    const email = screen.getByRole("textbox", { name: "Email" });
    expect(email.getAttribute("type")).toBe("email");
    expect(email.getAttribute("maxlength")).toBe("20");
  });

  it("gives a password field a button that shows what was typed, checked or not (#1735)", async () => {
    function Host() {
      const state = useForm(
        {
          fields: [
            { kind: "text", name: "password", label: "Password", inputType: "password" },
            {
              kind: "text",
              name: "token",
              label: "Token",
              inputType: "password",
              secret: "token",
              validate: (text) => (text === "" ? "Paste a token" : undefined),
            },
          ],
          schema: z.unknown(),
          toModel: (values) => values,
        },
        { password: "", token: "" },
      );
      return <Form form={state} />;
    }
    render(<Host />);
    const user = userEvent.setup({ delay: null });
    const password = screen.getByLabelText<HTMLInputElement>("Password (optional)");
    const token = screen.getByLabelText<HTMLInputElement>("Token");
    expect([password.type, token.type]).toEqual(["password", "password"]);

    await user.click(screen.getByRole("button", { name: "Show password" }));
    await user.click(screen.getByRole("button", { name: "Show token" }));
    expect([password.type, token.type]).toEqual(["text", "text"]);
  });
});

describe("an empty field's message (#1737)", () => {
  it("names the field, as it's shown, in quotes", async () => {
    function Host() {
      const state = useForm(
        {
          fields: [
            { kind: "text", name: "host", label: "Host" },
            { kind: "text", name: "user", label: "User name" },
          ],
          schema: z.object({
            host: z.string().min(1, t("form.error.empty")),
            user: z.string().min(1, t("form.error.empty")),
          }),
          toModel: (values) => values,
        },
        { host: "", user: "" },
      );
      return (
        <>
          <Form form={state} />
          <button type="button" onClick={() => state.submit()}>
            Save
          </button>
        </>
      );
    }
    render(<Host />);
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("Fill in “Host”.")).toBeTruthy();
    expect(screen.getByText("Fill in “User name”.")).toBeTruthy();
  });
});

describe("FormDialog (2.21, B4)", () => {
  /** The form in a dialog, as `FormDialog` draws it. */
  const dialog = (form: FormSpec<Values, z.infer<typeof schema>> = spec) => {
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={form}
        initial={initial}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    return userEvent.setup({ delay: null });
  };

  it("shows no problem when the field is left for Cancel or the X, as the dialog goes (#1756)", async () => {
    for (const way of ["Cancel", "Close"]) {
      const user = dialog();
      await user.clear(screen.getByRole("textbox", { name: "Site name" }));
      // The pointer pressed on the way out takes the focus from the field first.
      await user.pointer({
        keys: "[MouseLeft>]",
        target: screen.getAllByRole("button", { name: way }).at(-1) as Element,
      });
      expect(screen.queryByText("Give it a name"), way).toBeNull();
      cleanup();
    }
  });

  it("shows no problem when Esc is pressed in a field, asking first or closing (#1756)", async () => {
    const user = dialog();
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    // A change to throw away: "Discard your changes?" takes the focus, over the dialog.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog", { name: "Discard your changes?" })).toBeTruthy();
    expect(screen.queryByText("Give it a name")).toBeNull();
    // Kept: back in the field, still nothing until it's left.
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));
    expect(screen.queryByText("Give it a name")).toBeNull();
  });

  it("shows every problem when a held Save is tried, by Enter in a field or its click (#1756)", async () => {
    for (const how of ["Enter", "click"]) {
      const onSave = vi.fn();
      render(
        <FormDialog
          open
          title="Site Settings"
          confirm="Save"
          spec={{
            ...spec,
            holdSave: (_values, problems) => problems.length > 0 && reason("form.held.noName"),
          }}
          initial={{ ...initial, value: "" }}
          onSave={onSave}
          onCancel={vi.fn()}
        />,
      );
      const user = userEvent.setup({ delay: null });
      const name = screen.getByRole("textbox", { name: "Site name" });
      await user.clear(name);
      if (how === "Enter") await user.keyboard("{Enter}");
      else await user.click(screen.getByRole("button", { name: "Save" }));
      // Nothing sent, but not silence (ui-rules 9.3): every problem, the footer's why, and the
      // first problem focused.
      expect(onSave, how).not.toHaveBeenCalled();
      expect(screen.getByText("Give it a name"), how).toBeTruthy();
      expect(screen.getByRole("alert").textContent, how).toBe(t("ui.form.fixErrors"));
      expect(name.getAttribute("aria-invalid"), how).toBe("true");
      await waitFor(() => expect(document.activeElement, how).toBe(name));
      cleanup();
    }
  });

  it("marks every problem a refused Save points to, one about a whole item on its row (#2612, #2629)", async () => {
    type Hours = { readonly hours: readonly { id: string; opens: string; closes: string }[] };
    // A problem about the item itself, which has two fields: it doesn't say which.
    const hoursSpec: FormSpec<Hours, Hours> = {
      fields: [
        {
          kind: "list",
          name: "hours",
          label: "Opening hours",
          itemLabel: "Hours",
          addLabel: "Add Hours",
          removeLabel: (name) => `Remove ${name}`,
          itemFields: [
            { kind: "text", name: "opens", label: "Opens" },
            { kind: "text", name: "closes", label: "Closes" },
          ],
        },
      ],
      schema: {
        "~standard": {
          validate: () => ({ issues: [{ path: ["hours", 0], message: "These hours overlap" }] }),
        },
      },
      toModel: (values) => values,
    };
    const onSave = vi.fn();
    render(
      <FormDialog
        open
        title="Contact"
        confirm="Save"
        spec={hoursSpec}
        initial={{ hours: [{ id: "a", opens: "09:00", closes: "17:00" }] }}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.setup({ delay: null }).click(screen.getByRole("button", { name: "Save" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(t("ui.form.fixErrors"));
    // Once, under the item's row, which is marked and takes the focus: not above the fields.
    expect(screen.getAllByText("These hours overlap")).toHaveLength(1);
    expect(document.querySelector("[data-form-problems]")).toBeNull();
    const row = rowOf("a");
    expect(marked("a")).toBe(true);
    expect(row.getAttribute("aria-describedby")).toBe(screen.getByText("These hours overlap").id);
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("says a text too long itself, from the schema's limit, before the form's own reason (#2231)", async () => {
    const holdSave = vi.fn((_values: Values, problems: readonly unknown[]) =>
      problems.length > 0 ? reason("form.held.noName") : false,
    );
    const user = dialog({ ...spec, holdSave });
    const save = screen.getByRole("button", { name: "Save" });
    await user.click(screen.getByRole("tab", { name: "Contact" }));
    await user.type(screen.getByRole("textbox", { name: /^Phone/ }), "0123456789");
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(save.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "“Phone” is too long: shorten it to 5 characters or fewer.",
    );
    // Its own reason is the form's for the rest.
    await user.clear(screen.getByRole("textbox", { name: /^Phone/ }));
    await user.click(screen.getByRole("tab", { name: "General" }));
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    expect(document.getElementById(save.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "No name yet: type one first.",
    );
  });

  it("keeps a held Save off, saying why, until the values can be saved (#1756)", async () => {
    const user = dialog({
      ...spec,
      holdSave: (_values, problems) => problems.length > 0 && reason("form.held.noName"),
    });
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBe("false");
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(save.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "No name yet: type one first.",
    );
    await user.type(screen.getByRole("textbox", { name: "Site name" }), "Rosa");
    expect(save.getAttribute("aria-disabled")).toBe("false");
  });

  it("saves with the groups that changed, or shows what to fix and stays open", async () => {
    const onSave = vi.fn();
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={spec}
        initial={initial}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });

    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Give it a name")).toBeTruthy();

    await user.type(screen.getByRole("textbox", { name: "Site name" }), "Ana");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(
      { name: "Ana", open: false, service: "formspree", value: "x1" },
      { groups: ["general"], fields: new Set(["name"]), opened: initial },
    );
  });

  it("tells whether a value differs from where it started, as it opens and as that changes (#3126)", async () => {
    const onChanged = vi.fn();
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={spec}
        initial={initial}
        onSave={vi.fn()}
        onChanged={onChanged}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const name = screen.getByRole("textbox", { name: "Site name" });
    expect(onChanged.mock.calls).toEqual([[false]]);
    await user.type(name, "ab");
    await user.type(name, "{Backspace}{Backspace}");
    expect(onChanged.mock.calls).toEqual([[false], [true], [false]]);
  });

  it("asks before Esc throws a change away, closes at once without one, and Cancel never asks (#1439)", async () => {
    const onCancel = vi.fn();
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={spec}
        initial={initial}
        onSave={vi.fn()}
        onCancel={onCancel}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const question = () => screen.queryByRole("alertdialog", { name: "Discard your changes?" });

    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledOnce();
    expect(question()).toBeNull();

    await user.type(screen.getByRole("textbox", { name: "Site name" }), "s");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    expect(onCancel).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(question()).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("holds what's positioned in its fields in its scroll areas, so the dialog never scrolls too (#1437)", () => {
    // The dialog is `fixed`: an unpositioned scroll area would leave a picture field's hidden
    // inputs to it, stretching its own scroll from below its edge.
    const headed = {
      ...spec,
      groups: (spec.groups ?? []).map((group) => ({ ...group, heading: "This site" })),
    };
    render(
      <FormDialog
        open
        size="xl"
        title="Site Settings"
        confirm="Save"
        spec={headed}
        initial={initial}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const dialog = screen.getByRole("dialog");
    for (const slot of ["form-fields", "form-section"]) {
      const area = dialog.querySelector(`[data-slot="${slot}"]`);
      expect(area?.classList.contains("overflow-y-auto"), slot).toBe(true);
      expect(area?.classList.contains("relative"), slot).toBe(true);
    }
  });

  it("says why Save didn't beside the buttons, read out at once, its first problem focused (#1441)", async () => {
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={spec}
        initial={initial}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const name = screen.getByRole("textbox", { name: "Site name" });
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save" }));

    // In the buttons' row, so it adds no height above them and moves nothing under the pointer.
    const alert = screen.getByRole("alert");
    expect(alert.closest('[data-slot="dialog-footer"]')).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it("keeps a line for each field's error with reserveErrorRoom, none for an on/off field (#1441)", async () => {
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={{ ...spec, reserveErrorRoom: true }}
        initial={initial}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const room = (field: string) =>
      screen.getByRole("dialog").querySelector(`[data-field="${field}"] [data-slot="error-room"]`);
    // The General tab: the site's name, and Show a button, an on/off field.
    expect(room("name")).not.toBeNull();
    expect(room("open")).toBeNull();
    expect(room("name")?.getAttribute("aria-hidden")).toBe("true");

    const user = userEvent.setup({ delay: null });
    await user.clear(screen.getByRole("textbox", { name: "Site name" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    // The error takes the line it kept.
    expect(screen.getByText("Give it a name")).toBeTruthy();
    expect(room("name")).toBeNull();
  });

  it("keeps the most room its fields have taken with keepHeight, through a resize, cut to what fits (#1441, #1715)", () => {
    let report: (height: number) => void = () => undefined;
    class Observer {
      constructor(
        callback: (entries: readonly { borderBoxSize: { blockSize: number }[] }[]) => void,
      ) {
        // The laid-out size, as a zoomed-in dialog's bounding box isn't.
        report = (height) => callback([{ borderBoxSize: [{ blockSize: height }] }]);
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", Observer);
    try {
      render(
        <FormDialog
          open
          title="Link"
          confirm="Save"
          spec={spec}
          initial={initial}
          keepHeight
          onSave={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      const fields = () =>
        screen.getByRole("dialog").querySelector<HTMLElement>('[data-slot="form-fields"]');
      act(() => report(200));
      expect(fields()?.style.minHeight).toBe("200px");
      // Fewer fields: it keeps its height. More: it grows.
      act(() => report(120));
      expect(fields()?.style.minHeight).toBe("200px");
      act(() => report(260));
      expect(fields()?.style.minHeight).toBe("260px");
      // A resized window keeps it, so no choice shows it shorter or taller after it (#1715): here,
      // the page isn't laid out, so nothing says it no longer fits.
      act(() => window.dispatchEvent(new Event("resize")));
      expect(fields()?.style.minHeight).toBe("260px");
      act(() => report(150));
      expect(fields()?.style.minHeight).toBe("260px");

      // A window too short for it cuts it to what fits: the dialog's greatest height, 250 px, less
      // the rest of it (its content's 330 px and its two 1 px edges, less the fields' 260 px).
      const style = window.getComputedStyle;
      const laidOut = [
        vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
          element.getAttribute("role") === "dialog"
            ? ({
                maxHeight: "250px",
                borderTopWidth: "1px",
                borderBottomWidth: "1px",
              } as CSSStyleDeclaration)
            : style(element, pseudo),
        ),
        vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(330),
        vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(260),
      ];
      act(() => window.dispatchEvent(new Event("resize")));
      for (const spy of laidOut) spy.mockRestore();
      expect(fields()?.style.minHeight).toBe("178px");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("draws a help link beside the title, and one for each section that has one (5.4b)", async () => {
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={spec}
        initial={initial}
        help={<button type="button">Help: Site Settings</button>}
        groupHelp={(group) =>
          group === "contact" ? <button type="button">Help: Contact</button> : null
        }
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    expect(screen.getByRole("button", { name: "Help: Site Settings" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Help: Contact" })).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Contact" }));
    expect(screen.getByRole("button", { name: "Help: Contact" })).toBeTruthy();
  });
});

describe("a list item's problem as its field is left (UR-3, #2617)", () => {
  type Links = { readonly links: readonly { id: string; name: string; url: string }[] };
  // Each link needs a name and a web address; `own` is a problem about the list itself.
  const linksSpec = (own?: string): FormSpec<Links, Links> => ({
    fields: [
      {
        kind: "list",
        name: "links",
        label: "Links",
        itemLabel: "Link",
        addLabel: "Add Link",
        removeLabel: (name) => `Remove ${name}`,
        newItem: () => ({ name: "", url: "" }),
        itemFields: [
          { kind: "text", name: "name", label: "Name" },
          { kind: "text", name: "url", label: "Address" },
        ],
      },
    ],
    schema: {
      "~standard": {
        validate: (value) => {
          const links = (value as Links).links;
          const issues = [
            ...(own === undefined ? [] : [{ path: ["links"], message: own }]),
            ...links.flatMap((link, index) => [
              ...(link.name === "" ? [{ path: ["links", index, "name"], message: "Name it" }] : []),
              ...(link.url.startsWith("https://")
                ? []
                : [{ path: ["links", index, "url"], message: "Use a web address" }]),
            ]),
          ];
          return issues.length === 0 ? { value: value as Links } : { issues };
        },
      },
    },
    toModel: (values) => values,
  });
  const shop = { id: "a", name: "Shop", url: "https://shop.example" };
  const blog = { id: "b", name: "Blog", url: "blog" };

  const setUpLinks = (links: Links["links"], own?: string) => {
    render(
      <FormDialog
        open
        title="Links"
        confirm="Save"
        spec={linksSpec(own)}
        initial={{ links }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    return userEvent.setup({ delay: null });
  };
  const openRow = async (user: ReturnType<typeof userEvent.setup>, id: string) => {
    await user.click(rowOf(id));
  };

  it("shows a changed field's problem as the focus leaves it for the next in its item", async () => {
    const user = setUpLinks([shop]);
    await openRow(user, "a");
    const address = screen.getByLabelText("Address");
    await user.clear(address);
    await user.type(address, "shop");
    expect(screen.queryByText("Use a web address")).toBeNull();

    // Back to its name, in the same item: the focus is still in the list. Left by a press, it
    // shows once the press is over.
    await user.click(screen.getByLabelText("Name"));

    expect(await screen.findByText("Use a web address")).toBeTruthy();
    expect(address.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows nothing for an item's field that started wrong and is left unchanged", async () => {
    const user = setUpLinks([shop, blog]);
    await openRow(user, "b");
    await user.click(screen.getByLabelText("Address"));
    await user.tab();

    expect(screen.queryByText("Use a web address")).toBeNull();
  });

  it("shows a new item's empty field once it's left, and none of its fields not reached", async () => {
    const user = setUpLinks([shop]);
    await user.click(screen.getByRole("button", { name: "Add Link" }));
    expect(screen.queryByText("Name it")).toBeNull();

    await user.click(screen.getByLabelText("Name"));
    await user.click(screen.getByRole("dialog"));

    expect(await screen.findByText("Name it")).toBeTruthy();
    expect(screen.queryByText("Use a web address")).toBeNull();
  });

  it("doesn't count an item moved as changed: its fields that started wrong stay quiet", async () => {
    const user = setUpLinks([shop, blog]);
    await user.click(screen.getByRole("button", { name: /Move .*Blog.* up/ }));
    await openRow(user, "b");
    await user.click(screen.getByLabelText("Address"));
    await user.tab();

    expect(screen.queryByText("Use a web address")).toBeNull();
  });

  it("shows a problem about a whole item once one of its fields is changed and left", async () => {
    type Hours = { readonly hours: readonly { id: string; opens: string; closes: string }[] };
    const hoursSpec: FormSpec<Hours, Hours> = {
      fields: [
        {
          kind: "list",
          name: "hours",
          label: "Opening hours",
          itemLabel: "Hours",
          addLabel: "Add Hours",
          removeLabel: (name) => `Remove ${name}`,
          itemFields: [
            { kind: "text", name: "opens", label: "Opens" },
            { kind: "text", name: "closes", label: "Closes" },
          ],
        },
      ],
      schema: {
        "~standard": {
          validate: (value) => {
            const [first] = (value as Hours).hours;
            return first !== undefined && first.opens >= first.closes
              ? { issues: [{ path: ["hours", 0], message: "These hours overlap" }] }
              : { value: value as Hours };
          },
        },
      },
      toModel: (values) => values,
    };
    render(
      <FormDialog
        open
        title="Hours"
        confirm="Save"
        spec={hoursSpec}
        initial={{ hours: [{ id: "a", opens: "09:00", closes: "17:00" }] }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await openRow(user, "a");
    const opens = screen.getByLabelText("Opens");
    await user.clear(opens);
    await user.type(opens, "18:00");
    expect(screen.queryByText("These hours overlap")).toBeNull();

    await user.click(screen.getByLabelText("Closes"));

    expect(await screen.findByText("These hours overlap")).toBeTruthy();
  });

  it("keeps open what the click that left an item opened, then opens the first at fault on Save", async () => {
    const user = setUpLinks([shop, { id: "c", name: "Cafe", url: "https://cafe.example" }]);
    const expanded = () =>
      [...document.querySelectorAll<HTMLElement>("[data-list-row]")].map((row) => [
        row.dataset.listRow,
        row.getAttribute("aria-expanded"),
      ]);
    await openRow(user, "a");
    const address = screen.getByLabelText("Address");
    await user.clear(address);
    await user.type(address, "shop");

    // Left by a press on another item's row: that item opens, and the one left stays closed,
    // its problem under its row.
    await openRow(user, "c");
    expect(await screen.findByText("Use a web address")).toBeTruthy();
    expect(expanded()).toEqual([
      ["a", "false"],
      ["c", "true"],
    ]);

    // A Save shows every problem: the first item at fault opens, its problem by its field.
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(expanded()).toEqual([
      ["a", "true"],
      ["c", "false"],
    ]);
    expect(screen.getByLabelText("Address").getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a choice's problem in an item as it's made, with no leaving", async () => {
    type Plans = { readonly plans: readonly { id: string; size: string }[] };
    const plansSpec: FormSpec<Plans, Plans> = {
      fields: [
        {
          kind: "list",
          name: "plans",
          label: "Plans",
          itemLabel: "Plan",
          addLabel: "Add Plan",
          removeLabel: (name) => `Remove ${name}`,
          itemFields: [
            {
              kind: "select",
              name: "size",
              label: "Size",
              options: [
                { label: "Small", value: "s" },
                { label: "Large", value: "l" },
              ],
            },
          ],
        },
      ],
      schema: {
        "~standard": {
          validate: (value) =>
            (value as Plans).plans.some((plan) => plan.size === "l")
              ? { issues: [{ path: ["plans", 0, "size"], message: "Large isn't offered yet" }] }
              : { value: value as Plans },
        },
      },
      toModel: (values) => values,
    };
    render(
      <FormDialog
        open
        title="Plans"
        confirm="Save"
        spec={plansSpec}
        initial={{ plans: [{ id: "a", size: "s" }] }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await openRow(user, "a");
    const size = screen.getByRole("combobox", { name: "Size" });
    await user.selectOptions(size, "l");

    expect(await screen.findByText("Large isn't offered yet")).toBeTruthy();
    expect(size).toBe(document.activeElement);
  });

  it("brings a problem about the list itself into view after a Save, as it can't be focused", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    onTestFinished(() => scrolled.mockRestore());
    const user = setUpLinks([shop], "Too many links");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("Too many links")).toBeTruthy();
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    const brought = scrolled.mock.contexts.at(-1) as Element;
    expect(brought.getAttribute("data-field")).toBe("links");
  });
});

describe("a problem about a whole item, on its row (#2629)", () => {
  type Hours = {
    readonly hours: readonly { id: string; opens: string; closes: string }[];
    readonly note: string;
  };
  const OVERLAP = "These hours overlap the ones above.";
  // Each item's hours start once the ones above close, and the item must say when it opens; a
  // note after the list must be filled in.
  const hoursSpec: FormSpec<Hours, Hours> = {
    fields: [
      {
        kind: "list",
        name: "hours",
        label: "Opening hours",
        itemLabel: "Hours",
        addLabel: "Add Hours",
        removeLabel: (name) => `Remove ${name}`,
        itemFields: [
          { kind: "text", name: "opens", label: "Opens" },
          { kind: "text", name: "closes", label: "Closes" },
        ],
      },
      { kind: "text", name: "note", label: "Note" },
    ],
    schema: {
      "~standard": {
        validate: (value) => {
          const { hours, note } = value as Hours;
          const issues = [
            ...hours.flatMap((each, index) => {
              if (each.opens === "") {
                return [{ path: ["hours", index, "opens"], message: "Say when it opens" }];
              }
              const above = hours[index - 1];
              return above !== undefined && each.opens < above.closes
                ? [{ path: ["hours", index], message: OVERLAP }]
                : [];
            }),
            ...(note === "" ? [{ path: ["note"], message: "Add a note" }] : []),
          ];
          return issues.length === 0 ? { value: value as Hours } : { issues };
        },
      },
    },
    toModel: (values) => values,
  };
  const weekdays = { id: "weekdays", opens: "09:00", closes: "17:00" };
  const friday = { id: "friday", opens: "16:00", closes: "20:00" };

  const save = async (hours: Hours["hours"], note = "Closed on holidays") => {
    render(
      <FormDialog
        open
        title="Opening Hours"
        confirm="Save"
        spec={hoursSpec}
        initial={{ hours, note }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Save" }));
    return user;
  };

  it("marks the item's row, says why under it, and focuses it after a Save", async () => {
    await save([weekdays, friday]);

    expect(screen.getByRole("alert").textContent).toBe(t("ui.form.fixErrors"));
    expect(marked("friday")).toBe(true);
    expect(marked("weekdays")).toBe(false);
    expect(document.querySelector("[data-form-problems]")).toBeNull();
    expect(rowOf("friday").getAttribute("aria-describedby")).toBe(screen.getByText(OVERLAP).id);
    await waitFor(() => expect(document.activeElement).toBe(rowOf("friday")));
  });

  it("clears the row's mark once a change ends the problem, with no second Save", async () => {
    const user = await save([weekdays, friday]);
    // The first item at fault opened on Save: its fields are there to change.
    const opens = screen.getByLabelText("Opens");
    await user.clear(opens);
    await user.type(opens, "17:00");

    expect(screen.queryByText(OVERLAP)).toBeNull();
    expect(marked("friday")).toBe(false);
  });

  it("focuses a field at fault that comes before the item's row", async () => {
    // The first item's Opens is empty, and the second overlaps it: the first opens on Save.
    await save([{ id: "early", opens: "", closes: "10:00" }, { ...weekdays }]);

    expect(marked("early")).toBe(true);
    expect(marked("weekdays")).toBe(true);
    const opens = screen.getByLabelText("Opens");
    expect(opens.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(opens));
  });

  it("focuses the item's row when it comes before a field at fault", async () => {
    await save([weekdays, friday], "");

    expect(screen.getByLabelText("Note").getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(rowOf("friday")));
  });
});

describe("FormPane (#1456)", () => {
  /** The pane as a step of another dialog, whose Esc closes it. */
  const setUpPane = () => {
    const onBack = vi.fn();
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
        <DialogContent className="flex flex-col">
          <FormPane
            title="Publish to your web host"
            confirm="Save"
            spec={spec}
            initial={initial}
            onSave={onSave}
            onBack={onBack}
          />
        </DialogContent>
      </Dialog>,
    );
    return { onBack, onSave, onClose, user: userEvent.setup({ delay: null }) };
  };
  const question = () => screen.queryByRole("alertdialog", { name: "Discard your changes?" });

  it("names the dialog it's drawn in, focuses its first field, and ends with Back then Save", () => {
    setUpPane();

    expect(screen.getByRole("dialog", { name: "Publish to your web host" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Site name" }));
    const footer = screen.getByRole("button", { name: "Save" }).parentElement;
    const buttons = [...(footer?.querySelectorAll("button") ?? [])].map((each) => each.textContent);
    expect(buttons).toEqual(["Back", "Save"]);
    // Back isn't a way out: the dialog stays open.
    expect(screen.getByRole("button", { name: "Back" }).hasAttribute("data-way-out")).toBe(false);
  });

  it("goes back at once with nothing changed, and asks first with a change", async () => {
    const { onBack, user } = setUpPane();

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledOnce();
    expect(question()).toBeNull();

    await user.type(screen.getByRole("textbox", { name: "Site name" }), "s");
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(question()).not.toBeNull();
    expect(onBack).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("saves as a form dialog does, and Esc asks before closing the whole dialog", async () => {
    const { onSave, onClose, onBack, user } = setUpPane();

    await user.type(screen.getByRole("textbox", { name: "Site name" }), "s");
    await user.keyboard("{Escape}");
    expect(question()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledOnce();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onBack).not.toHaveBeenCalled();
  });
});

describe("a save under way (#2522)", () => {
  /** A form dialog whose saves wait on `onSave`'s answer. */
  const saving = (onSave: () => FormSaveReturn) => {
    render(
      <FormDialog
        open
        title="Site Settings"
        confirm="Save"
        spec={spec}
        initial={initial}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );
    return userEvent.setup({ delay: null });
  };
  const save = () => screen.getByRole("button", { name: "Save" });

  it("sends one save for a double-click, or Enter pressed twice, until it's answered", async () => {
    let answer = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    const user = saving(onSave);

    await user.dblClick(save());
    await user.type(screen.getByRole("textbox", { name: "Site name" }), "{Enter}{Enter}");
    expect(onSave).toHaveBeenCalledOnce();

    await act(async () => answer());
    await user.click(save());
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("lets Save be pressed again once a save fails", async () => {
    let fail = () => {};
    const onSave = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          fail = () => reject(new Error("refused"));
        }),
    );
    const user = saving(onSave);

    await user.click(save());
    await act(async () => fail());
    await user.click(save());
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("shows Save busy after a second, never off, its name kept", async () => {
    vi.useFakeTimers();
    try {
      saving(() => new Promise<void>(() => {}));
      fireEvent.click(save());
      expect(save().getAttribute("aria-busy")).toBe("false");
      act(() => vi.advanceTimersByTime(1_000));
      expect(save().getAttribute("aria-busy")).toBe("true");
      expect(save().getAttribute("aria-disabled")).toBeNull();
      expect(save().querySelector("svg")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes at once for a save that waits on nothing, and saves each time", async () => {
    const onSave = vi.fn();
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <FormDialog
            open={open}
            title="Site Settings"
            confirm="Save"
            spec={spec}
            initial={initial}
            onSave={() => {
              onSave();
              setOpen(false);
            }}
            onCancel={() => setOpen(false)}
          />
        </>
      );
    }
    render(<Host />);
    const user = userEvent.setup({ delay: null });

    await user.click(save());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(save());
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});

describe("a form's list (2.21, PH2-13)", () => {
  it("adds, edits and removes items, with each item's problem by its field", async () => {
    const schema = z.object({
      profiles: z.array(z.object({ url: z.url("Use a web address") })),
    });
    function Host() {
      const state = useForm(
        {
          fields: [
            {
              kind: "list",
              name: "profiles",
              label: "Social profiles",
              itemLabel: "Profile",
              addLabel: "Add a profile",
              removeLabel: (name) => `Remove ${name}`,
              itemFields: [{ kind: "text", name: "url", label: "Profile address" }],
              newItem: () => ({ url: "" }),
            },
          ],
          schema,
          toModel: (values) => ({
            profiles: (values.profiles as { url: string }[]).map(({ url }) => ({ url })),
          }),
        },
        { profiles: [{ id: "a", url: "https://instagram.com/rosas" }] },
      );
      return (
        <>
          <Form form={state} />
          <button type="button" onClick={() => state.submit()}>
            Save
          </button>
        </>
      );
    }
    render(<Host />);
    const user = userEvent.setup({ delay: null });

    // The added profile opens, the first stays closed.
    await user.click(screen.getByRole("button", { name: "Add a profile" }));
    const address = () => screen.getByRole("textbox", { name: "Profile address" });
    await user.type(address(), "rosas");
    await user.click(screen.getByRole("button", { name: "rosas" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    // The item with the problem opens, the problem by its field.
    expect(address().getAttribute("aria-invalid")).toBe("true");
    expect(address().getAttribute("aria-describedby")).toBe(
      screen.getByText("Use a web address").id,
    );
    // Closed, it shows the problem under its row.
    const row = screen.getByRole("button", { name: "rosas" });
    await user.click(row);
    expect(screen.queryByRole("textbox", { name: "Profile address" })).toBeNull();
    expect(row.getAttribute("aria-describedby")).toBe(screen.getByText("Use a web address").id);
    // An item at fault is marked, a field's problem as well as one with the whole item (#2629).
    expect(row.closest("li")?.className).toContain("border-destructive");
    expect(
      screen.getByRole("button", { name: "https://instagram.com/rosas" }).closest("li")?.className,
    ).toContain("border-border");
    // Each row's remove button carries the row's name, so the two are told apart (#1736).
    expect(
      screen
        .getAllByRole("button", { name: /^Remove / })
        .map((button) => button.getAttribute("aria-label") ?? button.textContent),
    ).toEqual(["Remove https://instagram.com/rosas", "Remove rosas"]);
    await user.click(screen.getByRole("button", { name: "Remove rosas" }));
    expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(1);
    expect(screen.queryByText("Use a web address")).toBeNull();
  });

  it("names each row's Move and Delete buttons by the row, a long one cut short (#1934)", async () => {
    const long = `What we ask: ${"a really long answer ".repeat(5)}`.trim();
    function Host() {
      const state = useForm(
        {
          fields: [
            {
              kind: "list",
              name: "questions",
              label: "Questions",
              itemLabel: "Question",
              itemFields: [{ kind: "text", name: "title", label: "Question" }],
              newItem: () => ({ title: "" }),
            },
          ],
          schema: z.object({ questions: z.array(z.object({ title: z.string() })) }),
          toModel: (values) => ({ questions: values.questions as { title: string }[] }),
        },
        {
          questions: [
            { id: "a", title: "Opening hours" },
            { id: "b", title: long },
          ],
        },
      );
      return <Form form={state} />;
    }
    render(<Host />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Add Question" }));

    const names = screen
      .getAllByRole("button", { name: /^(Move|Delete) “/ })
      .map((button) => button.getAttribute("aria-label"));
    // The long row's name: its first 60 characters and "…"; the row still shows it whole.
    const cut = `${long.slice(0, 60).trimEnd()}…`;
    expect(names).toEqual([
      "Move “Opening hours” up",
      "Move “Opening hours” down",
      "Delete “Opening hours”",
      `Move “${cut}” up`,
      `Move “${cut}” down`,
      `Delete “${cut}”`,
      "Move “Question 3” up",
      "Move “Question 3” down",
      "Delete “Question 3”",
    ]);
    expect(new Set(names).size).toBe(names.length);
    expect(screen.getByRole("button", { name: long })).toBeTruthy();
  });
});

describe("a counted text (AS-1, 5.54)", () => {
  function Host({
    text,
    multiline = true,
  }: {
    readonly text: string;
    readonly multiline?: boolean;
  }) {
    const state = useForm(
      {
        fields: [
          {
            kind: "text",
            name: "brief",
            label: "Style brief",
            multiline,
            maxLength: 100,
            counted: true,
          },
        ],
        schema: z.unknown(),
        toModel: (values) => values,
      },
      { brief: text },
    );
    return <Form form={state} />;
  }

  it("says how much of its limit it uses once it nears it, and describes the field by it", () => {
    render(<Host text={"a".repeat(79)} />);
    expect(screen.queryByText(plural("form.count", 100, { length: 79 }))).toBeNull();
    // Its line is kept, so showing it moves nothing (#2773), but nothing names or reads it.
    expect(document.querySelector('[data-slot="count-room"]')?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(
      screen.getByRole("textbox", { name: /Style brief/ }).hasAttribute("aria-describedby"),
    ).toBe(false);
    cleanup();
    render(<Host text={"a".repeat(85)} />);
    const count = screen.getByText(plural("form.count", 100, { length: 85 }));
    const field = screen.getByRole("textbox", { name: /Style brief/ });
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(count.id);
  });

  it("keeps a paste longer than its limit whole, counting past it (§9.1)", () => {
    render(<Host text="" />);
    const field = screen.getByRole("textbox", { name: /Style brief/ });
    expect(field.hasAttribute("maxlength")).toBe(false);
    fireEvent.change(field, { target: { value: "a".repeat(125) } });
    expect((field as HTMLTextAreaElement).value).toHaveLength(125);
    // Over the limit in the error's colour, as the words say it.
    expect(screen.getByText(plural("form.count", 100, { length: 125 })).className).toContain(
      "text-destructive-text",
    );
  });

  it("reads out its count at 80%, 95% and over the limit, from a region there before (§8.5)", () => {
    render(<Host text="" />);
    const field = screen.getByRole("textbox", { name: /Style brief/ });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    const said = (length: number) => {
      fireEvent.change(field, { target: { value: "a".repeat(length) } });
      return status.textContent;
    };
    expect(said(79)).toBe("");
    expect(said(80)).toBe(t("form.countUsed", { percent: 80, max: 100 }));
    // The same words on each key within a step, so nothing more is read out.
    expect(said(94)).toBe(t("form.countUsed", { percent: 80, max: 100 }));
    expect(said(95)).toBe(t("form.countUsed", { percent: 95, max: 100 }));
    expect(said(100)).toBe(t("form.countUsed", { percent: 95, max: 100 }));
    expect(said(101)).toBe(t("form.countOver", { max: 100 }));
  });

  it("counts only in a text area, so a one-line field names no count that isn't there", () => {
    render(<Host text={"a".repeat(85)} multiline={false} />);
    expect(document.querySelector('[data-slot="count-room"]')).toBeNull();
    expect(screen.queryByText(plural("form.count", 100, { length: 85 }))).toBeNull();
    const field = screen.getByRole("textbox", { name: /Style brief/ });
    for (const described of field.getAttribute("aria-describedby")?.split(" ") ?? []) {
      expect(document.getElementById(described)).not.toBeNull();
    }
  });
});
