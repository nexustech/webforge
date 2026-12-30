import { type ComponentDraft, componentProblem, type SiteDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import type { ComponentsApi } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import { addComponent, removeComponent } from "../editor/site-components.js";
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
  const trustSource = vi.fn<(source: string) => Promise<boolean>>(async () => true);
  const onAdded = vi.fn();
  const controller = createComponentImport({
    api: { chooseFile, check },
    session,
    sessionId: () => SESSION,
    trust: { trustSource },
    onAdded,
  });
  const steps = () => session.history.state.getState().entries.map(({ label }) => label);
  const own = () => Object.values(session.history.document.getState().components);
  return { session, chooseFile, check, trustSource, onAdded, controller, steps, own };
}

describe("adding one from a file (C7, #2165)", () => {
  it("checks the picked text, then trusts exactly that and adds it, in one step", async () => {
    const { controller, check, trustSource, onAdded, steps, own, session } = setUp();
    await controller.pick();
    expect(check).toHaveBeenCalledExactlyOnceWith(SESSION, DRAFT.source);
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

  it("takes a name whose accents are stored another way as the same", async () => {
    const { controller, session, check } = setUp();
    const named = (label: string, source: string) => ({
      ...DRAFT,
      source,
      descriptor: { ...DRAFT.descriptor, label },
    });
    await addComponent(session, named("Caf\u00E9", "one"));
    const draft = named("Cafe\u0301", "two");
    check.mockResolvedValueOnce({ status: "passed", draft, warnings: [] });
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "sameName" });
  });

  it("says when the site has it already, or another by its name for the same place", async () => {
    const { controller, session, check, trustSource, own } = setUp();
    const other = { ...DRAFT, source: "other code" };
    const id = await addComponent(session, other);
    if (id === undefined) throw new Error("not added");
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "sameName", id, place: "section" });
    check.mockResolvedValueOnce({ status: "passed", draft: other, warnings: [] });
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "already", id });
    // An element by a section's name is another thing.
    const element = { ...DRAFT, descriptor: { ...DRAFT.descriptor, place: "element" as const } };
    check.mockResolvedValueOnce({ status: "passed", draft: element, warnings: [] });
    await controller.pick();
    expect(controller.state.getState()).toMatchObject({ step: "passed" });
    controller.close();
    // Whatever its name's case, and the spaces and unseen characters in it.
    for (const label of [" PRICE card", "Price  card", "Price\u200B card", "\u202EPrice card"]) {
      const descriptor = { ...DRAFT.descriptor, label };
      check.mockResolvedValueOnce({
        status: "passed",
        draft: { ...DRAFT, descriptor },
        warnings: [],
      });
      await controller.pick();
      expect(controller.state.getState()).toMatchObject({ step: "sameName" });
    }
    expect([trustSource.mock.calls.length, own().length]).toEqual([0, 1]);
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
      check.mockResolvedValueOnce({ status: "passed", draft: named(joined, "code"), warnings: [] });
      await controller.pick();
      expect(controller.state.getState()).toMatchObject({ step: "sameName", id });
    }
  });

  it("looks again as it's accepted, and once its code is trusted", async () => {
    const { controller, session, trustSource, own } = setUp();
    const other = { ...DRAFT, source: "other code" };
    await controller.pick();
    const id = await addComponent(session, other);
    if (id === undefined) throw new Error("not added");
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ step: "sameName" });
    expect(trustSource).not.toHaveBeenCalled();

    await removeComponent(session, id);
    await controller.pick();
    trustSource.mockImplementationOnce(async () => {
      await addComponent(session, other);
      return true;
    });
    await controller.keepAndAdd();
    expect(controller.state.getState()).toMatchObject({ step: "sameName" });
    expect(own().map(({ source }) => source)).toEqual(["other code"]);
  });
});
