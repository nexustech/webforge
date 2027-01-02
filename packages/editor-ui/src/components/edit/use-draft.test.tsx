// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finishTyping } from "../../lib/typing.js";
import { BoxPxInput } from "./box-px-input.js";
import { TextField } from "./text-field.js";
import { useDraft } from "./use-draft.js";

afterEach(cleanup);

/** Sets what's typed, as main asking for a save does: whether anything changed. */
function finish(leaving = false): boolean {
  let changed = false;
  act(() => {
    changed = finishTyping({ leaving });
  });
  return changed;
}

const typed = (name = "Anchor ID") => screen.getByRole("textbox", { name }) as HTMLInputElement;

/** Each element's Anchor ID, kept: an id with a space is refused, as one in use would be. */
function AnchorFields({ ids }: { readonly ids: readonly string[] }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [shown, setShown] = useState(ids[0] ?? "");
  const set = (id: string, value: string) => {
    changes.push([id, value]);
    setValues((now) => ({ ...now, [id]: value }));
  };
  return (
    <>
      <label htmlFor="anchor">Anchor ID</label>
      <TextField
        // As the Edit panel does for each element.
        key={shown}
        id="anchor"
        labelId="anchor-label"
        field={{
          kind: "text",
          label: "Anchor ID",
          validate: (text) => (text.includes(" ") ? "No spaces" : undefined),
        }}
        value={values[shown] ?? "old"}
        onChange={(value) => set(shown, String(value))}
        onCommit={commits}
      />
      <button type="button" onClick={() => set(shown, "undone")}>
        Undo
      </button>
      <button type="button" onClick={() => setShown(ids[1] ?? "")}>
        Next element
      </button>
    </>
  );
}
let changes: [string, string][] = [];
const commits = vi.fn();
afterEach(() => {
  changes = [];
  commits.mockClear();
});

describe("finishing a field that waits for Enter (#3261)", () => {
  it("sets what's typed as one change, the field keeping its focus and its text", async () => {
    render(<AnchorFields ids={["a"]} />);
    expect(finish()).toBe(false);
    await userEvent.type(typed(), "er");

    expect(finish()).toBe(true);

    expect(changes).toEqual([["a", "older"]]);
    expect(commits).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(typed());
    expect(typed().value).toBe("older");
    // Set already: nothing more, then or as it's left, until it's typed in again.
    expect(finish()).toBe(false);
    await userEvent.type(typed(), "!");
    expect(finish()).toBe(true);
    await userEvent.tab();
    expect(changes).toEqual([
      ["a", "older"],
      ["a", "older!"],
    ]);
  });

  it("leaves text it refuses as it was typed, saying why, and goes on refusing it", async () => {
    render(<AnchorFields ids={["a"]} />);
    await userEvent.type(typed(), " one");

    expect([finish(), finish(true)]).toEqual([false, false]);

    expect(typed().value).toBe("old one");
    expect(screen.getByText("No spaces")).toBeTruthy();
    expect(changes).toEqual([]);
  });

  it("sets nothing dropped with Esc, nor what another change to the value replaced", async () => {
    render(<AnchorFields ids={["a"]} />);
    await userEvent.type(typed(), "er{Escape}");
    expect(finish()).toBe(false);

    await userEvent.type(typed(), "er");
    fireEvent.click(screen.getByText("Undo"));
    expect(typed().value).toBe("undone");
    expect(finish()).toBe(false);
    expect(changes).toEqual([["a", "undone"]]);
  });

  it("never sets one element's text on another, nor once its field has gone", async () => {
    const { unmount } = render(<AnchorFields ids={["a", "b"]} />);
    await userEvent.type(typed(), "er");
    fireEvent.click(screen.getByText("Next element"));
    expect(finish()).toBe(false);

    await userEvent.type(typed(), "er");
    unmount();
    expect(finish()).toBe(false);
    expect(changes).toEqual([]);
  });

  it("leaves a word being composed alone, and keeps what its field shows when leaving", async () => {
    render(<AnchorFields ids={["a"]} />);
    await userEvent.type(typed(), "er");
    fireEvent.compositionStart(typed());

    expect(finish()).toBe(false);
    expect(changes).toEqual([]);
    expect(finish(true)).toBe(true);
    expect(changes).toEqual([["a", "older"]]);

    fireEvent.compositionEnd(typed());
    await userEvent.type(typed(), "!");
    expect(finish()).toBe(true);
  });

  it("isn't held up by a word whose field lost the focus before its end was heard", async () => {
    render(<AnchorFields ids={["a"]} />);
    await userEvent.type(typed(), " one");
    fireEvent.compositionStart(typed());
    // Refused as it's left, so it's still there to set once it's put right elsewhere.
    act(() => typed().blur());
    fireEvent.change(typed(), { target: { value: "one" } });
    expect(finish()).toBe(true);
    expect(changes).toEqual([["a", "one"]]);
  });
});

describe("a side's size in px (#3261)", () => {
  const size = () => typed("Size in px");

  it("is set where leaving it sets it, and not where only Enter does", async () => {
    const onSet = vi.fn();
    const { rerender } = render(<BoxPxInput id="px" px={8} onSet={onSet} setOnBlur />);
    await userEvent.type(size(), "0");
    expect(finish(true)).toBe(true);
    expect(onSet).toHaveBeenCalledExactlyOnceWith(80);

    rerender(<BoxPxInput key="grip" id="px" px={8} onSet={onSet} />);
    await userEvent.type(size(), "0");
    expect(finish(true)).toBe(false);
    expect(onSet).toHaveBeenCalledOnce();
    await userEvent.type(size(), "{Enter}");
    expect(onSet).toHaveBeenCalledTimes(2);
  });

  it("isn't set left empty", async () => {
    const onSet = vi.fn();
    render(<BoxPxInput id="px" px={8} onSet={onSet} setOnBlur />);
    await userEvent.clear(size());
    expect(finish(true)).toBe(false);
    expect(onSet).not.toHaveBeenCalled();
    expect(size().value).toBe("");
  });
});

describe("a value that takes a moment to come (#3261)", () => {
  /** A name kept a moment after it's set, as a theme's is once a version is saved, and trimmed. */
  function SlowName({ arrived }: { readonly arrived: { come: () => void } }) {
    const [name, setName] = useState("Sky");
    const draft = useDraft(name, (text) => {
      arrived.come = () => setName(text.trim());
      return { holds: text.trim() };
    });
    return (
      <>
        <input
          aria-label="Name"
          value={draft.text}
          onChange={(event) => draft.type(event.currentTarget.value)}
        />
        <button type="button" onClick={() => setName("Undone")}>
          Undo
        </button>
      </>
    );
  }

  it("shows the text as it was typed until then and after, more typing too, and Undo's value", async () => {
    const arrived: { come: () => void } = { come: () => undefined };
    render(<SlowName arrived={arrived} />);
    await userEvent.type(typed("Name"), " at ");
    expect(finish()).toBe(true);
    expect(finish()).toBe(false);
    expect(typed("Name").value).toBe("Sky at ");

    await userEvent.type(typed("Name"), "dawn");
    act(() => arrived.come());
    expect(typed("Name").value).toBe("Sky at dawn");

    // What was typed meanwhile is still to be set.
    expect(finish()).toBe(true);
    act(() => arrived.come());
    fireEvent.click(screen.getByText("Undo"));
    expect(typed("Name").value).toBe("Undone");
  });
});
