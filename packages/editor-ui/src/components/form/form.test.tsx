import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { reason } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { descriptionsOf } from "../../testing.js";
import { Check, ErrorText, Field, TextInput } from "./form.js";

afterEach(cleanup);

describe("Field (R10)", () => {
  it("names its control, and describes it by its hint and then its error", () => {
    render(
      <Field label="Web address" hint="Where the site is published." error="Use only the address.">
        {(control) => <input {...control} />}
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "Web address" });

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(descriptionsOf(input)).toEqual([
      "Where the site is published.",
      "Use only the address.",
    ]);
  });

  it("names a group of controls by its label, for aria-labelledby", () => {
    render(
      <Field label="Alignment">
        {(_control, { labelId }) => (
          <div role="radiogroup" aria-labelledby={labelId}>
            <input type="radio" aria-label="Left" />
          </div>
        )}
      </Field>,
    );
    expect(screen.getByRole("radiogroup", { name: "Alignment" })).toBeTruthy();
  });

  it("marks nothing invalid and describes nothing without a hint or an error", () => {
    render(<Field label="Name">{(control) => <input {...control} />}</Field>);
    const input = screen.getByRole("textbox", { name: "Name" });

    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("ErrorText", () => {
  it("is read out as it comes when it's an alert, and only then (#2696)", () => {
    render(<ErrorText message="Nothing typed." />);
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();

    render(<ErrorText role="alert" message="Webforge couldn't do it. Try again." />);
    expect(screen.getByRole("alert").textContent).toBe("Webforge couldn't do it. Try again.");
  });
});

describe("TextInput (R10)", () => {
  it("reports what is typed, up to its limit, on one line or several", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <>
        <TextInput label="Name" value="" maxLength={3} onChange={onChange} />
        <TextInput label="Address" multiline value="" onChange={() => {}} />
      </>,
    );

    await user.type(screen.getByRole("textbox", { name: "Name" }), "R");
    expect(onChange).toHaveBeenLastCalledWith("R");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("maxLength", 3);
    expect(screen.getByRole("textbox", { name: "Address" }).tagName).toBe("TEXTAREA");
  });

  it("is off with why, under it in the hint's place (UR-11, #2801)", () => {
    render(
      <TextInput
        label="Name"
        hint="As people know it."
        value="Rosa's"
        onChange={() => {}}
        disabledReason={reason("shell.disabled.layoutLocked")}
      />,
    );
    const input = screen.getByRole("textbox", { name: "Name" });
    expect(input).toHaveProperty("disabled", true);
    expect(descriptionsOf(input)).toEqual([reason("shell.disabled.layoutLocked")]);
  });

  it("holds what's typed while it's read-only, keeping the focus and saying nothing (#2801)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const field = (readOnly: boolean) => (
      <TextInput label="Note" value="Soon" onChange={onChange} readOnly={readOnly} />
    );
    const { rerender } = render(field(false));
    const input = screen.getByRole("textbox", { name: "Note" });
    await user.click(input);
    rerender(field(true));
    await user.keyboard("er");
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input).toHaveProperty("disabled", false);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("Check (R10)", () => {
  it("reports a checkbox's new state", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Check label="Include a sitemap" checked={false} onChange={onChange} />);

    await user.click(screen.getByRole("checkbox", { name: "Include a sitemap" }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("is described by its hint, or off by why in the hint's place (UR-11, #2801)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const check = (off: boolean) => (
      <Check
        label="Home"
        hint="Where people arrive."
        checked
        onChange={onChange}
        disabledReason={off ? reason("quickStart.homePage.stays") : undefined}
      />
    );
    const { rerender } = render(check(false));
    const box = screen.getByRole("checkbox", { name: "Home" });
    expect(descriptionsOf(box)).toEqual(["Where people arrive."]);

    rerender(check(true));
    expect(descriptionsOf(box)).toEqual(["Every site needs its home page."]);
    await user.click(box);
    expect(onChange).not.toHaveBeenCalled();
  });
});
