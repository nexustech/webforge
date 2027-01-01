// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { reason } from "@webforge/i18n";
import { componentProblem } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftDrawn } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import * as add from "../add/index.js";
import {
  CARD,
  DRAWN,
  draftPreviewsForTest,
  reviewForTest,
  writeByAi,
} from "../testing/component-review.test-helper.js";
import type { DraftPreviewSource } from "./draft-previews.js";
import { ReviewComponentDialog } from "./ReviewComponentDialog.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The dialog, open on the card, once main has answered. */
async function open(
  options: Parameters<typeof reviewForTest> = [],
  previews: DraftPreviewSource = draftPreviewsForTest,
) {
  const review = reviewForTest(...options);
  const { controller, preferences } = review;
  render(
    <ReviewComponentDialog controller={controller} previews={previews} preferences={preferences} />,
  );
  await act(async () => {
    void review.open();
  });
  return { ...review, user: userEvent.setup({ delay: null }) };
}

/** {@link open}, with the picture there to be seen, if it was drawn. */
async function show(...options: Parameters<typeof reviewForTest>) {
  const review = await open(options);
  await pictured(review);
  return review;
}

/** Once the picture of a drawn one is there to be seen. */
const pictured = ({ state }: Pick<ReturnType<typeof reviewForTest>, "state">) =>
  waitFor(() => {
    const now = state();
    expect(now.step === "open" && now.picture.status === "drawn").toBe(false);
  });

const button = (name: string) => screen.getByRole("button", { name });
const isOff = (name: string) => button(name).getAttribute("aria-disabled") === "true";

