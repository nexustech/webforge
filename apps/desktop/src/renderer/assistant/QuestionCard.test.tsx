// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuestionCard } from "./QuestionCard.js";

afterEach(cleanup);

describe("the note while an answer is sent (#2801)", () => {
  it("holds still, keeping the focus and its text, so nothing typed then looks sent", async () => {
    const user = userEvent.setup();
    const onNote = vi.fn();
    const card = (busy: boolean) => (
      <QuestionCard
        question="Which look would you like?"
        answers={["Calm", "Bold"]}
        waiting
        busy={busy}
        note="Keep the logo"
        onNote={onNote}
        onAnswer={() => undefined}
      />
    );
    const { rerender } = render(card(false));
    const note = screen.getByRole("textbox", { name: "Add a note (optional)" });
    await user.type(note, "!");
    expect(onNote).toHaveBeenCalledTimes(1);

    rerender(card(true));
    await user.keyboard("?");
    expect(onNote).toHaveBeenCalledTimes(1);
    expect(note).toHaveProperty("value", "Keep the logo");
    expect(document.activeElement).toBe(note);

    // Not taken after all: typed in again.
    rerender(card(false));
    await user.keyboard("?");
    expect(onNote).toHaveBeenCalledTimes(2);
  });
});

it("still shows a note written for a question that ended unanswered, to copy (#3085)", () => {
  const card = (note: string) => (
    <QuestionCard
      question="Which look would you like?"
      answers={["Calm", "Bold"]}
      waiting={false}
      busy={false}
      note={note}
      onNote={() => undefined}
      onAnswer={() => undefined}
    />
  );
  const { rerender } = render(card("Keep the logo"));
  expect(screen.getByText("Your note").nextElementSibling?.textContent).toBe("Keep the logo");
  rerender(card(""));
  expect(screen.queryByText("Your note")).toBeNull();
});
