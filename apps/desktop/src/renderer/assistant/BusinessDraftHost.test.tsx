// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_ERRORS,
  type AssistantErrorCode,
  type AssistantStatus,
  type DraftRequest,
  type DraftResult,
} from "../../shared/ipc/assistant.js";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession } from "../editor/editor-session.js";
import {
  createFakeAssistant,
  FAKE_STATUS,
  type FakeAssistantOptions,
  serverStatus,
} from "../testing/fake-assistant.js";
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
    <BusinessDraftHost
      session={session}
      api={api}
      takeAbout={takeAbout}
      sessionId={SESSION}
      onSettings={() => undefined}
    />,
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
          onSettings={() => undefined}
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
        onSettings={() => undefined}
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
    async function inParts(options: FakeAssistantOptions = {}) {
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
        ...createFakeAssistant({ delayMs: 0, ...options }),
        cancelDraft,
        draft: (_session: string, request: DraftRequest) => {
          asked.push(request as Business);
          return new Promise<DraftResult>((resolve) => waiting.push(resolve));
        },
      };
      const onSettings = vi.fn();
      render(
        <BusinessDraftHost
          session={session}
          api={api}
          takeAbout={async () => ABOUT}
          sessionId={SESSION}
          onSettings={onSettings}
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
      return {
        session,
        api,
        asked,
        answer,
        cancelDraft,
        onSettings,
        headings,
        user,
        inside,
        boxes,
        press,
      };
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
      const box = (role: "status" | "alert") =>
        inside.getByRole(role).parentElement?.parentElement as HTMLElement;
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

    it("leaves no empty space above the list once more is written after the last example goes", async () => {
      const { answer, user, inside, boxes, press } = await inParts();
      const texts = Array.from({ length: 34 }, (_, nth) => (nth === 0 ? "From £3.50" : "Bread"));
      await answer(1, { status: "ok", texts, costUsd: 0 });
      await answer(2, { status: "offline" });
      await user.type(boxes()[0] as HTMLElement, "0");
      expect(inside.queryByText(/holds an example/)).not.toBeNull();
      await press("Write the Rest");
      await answer(3, { status: "offline" });
      expect(inside.queryByText(/holds an example/)).toBeNull();
    });

    describe("on to the assistant's settings and back (#3181)", () => {
      const REACHED = {
        ...FAKE_STATUS,
        month: { ...FAKE_STATUS.month, spentUsd: 5, reached: true },
      };
      const LOCAL: AssistantStatus = {
        ...FAKE_STATUS,
        provider: { kind: "lmstudio", baseUrl: "http://localhost:1234/v1", onLocalNetwork: true },
        reach: "this-computer",
      };
      const AWAY = serverStatus("ai.example.com", { enabled: true });
      const SETTINGS = "Assistant Settings…";

      /** Part 1 written and its first text changed, then part 2 refused with `error`. */
      async function refusedPartWay(error: AssistantErrorCode, options?: FakeAssistantOptions) {
        const made = await inParts(options);
        await made.answer(1);
        await made.answer(2, { status: error });
        const first = made.boxes()[0] as HTMLElement;
        await made.user.clear(first);
        await made.user.type(first, "Rise and shine");
        /** That the words, the change and the texts still to write are as they were. */
        const expectKept = () => {
          expect(made.boxes().map((box) => box.value)).toEqual([
            "Rise and shine",
            ...Array.from({ length: 33 }, (_, nth) => `Sample ${nth + 1}, written`),
          ]);
          const left = made.inside.getByRole("region", { name: "Still the template's words" });
          expect(within(left).getAllByRole("listitem")).toHaveLength(66);
        };
        /** That the part asked `nth` is part 2, from what was told, with the change in it. */
        const expectRestAsked = async (nth: number) => {
          await vi.waitFor(() => expect(made.asked).toHaveLength(nth));
          const request = made.asked[nth - 1];
          expect(request?.business.about).toBe(ABOUT);
          expect(request?.texts[0]?.sample).toBe("Sample 34");
          expect(request?.written?.[0]?.text).toBe("Rise and shine");
        };
        const change = (status: AssistantStatus) =>
          act(async () => made.api.emit({ type: "status", status }));
        const alert = () => made.inside.getByRole("alert").textContent;
        return { ...made, expectKept, expectRestAsked, change, alert };
      }

      /** {@link refusedPartWay} by a model on this computer, on a site not asked yet. */
      const refusedLocal = () =>
        refusedPartWay("model-unavailable", {
          status: LOCAL,
          siteConsent: { asked: false, allowed: false },
        });

      it("keeps the words, the changes and what's left, and has only the rest written", async () => {
        const kept = await refusedPartWay("limit-reached");
        await kept.press(SETTINGS);
        expect(kept.onSettings).toHaveBeenCalledOnce();
        expect(kept.alert()).toContain("This month's limit is reached");
        await kept.change(FAKE_STATUS);
        kept.expectKept();
        // Not that the limit is reached, which it no longer is; and nothing is asked by itself.
        expect(kept.alert()).toContain(t("assistant.business.settingsChangedRest"));
        expect(kept.alert()).not.toContain("limit");
        expect(kept.inside.getByRole("button", { name: SETTINGS })).toBeDefined();
        expect(kept.asked).toHaveLength(2);

        await kept.press("Write the Rest");
        await kept.expectRestAsked(3);
        await kept.answer(3);
        await kept.answer(4);
        await kept.press("Use These");
        expect(kept.headings()?.[0]).toBe("Rise and shine");
        expect(kept.headings()?.[99]).toBe("Sample 99, written");
        expect(labels(kept.session)).toHaveLength(1);
      });

      it("asks again from the same description when nothing was written", async () => {
        const { api, asked, answer, inside, press } = await inParts();
        await answer(1, { status: "limit-reached" });
        await press(SETTINGS);
        await act(async () => api.emit({ type: "status", status: { ...FAKE_STATUS } }));
        expect(inside.getByRole("alert").textContent).toBe(t("assistant.business.settingsChanged"));
        await press("Try Again");
        await answer(2);
        expect(asked[1]).toEqual(asked[0]);
      });

      it("says what stops it now, when the settings changed and something still does", async () => {
        const kept = await refusedPartWay("limit-reached");
        await kept.press(SETTINGS);
        for (const [status, says] of [
          [REACHED, "assistant.error.limit-reached"],
          [{ ...REACHED, model: null }, "assistant.error.no-model"],
          [
            { ...REACHED, model: null, provider: { kind: "openrouter", signedIn: false } },
            "assistant.error.not-signed-in",
          ],
          [{ ...REACHED, enabled: false }, "assistant.error.consent-needed"],
        ] as const) {
          await kept.change(status);
          expect(kept.alert(), says).toContain(t(says));
          expect(kept.inside.getByRole("button", { name: SETTINGS })).toBeDefined();
          kept.expectKept();
        }
        // Turned on again, the rest is written.
        await kept.change(FAKE_STATUS);
        await kept.press("Write the Rest");
        await kept.expectRestAsked(3);
      });

      it.each(["offline", "limit-reached"] as const)(
        "still says why it failed (%s) when main counts what a cut request cost",
        async (error) => {
          const kept = await refusedPartWay(error);
          const said = kept.alert();
          await kept.change({ ...FAKE_STATUS, month: { ...FAKE_STATUS.month, spentUsd: 0.02 } });
          expect(kept.alert()).toBe(said);
        },
      );

      it("still says why it failed when the settings are opened and nothing in them changed", async () => {
        const kept = await refusedPartWay("limit-reached");
        const said = kept.alert();
        await kept.change({ ...FAKE_STATUS, month: { ...FAKE_STATUS.month, spentUsd: 0.02 } });
        await kept.press(SETTINGS);
        expect(kept.alert()).toBe(said);
      });

      it("doesn't go back to the old reason when the settings are opened again", async () => {
        const kept = await refusedPartWay("limit-reached");
        await kept.press(SETTINGS);
        await kept.change({ ...FAKE_STATUS });
        await kept.press(SETTINGS);
        expect(kept.alert()).toContain(t("assistant.business.settingsChangedRest"));
      });

      it("asks this site's question before another provider writes the rest", async () => {
        const kept = await refusedLocal();
        await kept.change(AWAY);
        await kept.press("Write the Rest");
        const allow = await kept.inside.findByRole("button", { name: "Use on This Site" });
        expect(kept.asked).toHaveLength(2);
        await kept.user.click(allow);
        await kept.expectRestAsked(3);
        await kept.answer(3, { status: "offline" });
        kept.expectKept();
      });

      it("keeps the words written when the answer to that question is no", async () => {
        const kept = await refusedLocal();
        await kept.change(AWAY);
        await kept.press("Write the Rest");
        await kept.inside.findByRole("button", { name: "Use on This Site" });
        await kept.press("Not Now");
        await kept.inside.findByText(t("assistant.siteDenied"));
        kept.expectKept();
        expect(kept.asked).toHaveLength(2);
        // Another server is still the site's no; a model on this computer asks nothing.
        await kept.press(SETTINGS);
        await kept.change({ ...AWAY });
        expect(kept.alert()).toContain(t("assistant.siteDenied"));
        await kept.change(LOCAL);
        expect(kept.alert()).toContain(t("assistant.business.settingsChangedRest"));
        await kept.press("Write the Rest");
        await kept.expectRestAsked(3);
      });

      it("leads on from a no to that question with nothing written", async () => {
        const { inside, asked, press } = await inParts({
          siteConsent: { asked: true, allowed: false },
        });
        await inside.findByText(t("assistant.siteDenied"));
        expect(inside.getByRole("button", { name: SETTINGS })).toBeDefined();
        // Opened, it asks nothing; pressed, it asks the question again (#3212).
        await press("Try Again");
        await inside.findByRole("button", { name: "Use on This Site" });
        await press("Not Now");
        await inside.findByText(t("assistant.siteDenied"));
        await press("Try Again");
        await inside.findByRole("button", { name: "Use on This Site" });
        expect(asked).toHaveLength(0);
        await press("Use on This Site");
        await vi.waitFor(() => expect(asked).toHaveLength(1));
      });

      it("asks again on Write the Rest after a no, keeping changes and marks on a second no (#3212)", async () => {
        const made = await inParts({
          status: LOCAL,
          siteConsent: { asked: false, allowed: false },
        });
        const { inside, asked, press, user, boxes } = made;
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        const count = asked[0]?.texts.length ?? 0;
        await made.answer(1, {
          status: "ok",
          texts: Array.from({ length: count }, (_, nth) => `Text ${nth}`),
          examples: Array.from({ length: count }, (_, nth) => nth === 1),
          costUsd: 0,
        });
        await made.answer(2, { status: "model-unavailable" });
        const first = boxes()[0] as HTMLElement;
        await user.clear(first);
        await user.type(first, "Rise and shine");
        await act(async () => made.api.emit({ type: "status", status: AWAY }));
        const words = boxes().map((box) => box.value);
        for (const _ of ["first", "second"]) {
          await press("Write the Rest");
          await inside.findByRole("button", { name: "Use on This Site" });
          await press("Not Now");
          await inside.findByText(t("assistant.siteDenied"));
          expect(boxes().map((box) => box.value)).toEqual(words);
          expect(words[0]).toBe("Rise and shine");
          expect(inside.getAllByText("Example")).toHaveLength(1);
        }
        expect(asked).toHaveLength(2);

        await press("Write the Rest");
        await user.click(await inside.findByRole("button", { name: "Use on This Site" }));
        await vi.waitFor(() => expect(asked).toHaveLength(3));
        expect(asked[2]?.texts[0]?.sample).toBe("Sample 34");
      });

      it("throws nothing away on the second click of a double-click on the settings' Close", async () => {
        const kept = await refusedPartWay("limit-reached");
        const keep = kept.inside.getByRole("button", { name: "Keep the Template's Words" });
        for (const name of ["Write the Rest", "Use These", "Keep the Template's Words"]) {
          fireEvent.click(kept.inside.getByRole("button", { name }), { detail: 2 });
        }
        kept.expectKept();
        expect(kept.asked).toHaveLength(2);
        expect(labels(kept.session)).toEqual([]);
        // One click of its own does.
        fireEvent.click(keep, { detail: 1 });
        expect(screen.queryByRole("dialog")).toBeNull();
      });

      it("says what stops it, not this site's question, once the settings turned it off", async () => {
        const kept = await refusedLocal();
        await kept.press(SETTINGS);
        await kept.change({ ...AWAY, enabled: false });
        await kept.press("Write the Rest");
        await kept.answer(3, { status: "consent-needed" });
        await vi.waitFor(() => expect(kept.alert()).toContain(t("assistant.error.consent-needed")));
        expect(kept.inside.queryByRole("button", { name: "Use on This Site" })).toBeNull();
        kept.expectKept();
      });

      it.each(["unauthorized", "model-unavailable", "insecure-server"] as const)(
        "still says %s when only the limit or the review was changed, and not once more was",
        async (error) => {
          const kept = await refusedPartWay(error);
          const said = kept.alert();
          await kept.press(SETTINGS);
          const month = { ...FAKE_STATUS.month, limitUsd: 10, spentUsd: 0.02 };
          await kept.change({ ...FAKE_STATUS, month });
          expect(kept.alert()).toBe(said);
          const reviewBeforeApplying = !FAKE_STATUS.reviewBeforeApplying;
          await kept.change({ ...FAKE_STATUS, month, reviewBeforeApplying });
          expect(kept.alert()).toBe(said);
          // A key put in place of another: the same status again, but for what main has counted.
          await kept.change({
            ...FAKE_STATUS,
            month: { ...month, spentUsd: 0.03 },
            reviewBeforeApplying,
          });
          expect(kept.alert()).toContain(t("assistant.business.settingsChangedRest"));
          // Which the limit, changed again after it, doesn't take back.
          await kept.change({ ...FAKE_STATUS, reviewBeforeApplying });
          expect(kept.alert()).toContain(t("assistant.business.settingsChangedRest"));
        },
      );

      it("words a failure for the provider it learned of as it asked", async () => {
        const kept = await refusedPartWay("model-unavailable", { status: LOCAL });
        vi.spyOn(kept.api, "status").mockResolvedValue(FAKE_STATUS);
        await kept.press("Write the Rest");
        await kept.answer(3, { status: "consent-needed" });
        await kept.answer(4, { status: "unauthorized" });
        expect(kept.alert()).toContain(t("assistant.error.unauthorized"));
      });

      it("asks this site's question even when it never heard the provider had changed", async () => {
        const kept = await refusedLocal();
        vi.spyOn(kept.api, "status").mockResolvedValue(AWAY);
        await kept.press("Write the Rest");
        await kept.answer(3, { status: "consent-needed" });
        await kept.user.click(await kept.inside.findByRole("button", { name: "Use on This Site" }));
        await kept.expectRestAsked(4);
      });

      it("asks no site question while the assistant is off, though it never heard so", async () => {
        const kept = await refusedLocal();
        vi.spyOn(kept.api, "status").mockResolvedValue({ ...AWAY, enabled: false });
        await kept.press("Write the Rest");
        await kept.answer(3, { status: "consent-needed" });
        await vi.waitFor(() => expect(kept.alert()).toContain(t("assistant.error.consent-needed")));
        expect(kept.inside.queryByRole("button", { name: "Use on This Site" })).toBeNull();
        kept.expectKept();
      });

      it("asks this site's question when it never heard the assistant was on again", async () => {
        const kept = await refusedLocal();
        await kept.change({ ...AWAY, enabled: false });
        vi.spyOn(kept.api, "status").mockResolvedValue(AWAY);
        await kept.press("Write the Rest");
        await kept.answer(3, { status: "consent-needed" });
        await kept.user.click(await kept.inside.findByRole("button", { name: "Use on This Site" }));
        await kept.expectRestAsked(4);
      });

      it("keeps everything when the status can't be read after the settings close", async () => {
        const kept = await refusedPartWay("model-unavailable", { status: LOCAL });
        vi.spyOn(kept.api, "status").mockRejectedValue(new Error("gone"));
        await kept.press("Write the Rest");
        await kept.expectRestAsked(3);
        await kept.answer(3, { status: "consent-needed" });
        await vi.waitFor(() => expect(kept.alert()).toContain(t("assistant.error.consent-needed")));
        kept.expectKept();
      });
    });
  });

  it.each(ASSISTANT_ERRORS)(
    "leads to the assistant's settings from %s only where they put it right (#3181)",
    async (error) => {
      setUp({ draft: { status: error } });
      const dialog = await screen.findByRole("dialog", { name: "Words for Your Pages" });
      const alert = await within(dialog).findByRole("alert");
      const forSettings: readonly AssistantErrorCode[] = [
        "consent-needed",
        "not-signed-in",
        "no-model",
        "limit-reached",
        "unauthorized",
        "model-unavailable",
        "insecure-server",
      ];
      const shown = within(dialog).queryByRole("button", { name: "Assistant Settings…" }) !== null;
      expect(shown).toBe(forSettings.includes(error));
      // Whatever sends the person to Settings has the way there.
      if (alert.textContent?.includes("Settings ›")) expect(shown).toBe(true);
    },
  );

  it("keeps nothing of what they said once its editor has gone (#3181)", async () => {
    // As main gives it: once.
    let about: string | null = ABOUT;
    const takeAbout = vi.fn(async () => {
      const given = about;
      about = null;
      return given;
    });
    const host = () => (
      <BusinessDraftHost
        session={createEditorSession(() => siteLibrary, starterSite())}
        api={createFakeAssistant({ delayMs: 0, draft: { status: "limit-reached" } })}
        takeAbout={takeAbout}
        sessionId={SESSION}
        onSettings={() => undefined}
      />
    );
    const first = render(host());
    await screen.findByRole("dialog", { name: "Words for Your Pages" });
    first.unmount();
    render(host());
    await vi.waitFor(() => expect(takeAbout).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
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
