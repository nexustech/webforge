// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type FieldRendererProps, fieldOff, finishTyping } from "@webforge/editor-ui";
import { atLevel } from "@webforge/editor-ui/simple-mode";
import { reason } from "@webforge/i18n";
import { hexToOklch } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeColorField } from "./ThemeColorField.js";

afterEach(cleanup);

const BLUE = hexToOklch("#1f6feb");

/**
 * The field showing `value`, with `warnings` and `more` of its spec, at the editor's `level`,
 * `disabled` or not, and what it reports.
 */
function setUp(
  value: unknown = BLUE,
  warnings: readonly string[] = [],
  more: Pick<FieldRendererProps<"themeColor">["field"], "code" | "suggestion"> = {},
  level: "simple" | "advanced" = "simple",
  disabled = false,
) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  const props: FieldRendererProps<"themeColor"> = {
    id: "brand",
    labelId: "brand-label",
    field: { kind: "themeColor", label: "Brand", warnings, ...more },
    value,
    onChange,
    onCommit,
    ...fieldOff(disabled ? reason("shell.disabled.layoutLocked") : undefined),
  };
  render(
    <>
      <span id="brand-label">Brand</span>
      <ThemeColorField {...props} />
    </>,
    { wrapper: atLevel(level) },
  );
  const hex = () => screen.getByRole("textbox", { name: "Brand hex code" }) as HTMLInputElement;
  return { onChange, onCommit, hex, user: userEvent.setup({ delay: null }) };
}

/** The colour picker's swatch button, named by the field's label. */
const swatch = () => screen.getByRole("button", { name: "Brand" });

/** The colour the swatch shows. */
const swatchColour = () =>
  swatch().querySelector<HTMLElement>("[data-swatch]")?.style.getPropertyValue("--swatch");

/** What the swatch is described by, as a screen reader hears it. */
const described = () =>
  (swatch().getAttribute("aria-describedby")?.split(" ") ?? []).map(
    (id) => document.getElementById(id)?.textContent,
  );

/** Opens the picker, types `hex` in its code box, runs `meanwhile`, and closes it. */
async function choose(
  user: ReturnType<typeof userEvent.setup>,
  hex: string,
  meanwhile: () => void = () => undefined,
) {
  await user.click(swatch());
  const box = screen.getByRole("textbox", { name: "Hex code" });
  await user.clear(box);
  await user.type(box, `${hex}{Enter}`);
  meanwhile();
  await user.click(swatch());
}

describe("a theme colour's field (2.3a)", () => {
  it("shows the colour's hex code, and uses one typed in once Enter is pressed", async () => {
    const { onChange, onCommit, hex, user } = setUp();
    expect(hex().value).toBe("#1f6feb");

    await user.clear(hex());
    await user.type(hex(), "B45309{Enter}");

    expect(onChange).toHaveBeenCalledWith(hexToOklch("#b45309"));
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("ignores a code that isn't one, or is the colour it has, and shows the colour again", async () => {
    const { onChange, hex, user } = setUp();

    await user.clear(hex());
    await user.type(hex(), "#12{Enter}");
    expect(hex().value).toBe("#1f6feb");
    await user.clear(hex());
    await user.type(hex(), "#1F6FEB");
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
  });

  it("uses the picker's colour once it closes, not at every step (5.26)", async () => {
    const { onChange, onCommit, user } = setUp();

    await choose(user, "#00ff00", () => expect(onChange).not.toHaveBeenCalled());

    expect(onChange).toHaveBeenCalledWith(hexToOklch("#00ff00"));
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("shows the stored colour again when the one offered isn't taken (declined at D7)", async () => {
    const { onChange, user } = setUp();

    await choose(user, "#00ff00");

    // The value it was given hasn't changed: the change was declined.
    expect(onChange).toHaveBeenCalledOnce();
    expect(swatchColour()).toBe("#1f6feb");
    await choose(user, "#00ff00");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("lists what its contrast lacks, which the picker is described by, after its code in Advanced", () => {
    const warning = "Hard to read with Surface: 2.1:1, needs 4.5:1.";
    setUp(BLUE, [warning]);
    // Simple mode's swatch says no code, as the picker's Before and Now don't (#1738).
    expect(described()).toEqual([warning]);
    cleanup();

    setUp(BLUE, [warning], {}, "advanced");
    expect(described()).toEqual(["#1f6feb", warning]);
  });

  it("leaves its hex code out where it is asked to: the Theme tab's open rows (TS-20)", async () => {
    const { user } = setUp(BLUE, [], { code: false });

    expect(screen.queryByRole("textbox")).toBeNull();
    // The picker still has one, so a brand colour's code can be typed in either mode (5.26).
    await user.click(swatch());
    expect(screen.getByRole("textbox", { name: "Hex code" })).toBeTruthy();
  });

  it("offers a shade that reads, and chooses it in one click as it is (#1174)", async () => {
    const darker = { l: 0.42, c: 0.19, h: 259 };
    const { onChange, onCommit, user } = setUp(BLUE, ["Brand is hard to read on Surface"], {
      suggestion: () => ({ value: darker, label: "Use a darker shade" }),
    });

    // Named for its colour too, as several colours offer one in the same words (UI rules §8.3).
    const button = screen.getByRole("button", { name: "Use a darker shade Brand" });
    await user.click(button);

    // As it is, the colour whose contrast was checked.
    expect(onChange).toHaveBeenCalledWith(darker);
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("offers no shade while the field can't be changed: the warning stays (#2140)", () => {
    const darker = { l: 0.42, c: 0.19, h: 259 };
    setUp(
      BLUE,
      ["Brand is hard to read on Surface"],
      { suggestion: () => ({ value: darker, label: "Use a darker shade" }) },
      "simple",
      true,
    );

    expect(screen.queryByRole("button", { name: /shade/ })).toBeNull();
    expect(screen.getByText("Brand is hard to read on Surface")).toBeTruthy();
  });
});

describe("a theme colour's code still being typed as the site is saved (#3261)", () => {
  const finish = () => act(() => finishTyping({ leaving: false }));

  it("is used, the box keeping its text and its focus", async () => {
    const { onChange, onCommit, hex, user } = setUp();
    await user.clear(hex());
    await user.type(hex(), "AA3311");
    finish();
    finish();
    expect(onChange).toHaveBeenCalledExactlyOnceWith(hexToOklch("#aa3311"));
    expect(onCommit).toHaveBeenCalledOnce();
    expect(hex().value).toBe("AA3311");
    expect(document.activeElement).toBe(hex());
  });

  it("is left as it is when it isn't a code yet, and goes back to the colour's own once left", async () => {
    const { onChange, hex, user } = setUp();
    await user.clear(hex());
    await user.type(hex(), "#12");
    finish();
    expect(hex().value).toBe("#12");
    await user.tab();
    expect(hex().value).toBe("#1f6feb");
    expect(onChange).not.toHaveBeenCalled();
  });
});
