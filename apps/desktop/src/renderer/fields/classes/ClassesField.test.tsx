// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type FieldRendererProps, finishTyping } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasApi } from "../../../shared/ipc/canvas.js";
import { setFailureLog } from "../../log.js";
import { sessionWith } from "../../testing/fixtures.js";
import { ClassesField } from "./ClassesField.js";

afterEach(() => {
  cleanup();
  setFailureLog(undefined);
});

/** What the canvas CSS worker knows: these classes make a style, nothing else does. */
const KNOWN: Readonly<Record<string, string>> = {
  "p-4": ".p-4 { padding: 1rem; }",
  "bg-primary": ".bg-primary { background-color: var(--color-primary); }",
  "bg-primary-content": ".bg-primary-content { background-color: var(--color-primary-content); }",
  "shadow-lg": ".shadow-lg { box-shadow: var(--shadow-lg); }",
};

function fakeCanvas(): CanvasApi {
  return {
    classCatalogue: vi.fn(() =>
      Promise.resolve({
        status: "loaded" as const,
        classes: Object.keys(KNOWN),
        variants: ["md"],
        variables: [],
      }),
    ),
    classCss: vi.fn((_theme, classes: readonly string[]) =>
      Promise.resolve({ status: "css" as const, css: classes.map((name) => KNOWN[name] ?? null) }),
    ),
    compileCss: () => Promise.resolve({ status: "failed" as const, retry: false }),
    itemHtml: () => Promise.resolve({ status: "failed" as const }),
  };
}

/** The field showing `value`, and what it reports. */
function setUp(value = "", canvas = fakeCanvas(), hue?: number) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  const session = sessionWith();
  if (hue !== undefined) {
    session.history.run("Changed the theme", (site) => {
      site.theme.colors.primary.h = hue;
    });
  }
  const props: FieldRendererProps<"classes"> = {
    id: "classes",
    labelId: "classes-label",
    field: { kind: "classes", label: "CSS classes", validate: () => undefined },
    value,
    onChange,
    onCommit,
  };
  render(
    <>
      <label id="classes-label" htmlFor="classes">
        CSS classes
      </label>
      <ClassesField {...props} session={session} canvas={() => canvas} />
    </>,
  );
  return {
    onChange,
    onCommit,
    canvas,
    session,
    input: () => screen.getByRole("combobox", { name: "CSS classes" }) as HTMLInputElement,
    user: userEvent.setup({ delay: null }),
  };
}

