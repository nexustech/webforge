import type { MessageBoxOptions } from "electron";
import { describe, expect, it, vi } from "vitest";
import { createPublishStage } from "./publish/publish-stage.js";
import {
  createLeavingQuestion,
  type LeavingChoice,
  type LeavingQuestionDeps,
} from "./unsaved-question.js";

const NETLIFY: LeavingChoice = new Set(["publishing-netlify"]);
const UNSAVED: LeavingChoice = new Set(["unsaved"]);
/** Nothing to ask, or nothing agreed. */
const NOTHING: LeavingChoice = new Set();

function setUp(name: string | undefined = "Rosa's Bakery", siteOpen = true) {
  const window = { id: 1 };
  const order: string[] = [];
  const clock = { time: 0 };
  const answers: ((response: number) => void)[] = [];
  const showMessageBox = vi.fn((_parent: unknown, _options: MessageBoxOptions) => {
    order.push("box");
    return new Promise((resolve) => {
      answers.push((response) => resolve({ response, checkboxChecked: false }));
    });
  });
  const stage = createPublishStage();
  const question = createLeavingQuestion({
    lifecycle: {
      focusMainWindow: () => {
        order.push("focus");
        return window;
      },
    } as unknown as LeavingQuestionDeps["lifecycle"],
    dialog: { showMessageBox } as unknown as LeavingQuestionDeps["dialog"],
    siteName: () => (siteOpen ? name : undefined),
    publishing: stage.now,
    now: () => clock.time,
  });
  /** Asks, with the latest changes not saved. */
  const ask = () => question.ask({ unsaved: true, dialog: false });
  return { ask, clock, question, stage, answers, order, showMessageBox, window };
}

describe("createLeavingQuestion (#3018)", () => {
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
    expect(await asked).toEqual(UNSAVED);
  });

  it("asks once at a time, and afresh once it's answered", async () => {
    const { ask, answers, showMessageBox } = setUp();
    const both = [ask(), ask()];
    expect(showMessageBox).toHaveBeenCalledOnce();
    answers[0]?.(1);
    expect(await Promise.all(both)).toEqual([UNSAVED, UNSAVED]);

    void ask();
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });
});

