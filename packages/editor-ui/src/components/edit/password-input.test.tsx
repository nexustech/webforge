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
      {/* As the assistant's Save Key does: the key kept, the field emptied (#1794). */}
      <button type="button" onClick={() => setValue("")}>
        Save Key
      </button>
    </TooltipProvider>
  );
}

const field = () => screen.getByLabelText<HTMLInputElement>("Password");
const toggle = (name = "Show password") => screen.getByRole("button", { name });

describe("PasswordInput (#1735)", () => {
  it("hides what's typed, and shows it on request, its toggle pressed while it's shown (#1794)", async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.type(field(), MADE_UP);
    expect(field().type).toBe("password");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");

    await user.click(toggle());
    expect(field().type).toBe("text");
    expect(field().value).toBe(MADE_UP);
    // One name either way: the screen reader says "pressed" itself.
    expect(toggle().getAttribute("aria-pressed")).toBe("true");

    await user.click(toggle());
    expect(field().type).toBe("password");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
  });

  it("hides again as what it holds is sent, though it stays (#3085)", async () => {
    const user = userEvent.setup();
    const drawn = (sending: boolean, value = MADE_UP) => (
      <TooltipProvider>
        <PasswordInput
          aria-label="Password"
          value={value}
          sending={sending}
          onChange={() => undefined}
        />
      </TooltipProvider>
    );
    const { rerender } = render(drawn(false));
    await user.click(toggle());
    expect(field().type).toBe("text");
    rerender(drawn(true));
    expect(field().type).toBe("password");
    expect(field().value).toBe(MADE_UP);

    // Shown while it's on its way, then taken: the next one starts hidden.
    await user.click(toggle());
    expect(field().type).toBe("text");
    rerender(drawn(false, ""));
    rerender(drawn(false, "another-made-up"));
    expect(field().type).toBe("password");
  });

  it("hides again once emptied, by Save Key or by hand, so the next value starts hidden (#1794)", async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.type(field(), MADE_UP);
    await user.click(toggle());
    expect(field().type).toBe("text");

    await user.click(screen.getByRole("button", { name: "Save Key" }));
    expect(field().type).toBe("password");
    expect(toggle().getAttribute("aria-pressed")).toBe("false");

    await user.type(field(), MADE_UP);
    expect(field().type).toBe("password");
    await user.click(toggle());
    await user.clear(field());
    expect(field().type).toBe("password");
  });

  it("shows and hides from the keyboard, the button after its field", async () => {
    const user = userEvent.setup();
    render(<Field />);
    await user.click(field());
    await user.tab();
    expect(document.activeElement).toBe(toggle());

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

  it("says what it holds: a token, a key or a passphrase (#1794)", () => {
    render(<Field what="token" />);
    expect(toggle("Show token")).toBeTruthy();
    cleanup();
    render(<Field what="key" />);
    expect(toggle("Show key")).toBeTruthy();
    cleanup();
    render(<Field what="passphrase" />);
    expect(toggle("Show passphrase")).toBeTruthy();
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
