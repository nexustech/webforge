import { testNode } from "@webforge/model/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../../shared/starter-site.js";
import { sessionWith } from "../../testing/fixtures.js";
import { codeAt, followCode, writeCode } from "./code-edit.js";
import { createEditPanelController } from "./edit-panel-controller.js";

/** Two Custom Code elements on the home page, the first selected, and the Edit panel's changes. */
function twoPieces() {
  const site = starterSite();
  site.pages[site.homePageId]?.doc.content.push(
    testNode("CustomCode", "one", { code: "<p>One</p>" }),
    testNode("CustomCode", "two", { code: "<p>Two</p>" }),
  );
  const session = sessionWith(site);
  session.select("one");
  const place = (nodeId: string) => ({ pageId: site.homePageId, nodeId, name: "code" });
  return {
    session,
    controller: createEditPanelController(session),
    one: place("one"),
    two: place("two"),
    steps: () => session.history.entries().map((each) => each.label),
  };
}

// A pause is measured by the clock, which only the test moves.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("code typed in the Edit panel (#1223)", () => {
  it("is one step for each pause, kept apart when the field is left", () => {
    const { session, controller, one, steps } = twoPieces();
    for (const code of ["a", "ab", "abc"]) controller.writeCode(one, code);
    expect(steps()).toEqual(["Changed Custom Code HTML"]);

    vi.setSystemTime(Date.now() + 5_000);
    controller.writeCode(one, "abcd");
    expect(steps()).toHaveLength(2);
    controller.commit("code");
    expect(steps()).toHaveLength(2);

    // Back in the field at once: a visit of its own.
    controller.writeCode(one, "abcde");
    expect(steps()).toHaveLength(3);
    session.history.undo();
    expect(codeAt(session, one)).toBe("abcd");
    session.history.undo();
    expect(codeAt(session, one)).toBe("abc");
  });

  it("goes to the element it was typed in, whatever is selected by then", () => {
    const { session, controller, one, two } = twoPieces();
    session.select("two");
    controller.writeCode(one, "late");

    expect(codeAt(session, one)).toBe("late");
    expect(codeAt(session, two)).toBe("<p>Two</p>");
  });

  it("is the owner's own; an Undo of it isn't", () => {
    const { session, controller, one } = twoPieces();
    const written = vi.fn();
    session.onCodeWritten(written);
    controller.writeCode(one, "mine");
    expect(written.mock.calls).toEqual([["<p>One</p>", "mine"]]);

    session.history.undo();
    expect(written).toHaveBeenCalledOnce();
  });

  it("is told to the field at once as the site changes it, and not once it has stopped hearing", () => {
    const { session, one, two } = twoPieces();
    const show = vi.fn();
    const stop = followCode(session, one, show);
    expect(show.mock.calls).toEqual([["<p>One</p>"]]);

    writeCode(session, two, "other");
    expect(show).not.toHaveBeenCalledWith("other");
    writeCode(session, one, "new");
    expect(show).toHaveBeenLastCalledWith("new");

    stop();
    show.mockClear();
    session.history.undo();
    expect(show).not.toHaveBeenCalled();
  });

  it("isn't written once its element has gone", () => {
    const { session, one, steps } = twoPieces();
    session.edit("remove", "Deleted Custom Code", (draft) => {
      const home = draft.pages[draft.homePageId];
      if (home !== undefined) {
        home.doc.content = home.doc.content.filter((each) => each.props.id !== "one");
      }
    });
    expect(codeAt(session, one)).toBeUndefined();
    expect(writeCode(session, one, "late")).toBe(false);
    expect(steps()).toEqual(["Deleted Custom Code"]);
  });
});
