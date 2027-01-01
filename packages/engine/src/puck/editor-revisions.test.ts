import type { PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { type EditorRevisions, remountStale } from "./editor-revisions.js";

const library: ComponentLibrary = {
  components: {
    Text: {
      label: "Text",
      fields: { body: { kind: "richtext", label: "Body" } },
      defaults: {},
      render: () => null,
    },
  },
};

const page = (...bodies: [string, string][]): PageDoc => ({
  root: { props: {} },
  content: bodies.map(([id, body]) => ({ type: "Text", props: { id, body } })),
});

describe("remountStale (ADR 0004, R8)", () => {
  const revisions = (counts: [string, number][], typedIn: string[]): EditorRevisions => ({
    counts: new Map(counts),
    typedIn: new Set(typedIn),
  });
  const at = ({ counts, typedIn }: EditorRevisions) => ({
    counts: Object.fromEntries(counts),
    typedIn: [...typedIn],
  });

  it("remounts an editor typed in when the change replaces its text, and forgets elements gone", () => {
    const now = revisions([["gone", 3]], ["a", "b", "gone"]);

    const refocus = remountStale(
      now,
      library,
      page(["a", "<p>1</p>"], ["b", "<p>2</p>"], ["gone", "<p>x</p>"]),
      page(["a", "<p>1</p>"], ["b", "<p>3</p>"]),
      null,
    );

    // The one whose text the change left alone is still typed in, for the next change.
    expect(at(now)).toEqual({ counts: { b: 1 }, typedIn: ["a"] });
    expect(refocus).toBeNull();
  });

  it("leaves an editor nobody typed in to Puck, which puts the new text in it (#3183)", () => {
    const now = revisions([["b", 1]], []);

    const refocus = remountStale(
      now,
      library,
      page(["b", "<p>2</p>"]),
      page(["b", "<p>3</p>"]),
      "a",
    );

    expect(at(now)).toEqual({ counts: { b: 1 }, typedIn: [] });
    expect(refocus).toBeNull();
  });

  it("remounts the editor with the focus, and gives it the focus back", () => {
    const now = revisions([["b", 1]], []);

    const refocus = remountStale(
      now,
      library,
      page(["b", "<p>2</p>"]),
      page(["b", "<p>3</p>"]),
      "b",
    );

    expect(now.counts.get("b")).toBe(2);
    expect(refocus).toBe("b");
  });
});
