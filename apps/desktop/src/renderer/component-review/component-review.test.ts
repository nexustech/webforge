import { componentProblem, type StoredComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DraftDrawn } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import { setFailureLog } from "../log.js";
import { CARD, DRAWN, reviewForTest, writeByAi } from "../testing/component-review.test-helper.js";
import { whoseCodeText } from "./whose-code.js";

/** {@link CARD} with other code. */
const version = (source: string, more: Partial<StoredComponent> = {}): StoredComponent => ({
  ...CARD,
  source,
  ...more,
});

/** The site with a card that came with it. */
const withCard = (source: string) => ({
  ...starterSite(),
  components: { [CARD.id]: version(source) },
});

/** Everything that's on its way, and what it starts. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** What the open dialog holds. */
function shownBy({ state }: Pick<ReturnType<typeof reviewForTest>, "state">) {
  const now = state();
  if (now.step !== "open") throw new Error("The review is closed.");
  return now;
}

afterEach(() => setFailureLog(undefined));

describe("the review of an AI's component (C12, #2170)", () => {
  it("has the site's very code drawn, with its starting words, and trusts nothing by it", async () => {
    const review = reviewForTest();
    void review.open();
    expect(shownBy(review).picture.status).toBe("drawing");
    await settled();
    expect(review.api.drawDraft).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.any(String),
      CARD.source,
      CARD.descriptor.defaults,
    );
    expect(shownBy(review).picture).toMatchObject({
      status: "drawn",
      drawing: { html: "<p>Large tin</p>" },
    });
    expect(review.trust.trustSource).not.toHaveBeenCalled();
  });

  it("draws it as the site's first use has it, without a picture that's gone", async () => {
    const card = version("the card's code", {
      descriptor: {
        ...CARD.descriptor,
        fields: {
          title: { kind: "text", label: "Title" },
          photo: { kind: "media", label: "Photo" },
        },
        defaults: { title: "Large tin" },
      },
    });
    const review = reviewForTest();
    writeByAi(review.session, card);
    review.session.edit("props", "Added", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.push({
        type: card.type,
        props: { id: "one", title: "Small tin", photo: { mediaId: "gone" } },
      });
    });
    void review.open();
    await settled();
    const props = review.api.drawDraft.mock.calls[0]?.[3];
    expect(props).toMatchObject({ title: "Small tin" });
    expect(props?.photo).toBeUndefined();
  });

  it("shows its starting words when its first use shows nothing", async () => {
    const empty = { ...DRAWN, drawing: { status: "drawn", html: "<div></div>" } } as const;
    const answers: DraftDrawn[] = [empty, DRAWN];
    const review = reviewForTest({ drawDraft: async () => answers.shift() ?? empty });
    review.session.edit("props", "Added", (draft) => {
      draft.pages[draft.homePageId]?.doc.content.push({ type: CARD.type, props: { id: "one" } });
    });
    void review.open();
    await settled();
    expect(review.api.drawDraft.mock.calls.at(-1)?.[3]).toEqual(CARD.descriptor.defaults);
    expect(shownBy(review).picture).toMatchObject({
      drawing: { html: "<p>Large tin</p>" },
      node: undefined,
    });
  });

  it("keeps exactly what was shown, with no undo step", async () => {
    const review = reviewForTest();
    const kept = review.open();
    await settled();
    const steps = review.session.history.entries().length;
    await review.controller.keep();
    expect(review.trust.trustSource).toHaveBeenCalledExactlyOnceWith(CARD.source);
    expect(await kept).toBe(true);
    expect(review.state().step).toBe("closed");
    expect(review.session.history.entries()).toHaveLength(steps);
  });

  it("keeps nothing that hasn't been drawn", async () => {
    const review = reviewForTest({ drawDraft: () => new Promise(() => undefined) });
    void review.open();
    await review.controller.keep();
    expect(review.trust.trustSource).not.toHaveBeenCalled();
    expect(review.state().step).toBe("open");
  });

  it("stays open and says so when the code couldn't be kept, or an error stopped it", async () => {
    setFailureLog(async () => undefined);
    const review = reviewForTest();
    void review.open();
    await settled();
    vi.mocked(review.trust.trustSource).mockResolvedValueOnce(false);
    await review.controller.keep();
    expect(shownBy(review)).toMatchObject({ failed: "keep", busy: undefined });
    vi.mocked(review.trust.trustSource).mockRejectedValueOnce(new Error("gone"));
    await review.controller.keep();
    expect(shownBy(review).failed).toBe("keep");
    await review.controller.keep();
    expect(review.state().step).toBe("closed");
  });

  it("closes on Not Now, which changes and trusts nothing, and ends the drawing", async () => {
    const review = reviewForTest({ drawDraft: () => new Promise(() => undefined) });
    const kept = review.open();
    review.controller.close();
    expect(await kept).toBe(false);
    expect(review.state().step).toBe("closed");
    expect(review.api.cancelCheck).toHaveBeenCalledExactlyOnceWith(
      review.api.drawDraft.mock.calls[0]?.[1],
    );
    expect(review.own()).toEqual(CARD);
  });

  it("offers to try again only for a fault that isn't the component's", async () => {
    setFailureLog(async () => undefined);
    const answers: (DraftDrawn | Error)[] = [
      { drawing: { status: "failed", reason: "start" }, warnings: [] },
      new Error("gone"),
      { drawing: { status: "failed", reason: "threw" }, warnings: [] },
    ];
    const review = reviewForTest({
      drawDraft: async () => {
        const next = answers.shift() ?? DRAWN;
        if (next instanceof Error) throw next;
        return next;
      },
    });
    void review.open();
    await settled();
    expect(shownBy(review).picture).toEqual({ status: "failed", again: true });
    review.controller.drawAgain();
    await settled();
    expect(shownBy(review).picture).toEqual({ status: "failed", again: true });
    review.controller.drawAgain();
    await settled();
    expect(shownBy(review).picture).toEqual({ status: "failed", again: false });
    await review.controller.keep();
    expect(review.trust.trustSource).not.toHaveBeenCalled();
  });

  it("passes on what the check warned of", async () => {
    const warnings = [componentProblem("dead-button")];
    const review = reviewForTest({ drawDraft: async () => ({ ...DRAWN, warnings }) });
    void review.open();
    await settled();
    expect(shownBy(review).picture).toMatchObject({ warnings });
  });

  describe("while the site changes under it", () => {
    it("shows an AI's next version in place of the last, and keeps that one only", async () => {
      const review = reviewForTest();
      void review.open();
      await settled();
      writeByAi(review.session, version("newer code"));
      await settled();
      expect(shownBy(review)).toMatchObject({ changed: true, component: { source: "newer code" } });
      expect(review.api.drawDraft.mock.calls.at(-1)?.[2]).toBe("newer code");
      await review.controller.keep();
      expect(review.trust.trustSource).toHaveBeenCalledExactlyOnceWith("newer code");
    });

    it("stays open for a version that came while the last was being kept", async () => {
      const review = reviewForTest();
      void review.open();
      await settled();
      let answer: (trusted: boolean) => void = () => undefined;
      vi.mocked(review.trust.trustSource).mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve)),
      );
      const keeping = review.controller.keep();
      writeByAi(review.session, version("newer code"));
      await settled();
      answer(true);
      await keeping;
      expect(shownBy(review)).toMatchObject({ changed: true, component: { source: "newer code" } });
      expect(shownBy(review).busy).toBeUndefined();
    });

    it("closes once it's gone, or an Undo went back to code no AI wrote", async () => {
      const review = reviewForTest();
      const gone = review.open();
      await settled();
      review.session.history.undo();
      await settled();
      expect(review.state().step).toBe("closed");
      expect(await gone).toBe(false);

      const changed = reviewForTest({}, withCard("came with it"));
      const undone = changed.open();
      await settled();
      changed.session.history.undo();
      await settled();
      expect(await undone).toBe(false);
      expect(changed.own()?.source).toBe("came with it");
    });

    it("closes as kept once an Undo went back to a version that is", async () => {
      const review = reviewForTest({}, starterSite(), [CARD.source]);
      writeByAi(review.session, version("newer code"));
      const kept = review.open();
      await settled();
      review.session.history.undo();
      await settled();
      expect(await kept).toBe(true);
      expect(review.trust.trustSource).not.toHaveBeenCalled();
    });

    it("draws nothing again for a change to anything else", async () => {
      const review = reviewForTest();
      void review.open();
      await settled();
      review.session.edit("props", "Renamed", (draft) => {
        draft.settings.general.name = "Rosa's";
      });
      await settled();
      expect(review.api.drawDraft).toHaveBeenCalledOnce();
    });
  });

  describe("whose code it is", () => {
    const says = async (review: ReturnType<typeof reviewForTest>) => {
      void review.open();
      await settled();
      const { whose } = shownBy(review);
      if (whose === undefined) throw new Error("Nothing was said of whose it is.");
      return { text: whoseCodeText(whose), whose };
    };

    it("says an AI made it, whoever changed it since", async () => {
      const review = reviewForTest();
      expect((await says(review)).text).toBe("The assistant made this.");
      const both = reviewForTest();
      writeByAi(both.session, version("newer code"), { app: "Claude", appId: "claude" });
      expect((await says(both)).text).toBe("The assistant and Claude made this.");
    });

    it("says an app that calls itself Assistant by its own name", async () => {
      const review = reviewForTest({}, starterSite(), [CARD.source]);
      writeByAi(review.session, version("newer"), { app: "Assistant", appId: "x" });
      expect((await says(review)).text).toBe(
        "Assistant changed this. You'd kept the code it had before.",
      );
    });

    it("says the code before was kept, back to the last that was", async () => {
      const review = reviewForTest({}, withCard("came with it"), ["came with it"]);
      const { text, whose } = await says(review);
      expect(text).toBe("The assistant changed this. You'd kept the code it had before.");
      expect(whose.earlier?.source).toBe("came with it");
    });

    it("says the rest came with the site, when it did and wasn't kept", async () => {
      const review = reviewForTest({}, withCard("came with it"));
      const { text, whose } = await says(review);
      expect(text).toBe(
        "The assistant changed this, but the rest of its code came with your site, and you haven't kept that.",
      );
      expect(whose.from).toBe("theirs");
    });

    it("says a new one may have used other code nobody kept, and not that of an AI's own", async () => {
      const other = { ...testComponent("other00000000000", { label: "Other" }), source: "theirs" };
      const site = { ...starterSite(), components: { [other.id]: other } };
      expect((await says(reviewForTest({}, site))).whose.besideTheirs).toBe(true);
      expect((await says(reviewForTest({}, site, ["theirs"]))).whose.besideTheirs).toBe(false);
      const both = reviewForTest();
      writeByAi(both.session, other);
      expect((await says(both)).whose.besideTheirs).toBe(false);
      // Changed by an AI since, it's still somebody else's.
      const changed = reviewForTest({}, site);
      writeByAi(changed.session, { ...other, source: "theirs, changed" });
      expect((await says(changed)).whose.besideTheirs).toBe(true);
    });
  });

  describe("Discard", () => {
    it("deletes one an AI made, and stays open when the person says no to that", async () => {
      const review = reviewForTest();
      const kept = review.open();
      await settled();
      review.remove.mockResolvedValueOnce(undefined);
      await review.controller.discard();
      expect(shownBy(review)).toMatchObject({ busy: undefined, failed: undefined });
      await review.controller.discard();
      await settled();
      expect(review.remove).toHaveBeenLastCalledWith(CARD.id);
      expect(await kept).toBe(false);
      expect(review.state().step).toBe("closed");
    });

    it("puts back the last code that was kept, in one step, and says what didn't come back", async () => {
      const review = reviewForTest({}, withCard("came with it"), ["came with it"]);
      writeByAi(review.session, version("newer code"), { losing: ["Photo", "Price"] });
      const announced = vi.fn();
      review.session.onEntryAdded((_entry, _kind, announcement) => announced(announcement));
      const steps = review.session.history.entries().length;
      void review.open();
      await settled();
      await review.controller.discard();
      expect(review.own()?.source).toBe("came with it");
      expect(review.remove).not.toHaveBeenCalled();
      expect(review.session.history.entries()).toHaveLength(steps + 1);
      expect(review.session.history.entries().at(-1)?.label).toBe(
        "Put back the earlier “Price card”",
      );
      expect(announced).toHaveBeenCalledExactlyOnceWith(
        "“Price card” has its earlier code back. What your pages had in “Photo” and “Price” didn't come back: to get it back, go to before the change in Undo History.",
      );
      expect(review.state().step).toBe("closed");
      review.session.history.undo();
      expect(review.own()?.source).toBe("newer code");
    });

    it("says it has its earlier code back alone when nothing was lost", async () => {
      const review = reviewForTest({}, withCard("came with it"));
      const announced = vi.fn();
      review.session.onEntryAdded((_entry, _kind, announcement) => announced(announcement));
      void review.open();
      await settled();
      await review.controller.discard();
      expect(announced).toHaveBeenCalledExactlyOnceWith("“Price card” has its earlier code back.");
      expect(review.own()?.source).toBe("came with it");
    });
  });
});
