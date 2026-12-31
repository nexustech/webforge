import {
  type ComponentDraft,
  componentProblem,
  type SiteDoc,
  storedComponentType,
} from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import type { ComponentsApi } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import { addComponent, removeComponent } from "../editor/site-components.js";
import { setFailureLog } from "../log.js";
import { sessionWith } from "../testing/fixtures.js";
import { createComponentImport } from "./component-import.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const made = testComponent("made000000000000", { label: "Price card", place: "section" });
const DRAFT: ComponentDraft = {
  source: "the card's code",
  descriptor: made.descriptor,
  contract: made.contract,
};

/** The import on `site`, whose picked file is Price card's unless its calls are told otherwise. */
function setUp(site: SiteDoc = starterSite()) {
  const session = sessionWith(site);
  const chooseFile = vi.fn<ComponentsApi["chooseFile"]>(async () => ({
    status: "chosen",
    name: "price-card.tsx",
    source: DRAFT.source,
  }));
  const check = vi.fn<ComponentsApi["check"]>(async () => ({
    status: "passed",
    draft: DRAFT,
    warnings: [],
  }));
  const cancelCheck = vi.fn<ComponentsApi["cancelCheck"]>(async () => null);
  const trustSource = vi.fn<(source: string) => Promise<boolean>>(async () => true);
  const onAdded = vi.fn();
  const controller = createComponentImport({
    api: { chooseFile, check, cancelCheck },
    session,
    sessionId: () => SESSION,
    trust: { trustSource },
    onAdded,
  });
  const steps = () => session.history.state.getState().entries.map(({ label }) => label);
  const own = () => Object.values(session.history.document.getState().components);
  return { session, chooseFile, check, cancelCheck, trustSource, onAdded, controller, steps, own };
}

