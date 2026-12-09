// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEVICE_NAME_MAX } from "../../shared/ipc/prefs.js";
import { DeviceDialog } from "./DeviceDialog.js";

afterEach(cleanup);

function setUp() {
  const onAdd = vi.fn();
  render(<DeviceDialog open onAdd={onAdd} onCancel={vi.fn()} />);
  const add = () => screen.getByRole("button", { name: "Add Device" });
  return { onAdd, add, user: userEvent.setup({ delay: null }) };
}

describe("DeviceDialog (F-ED-25, 2.21)", () => {
  it("keeps Add off, saying why, until the device is described, then adds its size as numbers", async () => {
    const { onAdd, add, user } = setUp();
    // Off, and saying why to the pointer and the keyboard (#1756).
    expect(add().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add())).toBe("No name yet: type one first.");
    // Nothing is wrong yet with fields not typed in.
    expect(screen.queryByText("Fill in this field.")).toBeNull();

    await user.type(screen.getByRole("textbox", { name: "Name" }), " Kiosk ");
    await user.type(screen.getByRole("spinbutton", { name: "Width in pixels" }), "1080");
    await user.type(screen.getByRole("spinbutton", { name: "Height in pixels" }), "1920");
    await user.click(add());

    expect(onAdd).toHaveBeenCalledWith({ name: "Kiosk", width: 1080, height: 1920 });
  });

  it("says what's wrong with a size as it's left, in the schema's limits (#1756)", async () => {
    const { add, user } = setUp();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Kiosk");
    const width = screen.getByRole("spinbutton", { name: "Width in pixels" });
    await user.type(width, "5000");
    // Still typing: not yet.
    expect(screen.queryByText("Use 2560 or less.")).toBeNull();

    await user.tab();
    expect(width.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Use 2560 or less.")).toBeTruthy();
    expect(add().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add())).toBe(
      "A width or height is missing or out of range: use 320 to 2560 pixels.",
    );
  });

  it("says a name longer than a device's may be is too long, not that there's none (#1757)", () => {
    const { add } = setUp();
    // The field takes no more than that as it's typed; a pasted or kept name can be longer.
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "K".repeat(DEVICE_NAME_MAX + 1) },
    });
    expect(add().getAttribute("aria-disabled")).toBe("true");
    expect(describedText(add())).toBe(
      `“Name” is too long: shorten it to ${DEVICE_NAME_MAX} characters or fewer.`,
    );
  });
});
