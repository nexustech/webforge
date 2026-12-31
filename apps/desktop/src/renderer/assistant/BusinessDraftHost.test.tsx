// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftRequest, DraftResult } from "../../shared/ipc/assistant.js";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession } from "../editor/editor-session.js";
import { createFakeAssistant, type FakeAssistantOptions } from "../testing/fake-assistant.js";
import { BusinessDraftHost } from "./BusinessDraftHost.js";

afterEach(cleanup);

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
const ABOUT = "Sourdough and rye, baked in Leeds since 1990.";

function setUp(options: FakeAssistantOptions = {}, about: string | null = ABOUT, language = "en") {
  const site = starterSite({ name: "Rise Bakery" });
  site.settings.general.language = language;
  const session = createEditorSession(() => siteLibrary, site);
  const asked: DraftRequest[] = [];
  const api = createFakeAssistant({
    delayMs: 0,
    draft: (request) => {
      asked.push(request);
      return { status: "ok", texts: ["Bread worth the walk", "Baked every morning."], costUsd: 0 };
    },
    ...options,
  });
  const takeAbout = vi.fn(async () => about);
  render(
    <BusinessDraftHost session={session} api={api} takeAbout={takeAbout} sessionId={SESSION} />,
  );
  return { session, api, asked, takeAbout, user: userEvent.setup({ delay: null }) };
}

const heading = (session: ReturnType<typeof setUp>["session"]) => {
  const site = session.history.document.getState();
  const content = site.pages[site.homePageId]?.doc.content[0]?.props.content;
  return Array.isArray(content) ? content.map((node) => node.props.text) : [];
};