describe("the review dialog (C12, #2170)", () => {
  it("names it, says whose it is, and draws it in a frame that runs no scripts", async () => {
    await show();
    const dialog = screen.getByRole("dialog", { name: "Keep the Code in “Price card”?" });
    expect(dialog.textContent).toContain("The assistant made this.");
    const preview = screen.getByRole("region", { name: "Preview" });
    await waitFor(() =>
      expect(preview.querySelector("iframe")?.getAttribute("srcdoc")).toContain("Large tin"),
    );
    for (const frame of document.querySelectorAll("iframe")) {
      expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    }
    expect(isOff("Keep the Code")).toBe(false);
  });

  it("measures it as wide as a phone, whose scrollbar takes no room", async () => {
    await show();
    const frame = await waitFor(() => {
      const found = document.querySelector<HTMLIFrameElement>("[inert] iframe");
      if (found === null) throw new Error("not drawn yet");
      return found;
    });
    const page = document.implementation.createHTMLDocument();
    Object.defineProperty(frame, "contentDocument", { value: page });
    fireEvent.load(frame);
    expect(frame.style.width).toBe("375px");
    expect(page.documentElement.style.getPropertyValue("scrollbar-width")).toBe("none");
  });

  it("keeps it, discards it, or leaves it, as the buttons say", async () => {
    const kept = await show();
    await kept.user.click(button("Keep the Code"));
    expect(kept.trust.trustSource).toHaveBeenCalledExactlyOnceWith(CARD.source);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    cleanup();

    const gone = await show();
    await gone.user.click(button("Discard"));
    await waitFor(() => expect(gone.own()).toBeUndefined());
    cleanup();

    const left = await show();
    await left.user.click(button("Not Now"));
    await waitFor(() => expect(left.state().step).toBe("closed"));
    expect(left.own()).toEqual(CARD);
    expect(left.trust.trustSource).not.toHaveBeenCalled();
  });

  it("does nothing for a double-click's second click", async () => {
    const { user, trust, state } = await show();
    button("Keep the Code").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    expect(trust.trustSource).not.toHaveBeenCalled();
    expect(state().step).toBe("open");
    await user.click(button("Not Now"));
  });

  it("can't be kept while it's being drawn, and can be discarded or left", async () => {
    const { user, trust } = await show({ drawDraft: () => new Promise(() => undefined) });
    expect(isOff("Keep the Code")).toBe(true);
    expect(isOff("Discard")).toBe(false);
    await user.hover(button("Keep the Code"));
    expect(await screen.findByRole("tooltip")).toHaveProperty(
      "textContent",
      expect.stringContaining("Being drawn: wait until you can see it."),
    );
    await user.click(button("Keep the Code"));
    expect(trust.trustSource).not.toHaveBeenCalled();
  });

  it("says when it couldn't be drawn, with Try Again only where that can help", async () => {
    const answers: DraftDrawn[] = [
      { drawing: { status: "failed", reason: "start" }, warnings: [] },
      { drawing: { status: "failed", reason: "threw" }, warnings: [] },
    ];
    const { user } = await show({ drawDraft: async () => answers.shift() ?? DRAWN });
    expect(screen.getByRole("alert").textContent).toContain("just now");
    await user.click(button("Try Again"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("can't keep"));
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(isOff("Keep the Code")).toBe(true);
  });

  it("is being drawn until its picture is there to be seen (#3222)", async () => {
    let compiled: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => (compiled = resolve));
    const review = await open([], {
      ...draftPreviewsForTest,
      compileCss: async (request) => {
        await waiting;
        return draftPreviewsForTest.compileCss(request);
      },
    });
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-busy")).toBe("true");
    expect(isOff("Keep the Code")).toBe(true);
    expect(await screen.findByText("Drawing “Price card”…", {}, { timeout: 3_000 })).toBeDefined();
    compiled();
    await pictured(review);
    expect(isOff("Keep the Code")).toBe(false);
    expect(dialog.getAttribute("aria-busy")).toBe("false");
    expect(screen.queryByText("Drawing “Price card”…")).toBeNull();
  });

  it("says when its styles couldn't be made, with Try Again, and can't be kept (#3222)", async () => {
    const compileCss = vi
      .fn<DraftPreviewSource["compileCss"]>(draftPreviewsForTest.compileCss)
      .mockResolvedValue({ status: "failed", retry: false });
    const { user, state } = await open([], { ...draftPreviewsForTest, compileCss });
    expect((await screen.findByRole("alert")).textContent).toContain("just now");
    expect(isOff("Keep the Code")).toBe(true);
    compileCss.mockImplementation(draftPreviewsForTest.compileCss);
    await user.click(button("Try Again"));
    await pictured({ state });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(isOff("Keep the Code")).toBe(false);
  });

  it("offers Try Again after a hang or a crash, and the AI after that", async () => {
    await show({
      drawDraft: async () => ({ drawing: { status: "failed", reason: "failing" }, warnings: [] }),
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "Webforge couldn't draw this. Try again and, if it still can't, ask the AI to fix it.",
    );
    expect(button("Try Again")).toBeDefined();
  });

  it("can't be discarded in Content mode, and can be kept", async () => {
    const { user, preferences } = await show({}, starterSite(), [], "content");
    expect(isOff("Discard")).toBe(true);
    await user.hover(button("Discard"));
    expect((await screen.findByRole("tooltip")).textContent).toContain(
      reason("shell.disabled.layoutLocked"),
    );
    expect(isOff("Keep the Code")).toBe(false);
    act(() => preferences.changeMode("design"));
    expect(isOff("Discard")).toBe(false);
  });

  it("can't be discarded when what was kept couldn't be found out", async () => {
    const review = reviewForTest();
    vi.spyOn(review.trust, "untrustedSources").mockResolvedValue(undefined);
    render(
      <ReviewComponentDialog
        controller={review.controller}
        previews={draftPreviewsForTest}
        preferences={review.preferences}
      />,
    );
    await act(async () => {
      void review.open();
    });
    expect(isOff("Discard")).toBe(true);
    await userEvent.setup({ delay: null }).hover(button("Discard"));
    expect((await screen.findByRole("tooltip")).textContent).toContain("open it again");
  });

  it("lists what the check warned of, and says when other code may be in it", async () => {
    const other = { ...CARD, id: "other00000000000" as typeof CARD.id, type: "custom:other" };
    await show(
      {
        drawDraft: async () => ({
          ...DRAWN,
          warnings: [componentProblem("effect", { line: 4, name: "useEffect" })],
        }),
      },
      { ...starterSite(), components: { [other.id]: { ...other, source: "theirs" } } },
    );
    const about = screen.getByRole("dialog");
    expect(about.textContent).toContain("Line 4");
    expect(about.textContent).toContain("never runs on the finished website");
    // Beside the question of trust: a plain line, not a warning, as most of the time it's nothing.
    const beside = screen.getByText(/^Your site also came with code you haven't kept/);
    expect(beside.previousElementSibling?.textContent).toContain("Keep the code only if you trust");
  });

  it("says when part of it is past a phone's edge, for the version shown alone", async () => {
    let measured: (isPast: boolean) => void = () => undefined;
    vi.spyOn(add, "createPhoneEdge").mockImplementation(() => (_node, onMeasured) => {
      measured = onMeasured;
      return null;
    });
    const { session } = await show();
    const SAID = /past the edge of the screen/;
    expect(screen.queryByText(SAID)).toBeNull();
    act(() => measured(true));
    expect(screen.getByText(SAID)).toBeDefined();
    await act(async () => {
      writeByAi(session, { ...CARD, source: "newer code" });
    });
    expect(
      screen.getByText("This has changed since you opened it. Here's the new one."),
    ).toBeDefined();
    expect(screen.queryByText(SAID)).toBeNull();
  });

  it("stays open and says so when it couldn't be kept or discarded", async () => {
    const { user, trust, remove } = await show();
    vi.mocked(trust.trustSource).mockResolvedValueOnce(false);
    await user.click(button("Keep the Code"));
    expect((await screen.findByRole("alert")).textContent).toContain("couldn't remember");
    remove.mockRejectedValueOnce(new Error("gone"));
    await user.click(button("Discard"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("couldn't discard this"),
    );
  });
});
