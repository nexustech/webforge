// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "../ui/tooltip.js";
import { PasswordInput, type SecretKind } from "./password-input.js";

afterEach(() => cleanup());

/** A made-up value, never a real one (#1735). */
const MADE_UP = "not-a-real-secret-1234";

function Field({ what }: { readonly what?: SecretKind }) {
  const [value, setValue] = useState("");
  return (
    <TooltipProvider>
      <label htmlFor="secret">Password</label>
      <PasswordInput
        id="secret"
        {...(what === undefined ? {} : { what })}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
      />
    </TooltipProvider>
  );
}

const field = () => screen.getByLabelText<HTMLInputElement>("Password");

describe("PasswordInput (#1735)", () => {
  it("hides what's typed, and shows it on request, its button saying which it will do", async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.type(field(), MADE_UP);
    expect(field().type).toBe("password");

    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(field().type).toBe("text");
    expect(field().value).toBe(MADE_UP);

    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field().type).toBe("password");
  });

  it("shows and hides from the keyboard, the button after its field", async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.click(field());
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show password" }));

    await user.keyboard("{Enter}");
    expect(field().type).toBe("text");
    await user.keyboard(" ");
    expect(field().type).toBe("password");
  });

  it("takes a paste, and never spell-checks or remembers what's in it", async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.click(field());
    await user.paste(MADE_UP);

    expect(field().value).toBe(MADE_UP);
    expect(field().getAttribute("spellcheck")).toBe("false");
    expect(field().getAttribute("autocomplete")).toBe("off");
    // The value goes into no name, tooltip or text: only the field holds it.
    const button = screen.getByRole("button", { name: "Show password" });
    expect(button.outerHTML).not.toContain(MADE_UP);
    expect(document.body.textContent).not.toContain(MADE_UP);
  });

  it("says what it holds: a token or a key", () => {
    render(<Field what="token" />);
    expect(screen.getByRole("button", { name: "Show token" })).toBeTruthy();
    cleanup();
    render(<Field what="key" />);
    expect(screen.getByRole("button", { name: "Show key" })).toBeTruthy();
  });

  it("starts hidden each time it's drawn", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Field />);
    await user.click(screen.getByRole("button", { name: "Show password" }));
    unmount();

    render(<Field />);
    expect(field().type).toBe("password");
  });
});
