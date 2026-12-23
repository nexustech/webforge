// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { focusIfFallen } from "./focus-fallen.js";

afterEach(() => {
  document.body.replaceChildren();
});

/** A dialog that can hold the focus, a section in it with a button, and a field beside it. */
function drawn() {
  const dialog = document.createElement("div");
  dialog.tabIndex = -1;
  const section = document.createElement("div");
  const button = document.createElement("button");
  const field = document.createElement("input");
  section.append(button);
  dialog.append(section, field);
  document.body.append(dialog);
  return { dialog, section, button, field };
}

describe("focusIfFallen (#1745, #2666)", () => {
  it("puts a focus that fell to the page on the section's first control", () => {
    const { section, button } = drawn();
    (document.activeElement as HTMLElement | null)?.blur();

    focusIfFallen(section, "button");
    expect(document.activeElement).toBe(button);
  });

  it("takes it from what holds the section, such as the dialog that kept it", () => {
    const { dialog, section, button } = drawn();
    dialog.focus();

    focusIfFallen(section, "button");
    expect(document.activeElement).toBe(button);
  });

  it("leaves it on a control the person went on to", () => {
    const { section, field } = drawn();
    field.focus();

    focusIfFallen(section, "button");
    expect(document.activeElement).toBe(field);
  });

  it("does nothing without a section or a control in it", () => {
    const { section } = drawn();
    expect(() => focusIfFallen(null, "button")).not.toThrow();
    focusIfFallen(section, "select");
    expect(document.activeElement).toBe(document.body);
  });
});