describe("the CSS classes field (#276)", () => {
  it("suggests the site's classes as one is typed, and keeps the value as one change", async () => {
    const { input, onChange, onCommit, user } = setUp();
    // The catalogue comes from the worker once.
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Browse Classes…" })).toHaveProperty(
        "disabled",
        false,
      ),
    );

    await user.type(input(), "bg-pri");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "bg-primary",
      "bg-primary-content",
    ]);
    await user.keyboard("{Enter}");
    expect(input().value).toBe("bg-primary ");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledExactlyOnceWith("bg-primary ");
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("keeps the classes still being typed as the site is saved, their suggestions open (#3261)", async () => {
    const { input, onChange, onCommit, user } = setUp("p-4");
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Browse Classes…" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    await user.type(input(), " bg-pri");
    act(() => void finishTyping({ leaving: false }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("p-4 bg-pri");
    expect(onCommit).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(document.activeElement).toBe(input());

    await user.clear(input());
    act(() => void finishTyping({ leaving: false }));
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("warns about a class that makes no style, with the closest that does, and keeps it", async () => {
    setUp("shadow-lg pading-4");

    expect(
      await screen.findByText("No style called “pading-4”. Check the name: did you mean “p-4”?"),
    ).toBeTruthy();
    expect(screen.queryByText(/No style called “shadow-lg”/)).toBeNull();
  });

  it("browses the classes by category, each previewed with its CSS, and adds one", async () => {
    const { onChange, onCommit, user } = setUp("shadow-lg");
    const browse = screen.getByRole("button", { name: "Browse Classes…" });
    await vi.waitFor(() => expect(browse.getAttribute("aria-disabled")).toBe("false"));

    await user.click(browse);
    const picker = within(screen.getByRole("dialog", { name: "Browse Classes" }));
    expect(picker.getByRole("button", { name: "Colours" })).toBeTruthy();
    await user.type(picker.getByRole("searchbox"), "p-4");
    expect(await picker.findByText(".p-4 { padding: 1rem; }")).toBeTruthy();
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledExactlyOnceWith("shadow-lg p-4");
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("says a class's CSS couldn't be read, not that it makes none (#3162), logging its kind, never the class (#2009)", async () => {
    const log = vi.fn(async () => null);
    setFailureLog(log);
    const { canvas, user } = setUp();
    const browse = screen.getByRole("button", { name: "Browse Classes…" });
    await vi.waitFor(() => expect(browse.getAttribute("aria-disabled")).toBe("false"));
    vi.mocked(canvas.classCss).mockRejectedValue(new TypeError("p-4 is gone"));

    await user.click(browse);
    const picker = within(screen.getByRole("dialog", { name: "Browse Classes" }));
    await user.type(picker.getByRole("searchbox"), "p-4");
    expect(await picker.findByText(t("editPanel.classes.previewFailed"))).toBeTruthy();
    expect(picker.queryByText(t("editPanel.classes.previewNone"))).toBeNull();
    expect(log).toHaveBeenCalledWith("classes.preview", "TypeError");
  });

  it("says the list couldn't be read, and reads it again from the same button (#3162)", async () => {
    const canvas = fakeCanvas();
    vi.mocked(canvas.classCatalogue).mockResolvedValueOnce({ status: "failed" });
    // A theme no other test has: a list that was read is kept.
    const { user, session } = setUp("", canvas, 123);
    const again = await screen.findByRole("button", { name: "Try Again" });
    expect(screen.getByRole("alert").textContent).toBe(t("editPanel.classes.browse.failed"));

    const read = await canvas.classCatalogue(session.history.document.getState().theme);
    const held = Promise.withResolvers<typeof read>();
    vi.mocked(canvas.classCatalogue).mockReturnValueOnce(held.promise);
    await user.click(again);
    // Asked again: it isn't known to have failed.
    expect(screen.queryByRole("alert")).toBeNull();
    held.resolve(read);
    const browse = await screen.findByRole("button", { name: "Browse Classes…" });
    await vi.waitFor(() => expect(browse.getAttribute("aria-disabled")).toBe("false"));
    expect(document.activeElement).toBe(browse);
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(browse);
    expect(screen.getByRole("option", { name: "p-4" })).toBeTruthy();
  });

  it("keeps the list it has when a new theme's couldn't be read (#3162)", async () => {
    const canvas = fakeCanvas();
    const { session } = setUp("", canvas, 124);
    const browse = screen.getByRole("button", { name: "Browse Classes…" });
    await vi.waitFor(() => expect(browse.getAttribute("aria-disabled")).toBe("false"));

    vi.mocked(canvas.classCatalogue).mockResolvedValueOnce({ status: "failed" });
    await act(async () =>
      session.history.run("Changed the theme", (site) => {
        site.theme.colors.primary.h = 125;
      }),
    );
    expect(canvas.classCatalogue).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(browse.textContent).toBe("Browse Classes…");
  });

  it("keeps its warnings while the same classes are checked again with a new theme (#2009)", async () => {
    const { canvas, session } = setUp("shadow-lg pading-4");
    const warning = "No style called “pading-4”. Check the name: did you mean “p-4”?";
    await screen.findByText(warning);
    vi.mocked(canvas.classCss).mockReturnValue(new Promise(() => undefined));

    act(() =>
      session.history.run("Changed the theme", (site) => {
        site.theme.scheme = site.theme.scheme === "light" ? "dark" : "light";
      }),
    );
    await act(async () => undefined);
    expect(canvas.classCss).toHaveBeenCalledTimes(2);
    expect(screen.getByText(warning)).toBeTruthy();
  });

  it("keeps a class's preview box at its size while the next class is read (#2009)", async () => {
    const { canvas, user } = setUp();
    const browse = screen.getByRole("button", { name: "Browse Classes…" });
    await vi.waitFor(() => expect(browse.getAttribute("aria-disabled")).toBe("false"));
    await user.click(browse);
    const dialog = screen.getByRole("dialog", { name: "Browse Classes" });
    const picker = within(dialog);
    await user.type(picker.getByRole("searchbox"), "p-4");
    await picker.findByText(".p-4 { padding: 1rem; }");

    vi.mocked(canvas.classCss).mockReturnValue(new Promise(() => undefined));
    await user.clear(picker.getByRole("searchbox"));
    await user.type(picker.getByRole("searchbox"), "shadow");
    await picker.findByText("shadow-lg", { selector: "p" });
    // The last preview's text holds the box's size, hidden: never another class's CSS on show.
    const box = dialog.querySelector("pre");
    expect(box?.textContent).toBe(".p-4 { padding: 1rem; }");
    expect(box?.firstElementChild?.className).toBe("invisible");
  });

  it("logs a check of the classes that can't be made, by its kind only, and warns of nothing (#2009)", async () => {
    const log = vi.fn(async () => null);
    setFailureLog(log);
    const canvas = fakeCanvas();
    vi.mocked(canvas.classCss).mockRejectedValue(new TypeError("pading-4 is gone"));
    render(
      <ClassesField
        id="classes"
        labelId="classes-label"
        field={{ kind: "classes", label: "CSS classes", validate: () => undefined }}
        value="pading-4"
        onChange={vi.fn()}
        onCommit={vi.fn()}
        session={sessionWith()}
        canvas={() => canvas}
      />,
    );
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith("classes.check", "TypeError"));
    expect(screen.queryByText(/No style called/)).toBeNull();
  });
});