describe("the question during a publish (#3178, #3233)", () => {
  const SAVED = { unsaved: false, dialog: false };
  const shown = ({ showMessageBox }: ReturnType<typeof setUp>, at = 0) =>
    showMessageBox.mock.calls[at]?.[1];
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it("asks nothing with the changes saved and no publish at stake", async () => {
    const up = setUp();
    const onAsk = vi.fn();
    expect(await up.question.ask({ ...SAVED, onAsk })).toEqual(NOTHING);
    up.stage.begin("netlify")();
    expect(await up.question.ask({ ...SAVED, onAsk })).toEqual(NOTHING);
    expect(onAsk).not.toHaveBeenCalled();
    expect(up.showMessageBox).not.toHaveBeenCalled();
  });

  it.each([
    [
      "web-host",
      [],
      "Your site is still being published. Close anyway?",
      "If you close now, your website may be left unfinished until you publish again.",
      ["Wait", "Close Anyway"],
    ],
    [
      "netlify",
      [],
      "Your site is still being published to Netlify. Close anyway?",
      "Netlify may put it live after “Rosa's Bakery” closes. Webforge checks the next time you open it, and says what happened.",
      ["Wait", "Close Anyway"],
    ],
    [
      "web-host",
      ["unsaved"],
      "Your latest changes aren't saved, and your site is still being published. Close anyway?",
      "“Rosa's Bakery” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.\n\nYour website may be left unfinished until you publish again.",
      ["Keep Working", "Close Without Saving"],
    ],
    [
      "netlify",
      ["unsaved"],
      "Your latest changes aren't saved, and your site is still being published to Netlify. Close anyway?",
      "“Rosa's Bakery” is about to close, and what isn't saved will be lost. To see why it isn't saved, keep working and look at Not saved in the title bar.\n\nNetlify may still put your site live.",
      ["Keep Working", "Close Without Saving"],
    ],
    [
      undefined,
      ["dialog"],
      "An open dialog has changes that aren't saved. Close anyway?",
      "“Rosa's Bakery” is about to close, and you'll lose them. To keep them, go back and finish in the dialog first.",
      ["Keep Editing", "Close Without Saving"],
    ],
    [
      "web-host",
      ["dialog"],
      "An open dialog has changes that aren't saved, and your site is still being published. Close anyway?",
      "“Rosa's Bakery” is about to close, and you'll lose those changes. Your website may be left unfinished until you publish again.",
      ["Keep Editing", "Close Without Saving"],
    ],
    [
      "netlify",
      ["dialog"],
      "An open dialog has changes that aren't saved, and your site is still being published to Netlify. Close anyway?",
      "“Rosa's Bakery” is about to close, and you'll lose those changes. Netlify may still put your site live.",
      ["Keep Editing", "Close Without Saving"],
    ],
    [
      undefined,
      ["unsaved", "dialog"],
      "Your latest changes aren't saved, and an open dialog has changes too. Close anyway?",
      "“Rosa's Bakery” is about to close, and you'll lose both. To see why your site isn't saved, go back, finish in the dialog, then look at Not saved in the title bar.",
      ["Keep Working", "Close Without Saving"],
    ],
    [
      "web-host",
      ["unsaved", "dialog"],
      "Your latest changes aren't saved, an open dialog has changes too, and your site is still being published. Close anyway?",
      "“Rosa's Bakery” is about to close, and you'll lose both. To see why your site isn't saved, go back, finish in the dialog, then look at Not saved in the title bar.\n\nYour website may be left unfinished until you publish again.",
      ["Keep Working", "Close Without Saving"],
    ],
    [
      "netlify",
      ["unsaved", "dialog"],
      "Your latest changes aren't saved, an open dialog has changes too, and your site is still being published to Netlify. Close anyway?",
      "“Rosa's Bakery” is about to close, and you'll lose both. To see why your site isn't saved, go back, finish in the dialog, then look at Not saved in the title bar.\n\nNetlify may still put your site live.",
      ["Keep Working", "Close Without Saving"],
    ],
  ] satisfies [
    "web-host" | "netlify" | undefined,
    ("unsaved" | "dialog")[],
    string,
    string,
    string[],
  ][])(
    "says so, the safe button chosen: %s, and %j",
    async (host, changes, message, detail, buttons) => {
      const up = setUp();
      if (host !== undefined) up.stage.begin(host);
      const onAsk = vi.fn();
      const asked = up.question.ask({
        unsaved: changes.includes("unsaved"),
        dialog: changes.includes("dialog"),
        onAsk,
      });
      expect(shown(up)).toMatchObject({ message, detail, buttons, defaultId: 0, cancelId: 0 });
      expect(onAsk).toHaveBeenCalledOnce();
      up.answers[0]?.(1);
      const publishing = host === undefined ? [] : [`publishing-${host}` as const];
      expect(await asked).toEqual(new Set([...changes, ...publishing]));
    },
  );

  it("goes, as Wait, once the publish is over, unless changes would be lost too", async () => {
    const alone = setUp();
    const over = alone.stage.begin("netlify");
    const asked = alone.question.ask(SAVED);
    expect(shown(alone)?.signal?.aborted).toBe(false);
    over();
    expect(await asked).toBe("stay");
    expect(shown(alone)?.signal?.aborted).toBe(true);

    const both = setUp();
    const ends = both.stage.begin("netlify");
    const answered = vi.fn();
    const asking = both.question.ask({ unsaved: true, dialog: false }).then(answered);
    ends();
    await settle();
    expect(answered).not.toHaveBeenCalled();
    expect(shown(both)).not.toHaveProperty("signal");
    both.answers[0]?.(1);
    await asking;
    expect(answered).toHaveBeenCalledWith(new Set(["unsaved", "publishing-netlify"]));
  });

  it("asks who comes with changes to lose about them, after a box about the publish alone", async () => {
    const up = setUp();
    up.stage.begin("web-host");
    const closing = up.question.ask(SAVED);
    const switching = up.question.ask({ unsaved: true, dialog: false });
    expect(up.showMessageBox).toHaveBeenCalledOnce();
    up.answers[0]?.(1);
    expect(await closing).toEqual(new Set(["publishing-web-host"]));
    await settle();
    // Close Anyway was no leave to lose them, and the publish isn't asked about again.
    expect(shown(up, 1)?.message).toBe("Your latest changes aren't saved. Close anyway?");
    up.answers[1]?.(0);
    expect(await switching).toBe("stay");
  });

  it("gives both the one answer when the box covered all, or when they stay", async () => {
    const up = setUp();
    up.stage.begin("web-host");
    const all = [up.question.ask({ unsaved: true, dialog: false }), up.question.ask(SAVED)];
    up.answers[0]?.(1);
    // Each told of all the box covered: the second has now agreed to the first's too.
    const covered = new Set(["unsaved", "publishing-web-host"]);
    expect(await Promise.all(all)).toEqual([covered, covered]);
    const stays = [up.question.ask(SAVED), up.question.ask({ unsaved: true, dialog: false })];
    up.answers[1]?.(0);
    expect(await Promise.all(stays)).toEqual(["stay", "stay"]);
    expect(up.showMessageBox).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask again about a publish they agreed to leave", async () => {
    const up = setUp();
    up.stage.begin("netlify");
    expect(await up.question.ask({ ...SAVED, agreed: NETLIFY })).toEqual(NETLIFY);
    void up.question.ask({ unsaved: true, dialog: false, agreed: NETLIFY });
    expect(shown(up)?.message).toBe("Your latest changes aren't saved. Close anyway?");
  });

  it("asks again two minutes after the system said it was ending: another app may have called it off", async () => {
    const up = setUp();
    up.stage.begin("netlify");
    up.question.systemEnding();
    up.clock.time += 119_000;
    expect(await up.question.ask(SAVED)).toEqual(NOTHING);
    up.clock.time += 1_000;
    void up.question.ask(SAVED);
    expect(up.showMessageBox).toHaveBeenCalledOnce();
  });

  it("never asks about one as the system ends, and answers a box up about it as Close Anyway", async () => {
    const up = setUp();
    up.stage.begin("netlify");
    const asked = up.question.ask(SAVED);
    up.question.systemEnding();
    expect(await asked).toEqual(NETLIFY);
    expect(await up.question.ask(SAVED)).toEqual(NOTHING);

    // Changes that can't be saved still ask, in their own words; staying calls the end off.
    const unsaved = up.question.ask({ unsaved: true, dialog: false });
    expect(shown(up, 1)?.message).toBe("Your latest changes aren't saved. Close anyway?");
    up.answers[1]?.(0);
    expect(await unsaved).toBe("stay");
    void up.question.ask(SAVED);
    expect(up.showMessageBox).toHaveBeenCalledTimes(3);
  });
});

