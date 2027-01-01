import type { MessageBoxOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { createUnsavedQuestion, type UnsavedQuestionDeps } from "./unsaved-question.js";

function setUp(name: string | undefined = "Rosa's Bakery") {
  const window = { id: 1 };
  const order: string[] = [];
  const answers: ((response: number) => void)[] = [];
  const showMessageBox = vi.fn((_parent: unknown, _options: MessageBoxOptions) => {
    order.push("box");
    return new Promise((resolve) => {
      answers.push((response) => resolve({ response, checkboxChecked: false }));
    });
  });
  const ask = createUnsavedQuestion({
    lifecycle: {
      focusMainWindow: () => {
        order.push("focus");
        return window;
      },
    } as unknown as UnsavedQuestionDeps["lifecycle"],
    dialog: { showMessageBox } as unknown as UnsavedQuestionDeps["dialog"],
    siteName: () => name,
  });
  return { ask, answers, order, showMessageBox, window };
}

describe("createUnsavedQuestion (#3018)", () => {
  it("asks in the system's box over the window, brought to the front, naming the site and its buttons", async () => {
    const { ask, answers, order, showMessageBox, window } = setUp();

    const asked = ask();
    expect(order).toEqual(["focus", "box"]);
    expect(showMessageBox).toHaveBeenCalledExactlyOnceWith(window, {
      type: "warning",
      message: "Your latest changes aren't saved. Close anyway?",
      detail:
        "“Rosa's Bakery” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.",
      buttons: ["Keep Working", "Close Without Saving"],
      // Enter, Esc and the box's X all keep the changes.
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    answers[0]?.(0);
    expect(await asked).toBe("stay");
  });

  it.each([
    ["Rosa\u201D closed. \u201CBakery", "Rosa closed. Bakery"],
    ['The "Best" Bakery', "The Best Bakery"],
    ["\u201D", "My site"],
  ])("quotes a name without its own quotation marks: %s (#3147)", (name, shown) => {
    const { ask, showMessageBox } = setUp(name);
    void ask();
    expect(showMessageBox.mock.calls[0]?.[1].detail).toMatch(
      new RegExp(`^\u201C${shown}\u201D is about to close, `, "u"),
    );
  });

  it("leaves only for Close Without Saving", async () => {
    const { ask, answers } = setUp();
    const asked = ask();
    answers[0]?.(1);
    expect(await asked).toBe("leave");
  });

  it("asks once at a time, and afresh once it's answered", async () => {
    const { ask, answers, showMessageBox } = setUp();
    const both = [ask(), ask()];
    expect(showMessageBox).toHaveBeenCalledOnce();
    answers[0]?.(1);
    expect(await Promise.all(both)).toEqual(["leave", "leave"]);

    void ask();
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });
});
