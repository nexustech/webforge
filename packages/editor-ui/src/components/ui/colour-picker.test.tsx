import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finishTyping } from "../../lib/typing.js";
import { atLevel, simpleModeCodesIn } from "../../simple-mode.js";
import { ColourPicker } from "./colour-picker.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The picker on `value`, named "Brand", and what it reports. */
/** The picker as a field's, at the editor's `level`: Advanced mode says its code (#1738). */
function setUp(value = "#1f6feb", level: "simple" | "advanced" = "simple") {
  const onChoose = vi.fn();
  render(
    <>
      <span id="label">Brand</span>
      <ColourPicker value={value} aria-labelledby="label" onChoose={onChoose} />
    </>,
    { wrapper: atLevel(level) },
  );
  const swatch = () => screen.getByRole("button", { name: "Brand" });
  const hex = () => screen.getByRole("textbox", { name: "Hex code" }) as HTMLInputElement;
  return { onChoose, swatch, hex, user: userEvent.setup({ delay: null }) };
}

describe("the colour picker (5.26, OL-19)", () => {
  it("opens from its swatch, named by its field and described by its code in Advanced mode", async () => {
    const { swatch, hex, user } = setUp("#1f6feb", "advanced");
    const describedBy = swatch().getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(describedBy.split(" ")[0] ?? "")?.textContent).toBe("#1f6feb");

    await user.click(swatch());

    expect(screen.getByRole("dialog", { name: "Colour picker" })).toBeTruthy();
    expect(hex().value).toBe("#1f6feb");
    expect(screen.getByRole("slider", { name: "Saturation and brightness" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "Hue" })).toBeTruthy();
  });

  it("chooses once, as it closes, showing each step in its code meanwhile", async () => {
    const { onChoose, swatch, hex, user } = setUp("#808080");
    await user.click(swatch());
    const area = screen.getByRole("slider", { name: "Saturation and brightness" });

    area.focus();
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}{ArrowUp}");
    expect(area.getAttribute("aria-valuetext")).toBe("Saturation 10%, brightness 51%");
    const chosen = hex().value;
    expect(chosen).not.toBe("#808080");
    expect(onChoose).not.toHaveBeenCalled();

    await user.click(swatch());

    expect(onChoose).toHaveBeenCalledOnce();
    expect(onChoose).toHaveBeenCalledWith(chosen);
  });

  it("moves the hue by key, keeping it on a grey that has none of its own", async () => {
    const { swatch, user } = setUp("#808080");
    await user.click(swatch());
    const hue = screen.getByRole("slider", { name: "Hue" });

    hue.focus();
    await user.keyboard("{PageUp}{PageUp}{ArrowRight}");

    expect(hue.getAttribute("aria-valuenow")).toBe("21");
    expect(hue.getAttribute("aria-valuetext")).toBe("21 degrees");
  });

  it("says a hue just under 360 is 359 degrees, within its slider (#1219)", async () => {
    const { swatch, user } = setUp("#ff0001");
    await user.click(swatch());
    const hue = screen.getByRole("slider", { name: "Hue" });

    expect(hue.getAttribute("aria-valuenow")).toBe("359");
    expect(hue.getAttribute("aria-valuetext")).toBe("359 degrees");
    hue.focus();
    await user.keyboard("{ArrowRight}");
    expect(hue.getAttribute("aria-valuenow")).toBe("359");
  });

  it("leaves the colour as it was on Escape, showing it again", async () => {
    const { onChoose, swatch, user } = setUp("#1f6feb", "advanced");
    await user.click(swatch());
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{End}");

    await user.keyboard("{Escape}");

    expect(onChoose).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    const code = swatch().getAttribute("aria-describedby")?.split(" ")[0] ?? "";
    expect(document.getElementById(code)?.textContent).toBe("#1f6feb");
  });

  it("offers each colour while it's chosen, then says it was chosen, after choosing it (5.30)", async () => {
    const onChoose = vi.fn();
    const onPreview = vi.fn();
    const onPreviewEnd = vi.fn();
    render(
      <ColourPicker
        value="#808080"
        aria-label="Brand"
        onChoose={onChoose}
        onPreview={onPreview}
        onPreviewEnd={onPreviewEnd}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const swatch = screen.getByRole("button", { name: "Brand" });
    await user.click(swatch);
    // Opening shows nothing new: no preview yet.
    expect(onPreview).not.toHaveBeenCalled();

    screen.getByRole("slider", { name: "Saturation and brightness" }).focus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(onPreview).toHaveBeenCalledTimes(2);
    const last = onPreview.mock.lastCall?.[0] as string;
    expect(onChoose).not.toHaveBeenCalled();

    await user.click(swatch);
    expect(onChoose).toHaveBeenCalledWith(last);
    expect(onPreviewEnd).toHaveBeenCalledExactlyOnceWith(true);
    // Chosen first, so the page has its change before the preview ends.
    expect(onChoose.mock.invocationCallOrder[0]).toBeLessThan(
      onPreviewEnd.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("ends the preview unchosen on Escape, and says nothing when nothing was previewed (5.30)", async () => {
    const onChoose = vi.fn();
    const onPreviewEnd = vi.fn();
    render(
      <ColourPicker
        value="#1f6feb"
        aria-label="Brand"
        onChoose={onChoose}
        onPreview={vi.fn()}
        onPreviewEnd={onPreviewEnd}
      />,
    );
    const user = userEvent.setup({ delay: null });
    const swatch = screen.getByRole("button", { name: "Brand" });
    await user.click(swatch);
    await user.click(swatch);
    expect(onPreviewEnd).not.toHaveBeenCalled();

    await user.click(swatch);
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{End}");
    await user.keyboard("{Escape}");
    expect(onChoose).not.toHaveBeenCalled();
    expect(onPreviewEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("ends the preview unchosen when it goes away while open (5.30)", async () => {
    const onPreviewEnd = vi.fn();
    const { unmount } = render(
      <ColourPicker
        value="#1f6feb"
        aria-label="Brand"
        onChoose={vi.fn()}
        onPreview={vi.fn()}
        onPreviewEnd={onPreviewEnd}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Brand" }));
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{End}");

    unmount();
    expect(onPreviewEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("chooses nothing when it closes on the colour it opened on", async () => {
    const { onChoose, swatch, user } = setUp();
    await user.click(swatch());
    await user.click(swatch());

    expect(onChoose).not.toHaveBeenCalled();
  });

  it("takes a hex code typed in, of three or six digits, once Enter is pressed", async () => {
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());

    await user.clear(hex());
    await user.type(hex(), "fa0{Enter}");
    expect(hex().value).toBe("#ffaa00");
    await user.click(swatch());

    expect(onChoose).toHaveBeenCalledWith("#ffaa00");
  });

  it("takes a code still in its box when a click away closes it", async () => {
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());

    await user.clear(hex());
    await user.type(hex(), "#c0392b");
    await user.click(document.body);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onChoose).toHaveBeenCalledOnce();
    expect(onChoose).toHaveBeenCalledWith("#c0392b");
  });

  it("refuses a code that isn't one, saying why, and keeps the colour", async () => {
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());

    await user.clear(hex());
    await user.type(hex(), "#12{Enter}");

    expect(hex().getAttribute("aria-invalid")).toBe("true");
    const reason = document.getElementById(hex().getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toBe(
      "A hex code is 6 digits and letters from a to f, such as #1a7f5a",
    );
    await user.click(swatch());
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("offers colours given to it, read as it opens, and takes one clicked (#1219)", async () => {
    const colours = vi.fn(() => ["#c0392b", "#1f6feb"]);
    const onChoose = vi.fn();
    render(
      <ColourPicker value="#1f6feb" aria-label="Brand" colours={colours} onChoose={onChoose} />,
      { wrapper: atLevel("advanced") },
    );
    expect(colours).not.toHaveBeenCalled();
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Brand" }));

    const offered = screen.getByRole("list", { name: "Colours on this site" });
    const red = screen.getByRole("button", { name: "#c0392b" });
    expect(offered.contains(red)).toBe(true);
    expect(screen.getByRole("button", { name: "#1f6feb" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(red);
    expect(red.getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Brand" }));

    expect(colours).toHaveBeenCalledOnce();
    expect(onChoose).toHaveBeenCalledWith("#c0392b");
  });

  it("adds the colour shown to the person's colours: chosen as it closes, then offered (#1221)", async () => {
    const onChoose = vi.fn();
    const onAddToColours = vi.fn();
    render(
      <ColourPicker
        value="#1f6feb"
        aria-label="Brand"
        onAddToColours={onAddToColours}
        onChoose={onChoose}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Brand" }));
    const code = screen.getByRole("textbox", { name: "Hex code" });
    await user.clear(code);
    await user.type(code, "c0392b");

    await user.click(screen.getByRole("button", { name: "Add to Your Colours…" }));

    expect(onChoose).toHaveBeenCalledWith("#c0392b");
    expect(onAddToColours).toHaveBeenCalledWith("#c0392b");
    expect(onChoose.mock.invocationCallOrder[0]).toBeLessThan(
      onAddToColours.mock.invocationCallOrder[0] ?? 0,
    );
    expect(screen.queryByRole("button", { name: "Add to Your Colours…" })).toBeNull();
  });

  it("refuses to add a code that isn't one, saying why, and stays open (#1221)", async () => {
    const onChoose = vi.fn();
    const onAddToColours = vi.fn();
    render(
      <ColourPicker
        value="#1f6feb"
        aria-label="Brand"
        onAddToColours={onAddToColours}
        onChoose={onChoose}
      />,
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Brand" }));
    const code = screen.getByRole("textbox", { name: "Hex code" });
    await user.clear(code);
    await user.type(code, "zz");

    await user.click(screen.getByRole("button", { name: "Add to Your Colours…" }));

    expect(onAddToColours).not.toHaveBeenCalled();
    expect(onChoose).not.toHaveBeenCalled();
    expect(code.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("button", { name: "Add to Your Colours…" })).toBeDefined();
  });

  it("offers no list when it has no colours to offer", async () => {
    const { swatch, user } = setUp();
    await user.click(swatch());

    expect(screen.queryByRole("list", { name: "Colours on this site" })).toBeNull();
  });

  it("offers the eyedropper only where the window has one, and takes the colour it picks", async () => {
    const first = setUp();
    await first.user.click(first.swatch());
    expect(screen.queryByRole("button", { name: "Pick a Colour from the Screen" })).toBeNull();
    cleanup();

    const open = vi.fn(() => Promise.resolve({ sRGBHex: "#C0392B" }));
    vi.stubGlobal(
      "EyeDropper",
      class {
        open = open;
      },
    );
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());
    await user.click(screen.getByRole("button", { name: "Pick a Colour from the Screen" }));

    await vi.waitFor(() => expect(hex().value).toBe("#c0392b"));
    await user.click(swatch());
    expect(open).toHaveBeenCalledOnce();
    expect(onChoose).toHaveBeenCalledWith("#c0392b");
  });

  it("keeps the colour when the eyedropper is cancelled", async () => {
    vi.stubGlobal(
      "EyeDropper",
      class {
        open = () => Promise.reject(new DOMException("Cancelled", "AbortError"));
      },
    );
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());
    await user.click(screen.getByRole("button", { name: "Pick a Colour from the Screen" }));
    await user.click(hex());

    expect(hex().value).toBe("#1f6feb");
    await user.click(swatch());
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe("Done, Cancel, and the colour before beside the colour now (#1408)", () => {
  /** The picker on `value`, open, with each colour previewed, and what it reports. */
  async function opened(value = "#1f6feb") {
    const onChoose = vi.fn();
    const onPreview = vi.fn();
    const onPreviewEnd = vi.fn();
    render(
      <ColourPicker
        value={value}
        aria-label="Brand"
        onChoose={onChoose}
        onPreview={onPreview}
        onPreviewEnd={onPreviewEnd}
      />,
      { wrapper: atLevel("advanced") },
    );
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole("button", { name: "Brand" }));
    const hex = () => screen.getByRole("textbox", { name: "Hex code" }) as HTMLInputElement;
    /** Moves the hue to its end: another colour. */
    const change = async () => {
      screen.getByRole("slider", { name: "Hue" }).focus();
      await user.keyboard("{End}");
    };
    return { onChoose, onPreview, onPreviewEnd, user, hex, change };
  }

  it("starts on the area, and reaches Cancel and Done by Tab after the other controls", async () => {
    const { user } = await opened();
    expect(document.activeElement).toBe(
      screen.getByRole("slider", { name: "Saturation and brightness" }),
    );

    await user.tab(); // the hue
    await user.tab(); // the code
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Done" }));
  });

  it("closes on Cancel as on Escape: nothing chosen, and the page shows its own colour again", async () => {
    const { onChoose, onPreviewEnd, user, change } = await opened();
    await change();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
    expect(onPreviewEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("closes on Done as on a click away: the colour shown chosen once, then the preview ended", async () => {
    const { onChoose, onPreview, onPreviewEnd, user, change } = await opened();
    await change();
    const shown = onPreview.mock.lastCall?.[0] as string;

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(shown);
    expect(onPreviewEnd).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("chooses nothing on Done when the colour is the one it opened on", async () => {
    const { onChoose, user } = await opened();

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("takes a code typed in on Done, and refuses one that isn't a code, saying why, staying open", async () => {
    const { onChoose, user, hex } = await opened();
    await user.clear(hex());
    await user.type(hex(), "zz");

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(onChoose).not.toHaveBeenCalled();
    expect(hex().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Colour picker" })).toBeTruthy();

    await user.clear(hex());
    await user.type(hex(), "#abcdef");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("#abcdef");
  });

  it("names before, now and the site's colours with no code in Simple mode, its hex box kept (#1738)", async () => {
    render(
      <ColourPicker
        value="#1f6feb"
        aria-label="Brand"
        colours={() => ["#c0392b"]}
        onChoose={vi.fn()}
      />,
      { wrapper: atLevel("simple") },
    );
    // Its swatch says no code either, as "before" and "now" don't.
    expect(screen.getByRole("button", { name: "Brand" }).hasAttribute("aria-describedby")).toBe(
      false,
    );
    await userEvent.click(screen.getByRole("button", { name: "Brand" }));

    expect(screen.getByRole("button", { name: "Before. Go back to it" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Now" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Other colour 1" })).toBeTruthy();
    // The box stays, so a brand colour's code can be typed in either mode (5.26, product/18).
    expect(screen.getByRole("textbox", { name: "Hex code" })).toBeTruthy();
    expect(simpleModeCodesIn(document.body)).toEqual([]);
  });

  it("shows the colour before beside the colour now, each named, and goes back to it, staying open", async () => {
    const { onChoose, onPreview, user, hex, change } = await opened("#1f6feb");
    expect(screen.getByRole("img", { name: "Now: #1f6feb" })).toBeTruthy();
    await change();
    expect(hex().value).not.toBe("#1f6feb");
    expect(screen.queryByRole("img", { name: "Now: #1f6feb" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Before: #1f6feb. Go back to it" }));

    expect(hex().value).toBe("#1f6feb");
    expect(screen.getByRole("img", { name: "Now: #1f6feb" })).toBeTruthy();
    expect(onPreview).toHaveBeenLastCalledWith("#1f6feb");
    expect(screen.getByRole("dialog", { name: "Colour picker" })).toBeTruthy();
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe("the site saved with the picker open (#3261)", () => {
  const finish = () => {
    let changed = false;
    act(() => {
      changed = finishTyping({ leaving: false });
    });
    return changed;
  };
  const moveHue = async (user: ReturnType<typeof setUp>["user"]) => {
    screen.getByRole("slider", { name: "Hue" }).focus();
    await user.keyboard("{PageUp}");
  };

  it("chooses the colour shown once, the picker open still, and nothing more as it closes", async () => {
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());
    expect(finish()).toBe(false);
    await moveHue(user);
    const shown = hex().value;

    expect(finish()).toBe(true);
    expect(finish()).toBe(false);
    expect(onChoose).toHaveBeenCalledExactlyOnceWith(shown);
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onChoose).toHaveBeenCalledOnce();
  });

  it("chooses a code still being typed, and the colour last shown for one that isn't a code", async () => {
    const { onChoose, swatch, hex, user } = setUp();
    await user.click(swatch());
    await user.clear(hex());
    await user.type(hex(), "#12345");
    expect(finish()).toBe(false);
    await user.type(hex(), "6");
    expect(finish()).toBe(true);
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("#123456");
    expect(hex().value).toBe("#123456");
    expect(document.activeElement).toBe(hex());
  });

  it.each(["Cancel", "Escape"])("goes back to the colour it opened on with %s", async (way) => {
    const { onChoose, swatch, user } = setUp();
    await user.click(swatch());
    await moveHue(user);
    finish();
    if (way === "Cancel") await user.click(screen.getByRole("button", { name: way }));
    else await user.keyboard("{Escape}");
    expect(onChoose).toHaveBeenCalledTimes(2);
    expect(onChoose).toHaveBeenLastCalledWith("#1f6feb");
  });

  it("ends the preview on the colour chosen, and shows the next one again", async () => {
    const told: string[] = [];
    const user = userEvent.setup({ delay: null });
    render(
      <ColourPicker
        value="#1f6feb"
        aria-label="Brand"
        onChoose={() => told.push("chosen")}
        onPreview={() => told.push("shown")}
        onPreviewEnd={(chosen) => told.push(`over: ${String(chosen)}`)}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Brand" }));
    await moveHue(user);
    finish();
    await moveHue(user);
    expect(told).toEqual(["shown", "chosen", "over: true", "shown"]);
  });
});