describe("the quick start's business step, once the site opens (QS-7, #873)", () => {
  it("drafts the pages' words from the paragraph, for the person to change and use", async () => {
    const { session, asked, takeAbout, user } = setUp();
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    const boxes = await within(dialog).findAllByRole("textbox");
    expect(takeAbout).toHaveBeenCalledWith(SESSION);
    expect(asked[0]).toMatchObject({ kind: "business", business: { about: ABOUT } });
    expect(boxes.map((box) => (box as HTMLTextAreaElement).value)).toEqual([
      "Bread worth the walk",
      "Baked every morning.",
    ]);

    await user.clear(boxes[0] as HTMLElement);
    await user.type(boxes[0] as HTMLElement, "Rise and shine");
    await user.click(within(dialog).getByRole("button", { name: "Use These" }));

    expect(heading(session)).toEqual(["Rise and shine", "<p>Baked every morning.</p>"]);
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "AI (Assistant): Wrote the home and About pages' words",
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([true, false])(
    "says what they told it couldn't be read, with the assistant on: %s (#3138)",
    async (enabled) => {
      const said = vi.spyOn(toast, "error").mockImplementation(() => "");
      const api = createFakeAssistant({ delayMs: 0, status: { enabled } });
      const read = vi.spyOn(api, "status");
      render(
        <BusinessDraftHost
          session={createEditorSession(() => siteLibrary, starterSite())}
          api={api}
          takeAbout={() => Promise.reject(new Error("gone"))}
          sessionId={SESSION}
        />,
      );
      await vi.waitFor(() => expect(read).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      // With it off, nothing would have been written.
      expect(said.mock.calls).toEqual(
        enabled ? [[t("assistant.business.readFailed"), UNTIL_CLOSED]] : [],
      );
      said.mockRestore();
    },
  );

  it("says so too when it couldn't be read whether the assistant is on (#3138)", async () => {
    const said = vi.spyOn(toast, "error").mockImplementation(() => "");
    const api = createFakeAssistant({ delayMs: 0 });
    vi.spyOn(api, "status").mockRejectedValueOnce(new Error("gone"));
    render(
      <BusinessDraftHost
        session={createEditorSession(() => siteLibrary, starterSite())}
        api={api}
        takeAbout={async () => ABOUT}
        sessionId={SESSION}
      />,
    );
    await vi.waitFor(() =>
      expect(said.mock.calls).toEqual([[t("assistant.business.readFailed"), UNTIL_CLOSED]]),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    said.mockRestore();
  });

  it("lists the texts that hold examples, and marks them as kept (#1228, WN-3)", async () => {
    // The stand-in model: a price nobody gave, unflagged, then a text it flags itself.
    const { session, user } = setUp({
      draft: () => ({
        status: "ok",
        texts: ["Loaves from £3.50", "Baked every morning in Leeds."],
        examples: [false, true],
        costUsd: 0,
      }),
    });
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    await within(dialog).findAllByRole("textbox");
    expect(
      within(dialog).getByText(
        "2 texts hold examples for details you didn't give: check them before you publish.",
      ),
    ).toBeDefined();
    // Each text says so to a screen reader too.
    const [first] = within(dialog).getAllByRole("textbox");
    expect(first?.getAttribute("aria-describedby")).not.toBeNull();
    // One the person changes is theirs: it leaves the list and the count, until it's as it was.
    await user.type(first as HTMLElement, "0");
    expect(first?.getAttribute("aria-describedby")).toBeNull();
    expect(within(dialog).getAllByText("Example")).toHaveLength(1);
    expect(within(dialog).getByText(/^1 text holds an example/)).toBeDefined();
    await user.type(first as HTMLElement, "{Backspace}");

    await user.click(within(dialog).getByRole("button", { name: "Use These" }));
    const site = session.history.document.getState();
    const content = site.pages[site.homePageId]?.doc.content[0]?.props.content;
    const marks = Array.isArray(content)
      ? content.map((node: { props: { examples?: unknown } }) => node.props.examples)
      : [];
    expect(marks.slice(0, 2)).toEqual([{ text: true }, { text: true }]);
  });

  it("keeps the list's place as the person corrects the last example (#3155)", async () => {
    const { user } = setUp({
      draft: () => ({
        status: "ok",
        texts: ["Loaves from £3.50", "Baked every morning."],
        costUsd: 0,
      }),
    });
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    const [first] = await within(dialog).findAllByRole("textbox");
    const note = within(dialog).getByText(/^1 text holds an example/);
    expect(note.classList.contains("invisible")).toBe(false);
    await user.type(first as HTMLElement, "0");
    expect(within(dialog).getByText(/holds an example/)).toBe(note);
    expect(note.classList.contains("invisible")).toBe(true);
    // Back as it was, it's an example again.
    await user.type(first as HTMLElement, "{Backspace}");
    expect(note.classList.contains("invisible")).toBe(false);
  });

  /** A click on the dimmed background, where a second click lands once the dialog is shorter. */
  const clickOutside = () => {
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    if (overlay === null) throw new Error("No overlay");
    return userEvent.setup({ delay: null, pointerEventsCheck: 0 }).click(overlay);
  };

  it("stays open on a click outside while the site's question is asked (#3155)", async () => {
    setUp({ siteConsent: { asked: false, allowed: false } });
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    await within(dialog).findByRole("button", { name: "Use on This Site" });
    await clickOutside();
    expect(within(dialog).getByRole("button", { name: "Use on This Site" })).toBeDefined();
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("asks this site's question in place first", async () => {
    const { user } = setUp({ siteConsent: { asked: false, allowed: false } });
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    await user.click(await within(dialog).findByRole("button", { name: "Use on This Site" }));
    expect(await within(dialog).findAllByRole("textbox")).toHaveLength(2);
  });

  it("keeps the template's words on Cancel, and says why there's no draft", async () => {
    const { session, user } = setUp({ draft: { status: "limit-reached" } });
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    await within(dialog).findByRole("alert");
    expect(within(dialog).queryByRole("button", { name: "Use These" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Keep the Template's Words" }));
    expect(session.history.entries()).toEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks for words in the site's language, which stays when there's no draft (#3150)", async () => {
    const asked: DraftRequest[] = [];
    const { session, user } = setUp(
      {
        draft: (request) => {
          asked.push(request);
          return { status: "limit-reached" };
        },
      },
      ABOUT,
      "fr",
    );
    const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
    await within(dialog).findByRole("alert");
    await user.click(within(dialog).getByRole("button", { name: "Keep the Template's Words" }));

    expect(asked[0]).toMatchObject({ kind: "business", language: "fr" });
    expect(session.history.document.getState().settings.general.language).toBe("fr");
  });

  describe("in parts (#3155)", () => {
    type Business = Extract<DraftRequest, { kind: "business" }>;

    /**
     * A site with 100 headings to write, so three parts, each answered when the test says: the
     * texts asked with "written" after each, unless it gives something else.
     */
    async function inParts() {
      const site = starterSite({ name: "Rise Bakery" });
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      home.doc.content = Array.from({ length: 100 }, (_, index) => ({
        type: "Heading",
        props: { id: `h${index}`, text: `Sample ${index}` },
      }));
      const session = createEditorSession(() => siteLibrary, site);
      const asked: Business[] = [];
      const waiting: ((result: DraftResult) => void)[] = [];
      const cancelDraft = vi.fn(async () => null);
      const api = {
        ...createFakeAssistant({ delayMs: 0 }),
        cancelDraft,
        draft: (_session: string, request: DraftRequest) => {
          asked.push(request as Business);
          return new Promise<DraftResult>((resolve) => waiting.push(resolve));
        },
      };
      render(
        <BusinessDraftHost
          session={session}
          api={api}
          takeAbout={async () => ABOUT}
          sessionId={SESSION}
        />,
      );
      /** Answers the part asked `nth`, once it has been. */
      const answer = async (nth: number, result?: DraftResult) => {
        await vi.waitFor(() => expect(asked).toHaveLength(nth));
        const texts = asked[nth - 1]?.texts.map(({ sample }) => `${sample}, written`) ?? [];
        await act(async () => waiting[nth - 1]?.(result ?? { status: "ok", texts, costUsd: 0 }));
      };
      const headings = () =>
        session.history.document
          .getState()
          .pages[site.homePageId]?.doc.content.map((node) => node.props.text);
      const user = userEvent.setup({ delay: null });
      const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
      const inside = within(dialog);
      const boxes = () => inside.queryAllByRole<HTMLTextAreaElement>("textbox");
      const press = (name: string) => user.click(inside.getByRole("button", { name }));
      return { session, asked, answer, cancelDraft, headings, user, inside, boxes, press };
    }
    const labels = (session: ReturnType<typeof createEditorSession>) =>
      session.history.entries().map((entry) => entry.label);
    const SOME = "AI (Assistant): Wrote some of the home and About pages' words";

    it("shows each part as it comes, to read until the last has, then uses them all", async () => {
      const { session, asked, answer, headings, inside, boxes, press } = await inParts();
      await vi.waitFor(() =>
        expect(inside.getByRole("status").textContent).toContain("part 1 of 3"),
      );
      expect(inside.queryByRole("button", { name: "Stop Writing" })).toBeNull();
      await answer(1);
      expect(boxes()).toHaveLength(34);
      expect(boxes().every((box) => box.readOnly)).toBe(true);
      expect(inside.getByRole("status").textContent).toContain("part 2 of 3");
      expect(inside.queryByRole("button", { name: "Use These" })).toBeNull();
      expect(inside.queryByText(/The assistant wrote/)).toBeNull();
      await answer(2);
      await answer(3);
      expect(inside.getByText(/change what you like/)).toBeTruthy();
      expect(boxes()).toHaveLength(100);
      expect(boxes().some((box) => box.readOnly)).toBe(false);
      expect(inside.queryByRole("status")).toBeNull();
      expect(asked).toHaveLength(3);

      await press("Use These");
      expect(headings()).toEqual(
        Array.from({ length: 100 }, (_, index) => `Sample ${index}, written`),
      );
      expect(labels(session)).toEqual(["AI (Assistant): Wrote the home and About pages' words"]);
      session.history.undo();
      expect(headings()?.[99]).toBe("Sample 99");
    });

    it("keeps what's written when a later part fails, and writes only the rest", async () => {
      const { session, asked, answer, headings, user, inside, boxes, press } = await inParts();
      await answer(1);
      await answer(2, { status: "provider-error" });
      expect(inside.getByRole("alert").textContent).toContain(
        "couldn't answer. Click Write the Rest",
      );
      expect(inside.queryByText(/The assistant wrote/)).toBeNull();
      expect(boxes()).toHaveLength(34);
      const left = inside.getByRole("region", { name: "Still the template's words" });
      expect(within(left).getAllByRole("listitem")).toHaveLength(66);
      expect(left.textContent).toContain("Sample 34");

      const first = boxes()[0] as HTMLElement;
      await user.clear(first);
      await user.type(first, "Rise and shine");
      await press("Write the Rest");
      await answer(3);
      expect(asked[2]?.texts[0]?.sample).toBe("Sample 34");
      expect(asked[2]?.written?.[0]?.text).toBe("Rise and shine");
      await answer(4);
      await press("Use These");
      expect(headings()?.[0]).toBe("Rise and shine");
      expect(headings()?.[99]).toBe("Sample 99, written");
      expect(labels(session)).toHaveLength(1);
    });

    it("stops part-way, drops the part that comes late, and uses what's written", async () => {
      const { session, answer, cancelDraft, headings, inside, boxes, press } = await inParts();
      await answer(1);
      await press("Stop Writing");
      expect(cancelDraft).toHaveBeenCalledOnce();
      expect(inside.getByRole("status").textContent).toContain("You stopped the writing.");
      // On what the button did, never on one that throws the words away.
      expect(document.activeElement).toBe(inside.getByRole("status"));
      await answer(2);
      expect(boxes()).toHaveLength(34);
      expect(boxes().some((box) => box.readOnly)).toBe(false);

      await press("Use These");
      expect(headings()?.slice(33, 35)).toEqual(["Sample 33, written", "Sample 34"]);
      expect(labels(session)).toEqual([SOME]);
    });

    it("stays open on a click outside until all the words are written", async () => {
      const { answer, inside, press } = await inParts();
      await vi.waitFor(() =>
        expect(inside.getByRole("status").textContent).toContain("part 1 of 3"),
      );
      await clickOutside();
      expect(screen.queryByRole("dialog")).not.toBeNull();
      await answer(1);
      await answer(2);
      await answer(3);
      // Try Again clears the words: a second click lands outside the shorter dialog.
      await press("Try Again");
      await clickOutside();
      expect(screen.queryByRole("dialog")).not.toBeNull();
      await answer(4);
      await answer(5);
      await answer(6);
      await clickOutside();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("asks about the person's changes on Esc once they've made some", async () => {
      const { answer, user, boxes, press } = await inParts();
      await answer(1);
      await press("Stop Writing");
      await user.type(boxes()[0] as HTMLElement, "!");
      await user.keyboard("{Escape}");
      const question = await screen.findByRole("alertdialog");
      expect(question.textContent).toContain("Discard your changes?");
    });

    it("puts Stop Writing beside the message, where no button ever takes its place", async () => {
      const { answer, inside, press } = await inParts();
      const stop = () => inside.getByRole("button", { name: "Stop Writing" });
      /** The box the message and Stop Writing are in, which the stopped or failed one keeps. */
      const box = (role: "status" | "alert") => inside.getByRole(role).parentElement as HTMLElement;
      await answer(1);
      expect(box("status").contains(stop())).toBe(true);
      expect(stop().closest('[data-slot="dialog-footer"]')).toBeNull();
      await press("Stop Writing");
      expect(within(box("status")).queryAllByRole("button")).toEqual([]);
      await press("Write the Rest");
      expect(box("status").contains(stop())).toBe(true);
      await answer(3, { status: "offline" });
      expect(within(box("alert")).queryAllByRole("button")).toEqual([]);
    });

    it("starts afresh on Try Again, once all is written or when the first part fails", async () => {
      const { asked, answer, inside, boxes, press } = await inParts();
      await answer(1, { status: "offline" });
      expect(boxes()).toEqual([]);
      expect(inside.queryByRole("button", { name: "Use These" })).toBeNull();
      await press("Try Again");
      await answer(2);
      await answer(3);
      await answer(4);
      await press("Try Again");
      expect(boxes()).toEqual([]);
      await answer(5);
      expect(asked[4]).toEqual(asked[0]);
    });

    it("asks before Esc throws written words away, unless they're all written and unchanged", async () => {
      const { answer, user, inside } = await inParts();
      await answer(1);
      await user.keyboard("{Escape}");
      const question = await screen.findByRole("alertdialog");
      expect(question.textContent).toContain("Discard the assistant's words?");
      expect(inside.getByText(/part 2 of 3/)).toBeDefined();
      await user.click(within(question).getAllByRole("button")[0] as HTMLElement);
      await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      await answer(2);
      await answer(3);
      await user.keyboard("{Escape}");
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });
  });

  it("shows nothing without a paragraph, or while the assistant is off", async () => {
    const without = setUp({}, null);
    await vi.waitFor(() => expect(without.takeAbout).toHaveBeenCalled());
    cleanup();
    const off = setUp({ status: { enabled: false } });
    await vi.waitFor(() => expect(off.takeAbout).toHaveBeenCalled());
    await off.api.status();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(off.asked).toEqual([]);
  });
});