describe("the question about an open dialog's changes (#3244)", () => {
  const DIALOG = { unsaved: false, dialog: true };
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it("names no site on the start screen, and My site for one whose name is empty", () => {
    const start = setUp(undefined, false);
    void start.question.ask(DIALOG);
    expect(start.showMessageBox.mock.calls[0]?.[1]).toMatchObject({
      message: "An open dialog has changes that aren't saved. Close anyway?",
      detail:
        "If you close now, you'll lose them. To keep them, go back and finish in the dialog first.",
      buttons: ["Keep Editing", "Close Without Saving"],
    });
    const unnamed = setUp("");
    void unnamed.question.ask(DIALOG);
    expect(unnamed.showMessageBox.mock.calls[0]?.[1].detail).toMatch(/^“My site” is about/);
  });

  it("stays up as a publish ends, and as the system does, which it asks about too", async () => {
    const up = setUp();
    const over = up.stage.begin("netlify");
    const answered = vi.fn();
    const asking = up.question.ask(DIALOG).then(answered);
    over();
    up.question.systemEnding();
    await settle();
    expect(answered).not.toHaveBeenCalled();
    expect(up.showMessageBox.mock.calls[0]?.[1]).not.toHaveProperty("signal");
    up.answers[0]?.(0);
    await asking;
    expect(answered).toHaveBeenCalledWith("stay");
  });

  it("isn't asked again once agreed, and is no leave to lose the site's own changes", async () => {
    const up = setUp();
    const closing = up.question.ask(DIALOG);
    const switching = up.question.ask({ unsaved: true, dialog: true });
    up.answers[0]?.(1);
    const agreed = await closing;
    expect(agreed).toEqual(new Set(["dialog"]));
    await settle();
    expect(up.showMessageBox.mock.calls[1]?.[1].message).toBe(
      "Your latest changes aren't saved. Close anyway?",
    );
    up.answers[1]?.(0);
    expect(await switching).toBe("stay");
    expect(await up.question.ask({ ...DIALOG, agreed: new Set(["dialog"]) })).toEqual(agreed);
    expect(up.showMessageBox).toHaveBeenCalledTimes(2);
  });
});
