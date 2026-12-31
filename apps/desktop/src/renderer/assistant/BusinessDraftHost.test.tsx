// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftRequest } from "../../shared/ipc/assistant.js";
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

    await user.click(within(dialog).getByRole("button", { name: "Use These" }));
    const site = session.history.document.getState();
    const content = site.pages[site.homePageId]?.doc.content[0]?.props.content;
    const marks = Array.isArray(content)
      ? content.map((node: { props: { examples?: unknown } }) => node.props.examples)
      : [];
    expect(marks.slice(0, 2)).toEqual([{ text: true }, { text: true }]);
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
