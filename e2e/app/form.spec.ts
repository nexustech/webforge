import { editor } from "./editor.js";
import { expect, test } from "./test.js";

// The Form element (2.11): placed from the Add panel with its three starter fields, and a field
// added beside them from Suggested, each one step.

// The test takes the fixture's window (test.ts), its app launched and closed for it.

test("places a Form with its fields, and adds another field from Suggested, one step each", async ({
  page,
}) => {
  const { canvas, left, undoSteps } = editor(page);
  const item = (name: string) => left.getByRole("button", { name, exact: true });
  await left.getByRole("tab", { name: "Elements" }).click();
  await item("Form").click();

  const form = canvas.locator(".site-form-element form");
  await expect(form.locator(".site-form-field")).toHaveCount(3);
  await expect(form.getByRole("textbox", { name: "Email address" })).toHaveAttribute(
    "aria-required",
    "true",
  );
  // The Form is selected: Suggested offers its fields.
  await item("Form field").first().click();
  await expect(form.locator(".site-form-field")).toHaveCount(4);

  await left.getByRole("tab", { name: "Undo History" }).click();
  await expect(undoSteps).toHaveText(["Added Form field", "Added Form", "Opened page"]);
});