describe("adding one from a file (C7, #2165)", () => {
  it("checks the picked text, then trusts exactly that and adds it, in one step", async () => {
    const { controller, check, trustSource, onAdded, steps, own, session } = setUp();
    await controller.pick();
    expect(check).toHaveBeenCalledExactlyOnceWith(SESSION, expect.any(String), DRAFT.source);
    expect(controller.state.getState()).toMatchObject({ step: "passed", name: "Price card" });
    // Nothing is trusted, or in the site, until it's accepted.
    expect(trustSource).not.toHaveBeenCalled();
    expect(own()).toEqual([]);

    const announced = vi.fn();
    session.onEntryAdded((_entry, _kind, announcement) => announced(announcement));
    await controller.keepAndAdd();
    expect(trustSource).toHaveBeenCalledExactlyOnceWith(DRAFT.source);
    expect(own()).toMatchObject([{ ...DRAFT, kept: true }]);
    expect(steps()).toEqual(["Added “Price card” to the Add panel"]);
    expect(announced).toHaveBeenCalledExactlyOnceWith(true);
    expect(onAdded).toHaveBeenCalledExactlyOnceWith(own()[0]?.type, "section");
    expect(controller.state.getState()).toEqual({ step: "closed" });
    session.history.undo();
    expect(own()).toEqual([]);
  });

  it("changes nothing when it's closed, however far it got", async () => {
    const { controller, check, trustSource, steps, own } = setUp();
    let answer: (result: Awaited<ReturnType<ComponentsApi["check"]>>) => void = () => undefined;
    check.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const picking = controller.pick();
    await vi.waitFor(() =>
      expect(controller.state.getState()).toEqual({ step: "checking", file: "price-card.tsx" }),
    );
    controller.close();
    answer({ status: "passed", draft: DRAFT, warnings: [] });
    await picking;
    expect(controller.state.getState()).toEqual({ step: "closed" });

    await controller.pick();
    controller.close();
    await controller.keepAndAdd();
    expect(controller.state.getState()).toEqual({ step: "closed" });
    expect([trustSource.mock.calls, steps(), own()]).toEqual([[], [], []]);
  });

  /** The import with its first check under way, which the test answers. */
  async function checking() {
    const made = setUp();
    const { check, controller } = made;
    const first = Promise.withResolvers<Awaited<ReturnType<ComponentsApi["check"]>>>();
    check.mockImplementationOnce(() => first.promise);
    const picking = controller.pick();
    await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
    return { ...made, first, picking, id: check.mock.calls[0]?.[1] };
  }
  const CLOSED = { status: "failed", reason: "closed" } as const;

  it("ends the check main is making as it's closed, once, and none that has ended (#3157)", async () => {
    const { controller, cancelCheck, id, first, picking } = await checking();
    controller.close();
    controller.close();
    expect(cancelCheck).toHaveBeenCalledExactlyOnceWith(id);
    first.resolve(CLOSED);
    await picking;

    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "passed" });
    controller.close();
    expect(cancelCheck).toHaveBeenCalledOnce();
  });

  it("ends it for another file, whose own check it leaves, and not for no file", async () => {
    const { controller, chooseFile, check, cancelCheck, id, first, picking } = await checking();
    chooseFile.mockResolvedValueOnce({ status: "cancelled" });
    await controller.pick();
    expect(cancelCheck).not.toHaveBeenCalled();
    expect(controller.state.getState()).toMatchObject({ step: "checking" });

    const second = Promise.withResolvers<Awaited<ReturnType<ComponentsApi["check"]>>>();
    check.mockImplementationOnce(() => second.promise);
    const again = controller.pick();
    await vi.waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    expect(cancelCheck).toHaveBeenCalledExactlyOnceWith(id);
    // The first's answer comes late: the second can still be ended.
    first.resolve(CLOSED);
    await picking;
    controller.close();
    expect(check.mock.calls[1]?.[1]).not.toBe(id);
    expect(cancelCheck).toHaveBeenLastCalledWith(check.mock.calls[1]?.[1]);
    second.resolve(CLOSED);
    await again;
  });

  it("stays closed when the check can't be ended, and logs it", async () => {
    const logged = vi.fn(async () => undefined);
    setFailureLog(logged);
    const { controller, cancelCheck, first, picking } = await checking();
    cancelCheck.mockRejectedValueOnce(new Error("gone"));
    controller.close();
    first.resolve(CLOSED);
    await picking;
    await vi.waitFor(() =>
      expect(logged).toHaveBeenCalledExactlyOnceWith("componentImport.cancelCheck", "Error"),
    );
    expect(controller.state.getState()).toEqual({ step: "closed" });
    setFailureLog(undefined);
  });

  it("keeps what it showed when no other file is picked, and opens one picker at a time", async () => {
    const { controller, chooseFile } = setUp();
    chooseFile.mockResolvedValueOnce({ status: "cancelled" });
    await controller.pick();
    expect(controller.state.getState()).toEqual({ step: "closed" });
    chooseFile.mockResolvedValueOnce({ status: "refused", reason: "empty", name: "a\u202Eb.tsx" });
    await controller.pick();
    const unread = controller.state.getState();
    // A name can't turn the words round it.
    expect(unread).toEqual({ step: "unread", reason: "empty", file: "a b.tsx" });
    chooseFile.mockResolvedValueOnce({ status: "cancelled" });
    chooseFile.mockClear();
    await Promise.all([controller.pick(), controller.pick()]);
    expect(chooseFile).toHaveBeenCalledOnce();
    expect(controller.state.getState()).toBe(unread);
  });

  it("says what's wrong with one that's refused, and tries the same text again when it couldn't check", async () => {
    const { controller, check, chooseFile } = setUp();
    const problems = [componentProblem("import", { line: 2, name: "axios" })];
    check.mockResolvedValueOnce({ status: "refused", problems });
    await controller.pick();
    expect(controller.state.getState()).toEqual({
      step: "refused",
      file: "price-card.tsx",
      problems,
    });
    check.mockResolvedValueOnce({ status: "failed", reason: "start" });
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "unchecked" });
    chooseFile.mockClear();
    check.mockRejectedValueOnce(new Error("gone"));
    await controller.checkAgain();
    expect(controller.state.getState()).toMatchObject({ step: "unchecked" });
    await controller.checkAgain();
    expect(controller.state.getState()).toMatchObject({ step: "passed" });
    expect(chooseFile).not.toHaveBeenCalled();
    chooseFile.mockRejectedValueOnce(new Error("no dialog"));
    await controller.pick();
    expect(controller.state.getState()).toEqual({ step: "notPicked" });
  });

  it("adds nothing when its code can't be trusted, and can be asked again", async () => {
    const { controller, trustSource, steps, own } = setUp();
    trustSource.mockResolvedValueOnce(false);
    await controller.pick();
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ failed: "trust", busy: false });
    expect([steps(), own()]).toEqual([[], []]);
    await controller.keepAndAdd();
    expect(own()).toHaveLength(1);
  });

  it("adds nothing when it's cancelled while it's being added, and leaves the next one alone", async () => {
    const { controller, trustSource, own, steps, onAdded } = setUp();
    const trusting = Promise.withResolvers<boolean>();
    trustSource.mockReturnValueOnce(trusting.promise);
    await controller.pick();
    const adding = controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ step: "passed", busy: true });
    controller.close();
    expect(controller.state.getState()).toEqual({ step: "closed" });
    await controller.pick();
    trusting.resolve(true);
    await adding;
    expect([steps(), own(), onAdded.mock.calls]).toEqual([[], [], []]);
    expect(controller.state.getState()).toMatchObject({ step: "passed", busy: false });
  });

  it("says it couldn't be added when something fails, and can be asked again or cancelled", async () => {
    const { controller, session, trustSource, own } = setUp();
    await controller.pick();
    trustSource.mockRejectedValueOnce(new Error("gone"));
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ failed: "add", busy: false });
    vi.spyOn(session, "sendHeldText").mockRejectedValueOnce(new Error("gone"));
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ failed: "add", busy: false });
    expect(own()).toEqual([]);
    await controller.keepAndAdd();
    expect(own()).toHaveLength(1);
  });

  /** Has the check pass `draft` for the next file picked. */
  const passing = (check: ReturnType<typeof setUp>["check"], draft: ComponentDraft) =>
    check.mockResolvedValueOnce({ status: "passed", draft, warnings: [] });

  /** An older Price card, with a field the picked one hasn't. */
  const OLDER: ComponentDraft = {
    ...DRAFT,
    source: "other code",
    descriptor: {
      ...made.descriptor,
      fields: { ...made.descriptor.fields, extra: { kind: "text", label: "Extra" } },
    },
  };

  /** {@link setUp}, with {@link OLDER} in the site and one of it on the Home page. */
  async function withOlder() {
    const kit = setUp();
    const { session } = kit;
    const id = await addComponent(session, OLDER);
    if (id === undefined) throw new Error("not added");
    session.edit("insert", "Placed", (doc) => {
      doc.pages[doc.homePageId]?.doc.content.push(
        testNode(storedComponentType(id), "placed", { extra: "Fresh daily" }),
      );
    });
    return { ...kit, id };
  }

  it("says when the site has it already, and takes an element by a section's name as another", async () => {
    const { controller, session, check, trustSource, own } = setUp();
    const id = await addComponent(session, OLDER);
    passing(check, OLDER);
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "already", id });
    passing(check, { ...DRAFT, descriptor: { ...DRAFT.descriptor, place: "element" } });
    await controller.pick();
    const passed = controller.state.getState();
    expect(passed).toMatchObject({ step: "passed" });
    expect(passed).not.toHaveProperty("replaces");
    expect([trustSource.mock.calls.length, own().length]).toEqual([0, 1]);
  });

  it("replaces another by its name: says where it is and what goes, then does it in one step", async () => {
    const { controller, session, trustSource, onAdded, steps, own, id } = await withOlder();
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({
      step: "passed",
      replaces: { id, name: "Price card", pages: 1, losing: ["Extra"] },
    });
    expect(trustSource).not.toHaveBeenCalled();
    const announced = vi.fn();
    session.onEntryAdded((_entry, _kind, announcement) => announced(announcement));
    const before = session.history.document.getState();
    await controller.keepAndAdd();
    expect(trustSource).toHaveBeenCalledExactlyOnceWith(DRAFT.source);
    expect(own()).toMatchObject([{ ...DRAFT, id, kept: true }]);
    expect(steps().at(-1)).toBe("Replaced “Price card” from a file");
    expect(steps()).toHaveLength(3);
    expect(announced).toHaveBeenCalledExactlyOnceWith(true);
    // It's on its pages already: the Add panel isn't opened for it.
    expect(onAdded).not.toHaveBeenCalled();
    expect(controller.state.getState()).toEqual({ step: "closed" });
    session.history.undo();
    expect(session.history.document.getState()).toEqual(before);
  });

  it("knows it by its name as it's shown, whatever its case, spaces and unseen characters", async () => {
    const { controller, session, check } = setUp();
    const id = await addComponent(session, OLDER);
    for (const label of [" PRICE card", "Price  card", "Price\u200B card", "\u202EPrice card"]) {
      passing(check, { ...DRAFT, descriptor: { ...DRAFT.descriptor, label } });
      await controller.pick();
      expect(controller.state.getState()).toMatchObject({ replaces: { id, pages: 0 } });
    }
  });

  it("knows a name however its accents are stored, and one that looks different as another", async () => {
    const { controller, session, check } = setUp();
    const named = (label: string, source: string) => ({
      ...DRAFT,
      source,
      descriptor: { ...DRAFT.descriptor, label },
    });
    const id = await addComponent(session, named("Caf\u00E9", "one"));
    await addComponent(session, named("Team2", "two"));
    passing(check, named("Cafe\u0301", "three"));
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "passed", replaces: { id } });
    passing(check, named("Team\u00B2", "four"));
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "passed", name: "Team\u00B2" });
    expect(controller.state.getState()).not.toHaveProperty("replaces");
  });

  it("takes an unseen joiner in a name as the space it's shown as, so no two names look alike", async () => {
    const { controller, session, check } = setUp();
    const named = (label: string, source: string) => ({
      ...DRAFT,
      source,
      descriptor: { ...DRAFT.descriptor, label },
    });
    for (const [spaced, joined] of [
      ["田 中", "田\u200C中"],
      ["کا رها", "کا\u200Dرها"],
    ] as const) {
      const id = await addComponent(session, named(spaced, `${spaced}'s code`));
      passing(check, named(joined, "code"));
      await controller.pick();
      expect(controller.state.getState()).toMatchObject({ step: "passed", replaces: { id } });
    }
  });

  it("says it's in the site when something fails once it is, not that nothing changed", async () => {
    const { controller, session, own } = setUp();
    session.onEntryAdded(() => {
      throw new Error("gone");
    });
    await controller.pick();
    await controller.keepAndAdd();
    expect(own()).toHaveLength(1);
    expect(controller.state.getState()).toMatchObject({ step: "already", id: own()[0]?.id });
  });

  it("replaces nothing when it's cancelled while it's doing so", async () => {
    const { controller, trustSource, own, steps } = await withOlder();
    await controller.pick();
    const before = steps();
    trustSource.mockImplementationOnce(async () => {
      controller.close();
      return true;
    });
    await controller.keepAndAdd();
    expect(own()).toMatchObject([{ source: OLDER.source }]);
    expect([steps(), controller.state.getState()]).toEqual([before, { step: "closed" }]);
  });

  it("can't tell which of two by its name to replace", async () => {
    const { controller, session, trustSource } = setUp();
    await addComponent(session, OLDER);
    await addComponent(session, { ...OLDER, source: "more code" });
    await controller.pick();
    expect(controller.state.getState()).toEqual({
      step: "severalNamed",
      name: "Price card",
      place: "section",
    });
    await controller.keepAndAdd();
    expect(trustSource).not.toHaveBeenCalled();
  });

  it("does only what it said: it shows what's so now when the site changed meanwhile", async () => {
    const { controller, session, trustSource, own, steps } = setUp();
    // One by its name came before the button was pressed, and went as its code was trusted.
    await controller.pick();
    const id = await addComponent(session, OLDER);
    if (id === undefined) throw new Error("not added");
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ step: "passed", replaces: { id } });
    expect(trustSource).not.toHaveBeenCalled();
    trustSource.mockImplementationOnce(async () => removeComponent(session, id));
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ step: "passed", busy: false });
    expect(controller.state.getState()).not.toHaveProperty("replaces");
    expect(controller.state.getState()).not.toHaveProperty("failed");
    expect(own()).toEqual([]);

    // One came as its code was trusted.
    trustSource.mockImplementationOnce(
      async () => (await addComponent(session, OLDER)) !== undefined,
    );
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ step: "passed", replaces: { pages: 0 } });
    expect(own().map(({ source }) => source)).toEqual([OLDER.source]);
    expect(steps().filter((label) => label.startsWith("Replaced"))).toEqual([]);
  });
});
