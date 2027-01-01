// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Finding } from "@webforge/site-check";
import { siteLibrary } from "@webforge/site-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { createEditorSession, type EditorSession } from "../editor/editor-session.js";
import { createFakeAssistant, type FakeAssistantOptions } from "../testing/fake-assistant.js";
import { type SiteCheckAssistant, useAssistantWrites } from "./assistant-writes.js";

afterEach(cleanup);

const SESSION = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";

/** One finding's *Write One…*, as the panel draws it, and the dialog. */
function WriteOne({
  session,
  assistant,
  finding,
}: {
  readonly session: EditorSession;
  readonly assistant: SiteCheckAssistant;
  readonly finding: Finding;
}) {
  const writes = useAssistantWrites(session, assistant);
  const write = writes.writeFor("pageDescriptions", finding);
  return (
    <>
      {write === undefined ? null : (
        <button type="button" onClick={write}>
          Write One…
        </button>
      )}
      {writes.dialog}
    </>
  );
}

function setUp(options: FakeAssistantOptions = {}) {
  const session = createEditorSession(() => siteLibrary, starterSite({ name: "Rise Bakery" }));
  const home = session.history.document.getState().homePageId;
  const api = createFakeAssistant({ delayMs: 0, ...options });
  render(
    <WriteOne
      session={session}
      assistant={{ api, sessionId: SESSION }}
      finding={{ key: home, place: { kind: "page", pageId: home } }}
    />,
  );
  return { session, home, api, user: userEvent.setup({ delay: null }) };
}

describe("Site Check's Write One… (#873)", () => {
  it("isn't there while the assistant is off", async () => {
    const { api } = setUp({ status: { enabled: false } });
    await api.status();
    expect(screen.queryByRole("button", { name: "Write One…" })).toBeNull();
  });

  it("drafts a description, shown as a search result, for the person to change and use", async () => {
    const { session, home, user } = setUp({
      draft: { status: "ok", texts: ["Sourdough baked daily in Leeds."], costUsd: 0.001 },
    });
    await user.click(await screen.findByRole("button", { name: "Write One…" }));
    const dialog = await screen.findByRole("dialog", { name: "Write a Description" });
    const box = await within(dialog).findByRole("textbox", { name: "Description" });
    expect(box).toHaveProperty("value", "Sourdough baked daily in Leeds.");
    within(dialog).getAllByText("Sourdough baked daily in Leeds.", { exact: false });

    await user.clear(box);
    await user.type(box, "Sourdough and rye, baked daily.");
    await user.click(within(dialog).getByRole("button", { name: "Use This" }));

    const site = session.history.document.getState();
    expect(site.pages[home]?.settings.description).toBe("Sourdough and rye, baked daily.");
    expect(session.history.entries().map((entry) => entry.label)).toEqual([
      "AI (Assistant): Wrote the description of “Rise Bakery”",
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says why Use This is off while the text is empty, and uses nothing (#1451)", async () => {
    const { session, user } = setUp({
      draft: { status: "ok", texts: ["Sourdough baked daily in Leeds."], costUsd: 0.001 },
    });
    await user.click(await screen.findByRole("button", { name: "Write One…" }));
    const dialog = await screen.findByRole("dialog", { name: "Write a Description" });
    await user.clear(await within(dialog).findByRole("textbox", { name: "Description" }));
    const use = within(dialog).getByRole("button", { name: "Use This" });
    expect(use.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(use.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "No text yet: write it first.",
    );
    await user.click(use);
    expect(session.history.entries()).toEqual([]);
    expect(screen.getByRole("dialog", { name: "Write a Description" })).toBeTruthy();
  });

  it("changes nothing on Cancel, and says why there's no draft", async () => {
    const { session, user } = setUp({ draft: { status: "limit-reached" } });
    await user.click(await screen.findByRole("button", { name: "Write One…" }));
    const dialog = await screen.findByRole("dialog", { name: "Write a Description" });
    await within(dialog).findByRole("alert");
    expect(within(dialog).queryByRole("button", { name: "Use This" })).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(session.history.entries()).toEqual([]);
  });

  it("asks this site's question first", async () => {
    const { user } = setUp({
      siteConsent: { asked: false, allowed: false },
      draft: { status: "ok", texts: ["Fresh bread."], costUsd: null },
    });
    await user.click(await screen.findByRole("button", { name: "Write One…" }));
    const dialog = await screen.findByRole("dialog", { name: "Write a Description" });
    await user.click(await within(dialog).findByRole("button", { name: "Use on This Site" }));
    expect(await within(dialog).findByRole("textbox", { name: "Description" })).toHaveProperty(
      "value",
      "Fresh bread.",
    );
  });

  it("asks the question again on Try Again after a no, for the same page (#3212)", async () => {
    const { session, home, api, user } = setUp({
      siteConsent: { asked: true, allowed: false },
      draft: { status: "ok", texts: ["Fresh bread."], costUsd: null },
    });
    const draft = vi.spyOn(api, "draft");
    const before = session.history.document.getState();
    await user.click(await screen.findByRole("button", { name: "Write One…" }));
    const dialog = await screen.findByRole("dialog", { name: "Write a Description" });
    const inside = within(dialog);
    const about = inside.getByText(/description of “Rise Bakery”/).textContent;
    await user.click(await inside.findByRole("button", { name: "Try Again" }));
    await inside.findByRole("button", { name: "Use on This Site" });
    expect(inside.getByText(/description of “Rise Bakery”/).textContent).toBe(about);
    // No again, and Cancel: the site and Site Check are as they were.
    await user.click(inside.getByRole("button", { name: "Not Now" }));
    await inside.findByText("You chose not to use the assistant on this site.");
    await user.click(inside.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(draft).not.toHaveBeenCalled();
    expect(session.history.document.getState()).toBe(before);

    await user.click(screen.getByRole("button", { name: "Write One…" }));
    const next = within(await screen.findByRole("dialog", { name: "Write a Description" }));
    await user.click(await next.findByRole("button", { name: "Try Again" }));
    await user.click(await next.findByRole("button", { name: "Use on This Site" }));
    await next.findByRole("textbox", { name: "Description" });
    await user.click(next.getByRole("button", { name: "Use This" }));
    expect(session.history.document.getState().pages[home]?.settings.description).toBe(
      "Fresh bread.",
    );
  });
});
