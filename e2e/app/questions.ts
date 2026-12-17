import { expect, type Locator } from "@playwright/test";
import { expectGone } from "./gone.js";

/** How {@link answerQuestion} finds the answer's button. */
type AnswerOptions = {
  /** Whether the button's name is `answer` exactly, rather than containing it. */
  readonly exact?: boolean;
};

/**
 * Waits for `question`, an alert dialog, to be ready for a click: the focus inside it, as an alert
 * dialog puts it there on opening. Before anything else is clicked in it, such as its *Don't ask
 * again* box; {@link answerQuestion} waits for it itself.
 */
export async function questionReady(question: Locator, what: string): Promise<void> {
  await expect(question.locator(":focus"), `${what}: ready, with the focus inside it`).toHaveCount(
    1,
  );
}

/**
 * Answers `question`, an alert dialog (`ConfirmDialog`'s, or any other), with its button `answer`
 * once it's ready, and waits for it to leave the page. Every click on a question's answer goes
 * through here (#2598, anti-pattern 36).
 *
 * Ready means the focus is inside it, as an alert dialog puts it there on opening (on Cancel, for
 * `ConfirmDialog`). A click sooner was lost twice on Windows CI: it reached the button, took about
 * 100 ms and threw nothing, but ran no handler, and the question stayed open (#2216, #2598). Why is
 * unknown: #2216's didn't come back in 100 runs here, 40 with the renderer slowed six times, and a
 * person doesn't press that fast once a question appears.
 *
 * Gone before the caller checks anything else: while a question is open, the window behind it is
 * hidden from the accessibility tree, so counting what the answer removed reads 0 either way
 * (#2216). If it stays, {@link expectGone} says what kept it.
 */
export async function answerQuestion(
  question: Locator,
  answer: string | RegExp,
  what: string,
  { exact }: AnswerOptions = {},
): Promise<void> {
  await questionReady(question, what);
  await question
    .getByRole("button", { name: answer, ...(exact === undefined ? {} : { exact }) })
    .click();
  await expectGone(question, what);
}
