import { expect, type Locator } from "@playwright/test";
import { timeForRun } from "./budget.js";
import { expectGone } from "./gone.js";

/** How {@link answerQuestion} finds the answer's button. */
type AnswerOptions = {
  /** Whether the button's name is `answer` exactly, rather than containing it. */
  readonly exact?: boolean;
};

/**
 * Waits for `question`, an alert dialog, to be ready for a click, and fails naming `what` if it
 * isn't. Before anything else is clicked in it, such as its *Don't ask again* box;
 * {@link answerQuestion} waits for it itself.
 *
 * Ready means its opening effects have run:
 * - **It takes the pointer.** Radix's modal layer turns pointer events off for the whole window,
 *   then, a render later, back on for the question alone (its own `pointer-events: auto`). Until
 *   then a press on its buttons reaches none of them.
 * - **The focus is inside it,** where it has a Cancel: an alert dialog puts the focus on its Cancel
 *   as it opens, and on nothing when it has none (the web address's and the code's questions).
 *
 * It may take a while to show after what opened it (a round trip to main): up to 30 s on CI.
 */
export async function questionReady(question: Locator, what: string): Promise<void> {
  await expect(question, `${what}: shown`).toBeVisible({ timeout: timeForRun(30_000) });
  await expect
    .poll(() => question.evaluate((node) => node.style.pointerEvents), {
      message: `${what}: ready, taking the pointer`,
    })
    .toBe("auto");
  if ((await question.locator('[data-slot="alert-dialog-cancel"]').count()) > 0) {
    await expect(
      question.locator(":focus"),
      `${what}: ready, with the focus inside it`,
    ).toHaveCount(1);
  }
}

/**
 * Answers `question`, an alert dialog (`ConfirmDialog`'s, or any other), with its button `answer`
 * once it's ready, and waits for it to leave the page. Every click on a question's answer goes
 * through here (#2598, anti-pattern 36).
 *
 * Ready is {@link questionReady}'s. A click sooner was lost twice on Windows CI: it reached the
 * button, took about 100 ms and threw nothing, but ran no handler, and the question stayed open
 * (#2216, #2598). The likely cause, not shown: Playwright checked the button would take the click,
 * then the question's layer turned pointer events off for the window before the press, and the
 * render that turns them back on for the question came after it. It didn't come back in 100 runs
 * here, 40 with the renderer slowed six times, and a person doesn't press that fast once a
 * question appears.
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
